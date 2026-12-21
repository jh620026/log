import type { DesignatedWinner, DesignationAuditEntry, DesignationStatus } from '@/store/designatedWinner'
import type { IPersonConfig, IPrizeConfig } from '@/types/storeType'
import type { ServerState } from '@/utils/designatedServer'
import dayjs from 'dayjs'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useToast } from 'vue-toast-notification'
import useStore from '@/store'
import {
    hasSecondPassword,
    resetSecondCredential,
    secondPasswordAlgorithm,
    secondPasswordUpdatedAt,
    setSecondPassword,
    verifySecondPassword,
} from '@/utils/designatedAuth'
import {
    apiChangePassword,
    apiClear,
    apiDesignate,
    apiHealth,
    apiLogin,
    apiLogout,
    apiReset,
    apiRevoke,
    apiSetup,
    apiState,
    clearServerToken,
    DesignatedServerError,
    getServerConfig,
    normalizeBaseUrl,
    saveServerConfig,
    setServerToken,
} from '@/utils/designatedServer'
import { downloadTextFile, isTauri, pickSavePath, writeTextFile } from '@/utils/tauriBridge'

export function useViewModel() {
    const { t } = useI18n()
    const toast = useToast()
    const { personConfig: personStore, prizeConfig: prizeStore, designatedWinner: designated } = useStore()

    type ToastType = 'success' | 'error' | 'info' | 'warning'
    function notify(message: string, type: ToastType = 'success') {
        toast.open({ message, type, position: 'top-right' })
    }

    function errMsg(error: any): string {
        return error?.message || String(error)
    }

    // ---------- 服务端校验配置 ----------
    const savedServerConfig = getServerConfig()
    const serverEnabled = ref(savedServerConfig.enabled)
    const serverUrl = ref(savedServerConfig.baseUrl)
    const serverEnabledInput = ref(savedServerConfig.enabled)
    const serverUrlInput = ref(savedServerConfig.baseUrl)
    const usingServer = computed(() => serverEnabled.value && !!serverUrl.value)
    const serverBusy = ref(false)
    const serverOnline = ref<boolean | null>(null)
    const serverStatusMsg = ref('')
    const serverHasPassword = ref(false)
    const serverPasswordUpdatedAt = ref('')
    const serverPasswordAlgo = ref('')
    const serverCounts = ref({ designations: 0, audit: 0 })

    // ---------- 二次密码验证 ----------
    // 本地模式：在后台访问密码之外，指定中奖管理再要求一个独立的二次密码（每次进入本页都需验证）；
    // 服务端模式：指定名单以服务端会话为准，仍需在服务端登录验证。
    const hasPassword = ref(usingServer.value ? false : hasSecondPassword())
    const localSecondUnlocked = ref(false)
    const serverUnlocked = ref(false)
    const unlocked = computed<boolean>({
        get: () => (usingServer.value ? serverUnlocked.value : localSecondUnlocked.value),
        set: (value: boolean) => {
            if (usingServer.value) {
                serverUnlocked.value = value
            }
            else {
                localSecondUnlocked.value = value
            }
        },
    })
    const passwordUpdatedAt = ref(usingServer.value ? '' : secondPasswordUpdatedAt())
    const passwordAlgo = ref(usingServer.value ? '' : secondPasswordAlgorithm())
    const passwordBusy = ref(false)
    const passwordInput = ref('')
    const passwordConfirm = ref('')
    const resetMode = ref(false)

    // 验证区标题/提示：本地模式=二次密码，服务端模式=服务端登录
    const gateTitle = computed(() => (usingServer.value ? t('designated.serverGateTitle') : t('designated.adminTitle')))
    const gateHint = computed(() => {
        if (usingServer.value) {
            return hasPassword.value ? t('designated.serverGateEnterHint') : t('designated.serverGateSetHint')
        }
        return hasPassword.value ? t('designated.enterPasswordHint') : t('designated.setPasswordHint')
    })

    function refreshPasswordMeta() {
        if (usingServer.value) {
            hasPassword.value = serverHasPassword.value
            passwordUpdatedAt.value = serverPasswordUpdatedAt.value
            passwordAlgo.value = serverPasswordAlgo.value
            return
        }
        hasPassword.value = hasSecondPassword()
        passwordUpdatedAt.value = secondPasswordUpdatedAt()
        passwordAlgo.value = secondPasswordAlgorithm()
    }

    /** 用服务端返回的权威状态刷新本地缓存与界面信息 */
    function applySessionState(state: ServerState) {
        designated.applyServerState(state)
        serverHasPassword.value = state.hasPassword
        serverPasswordUpdatedAt.value = state.passwordUpdatedAt || ''
        serverPasswordAlgo.value = state.passwordAlgo || ''
        serverCounts.value = {
            designations: state.designations.length,
            audit: state.auditLog.length,
        }
        if (usingServer.value) {
            hasPassword.value = state.hasPassword
            passwordUpdatedAt.value = state.passwordUpdatedAt || ''
            passwordAlgo.value = state.passwordAlgo || ''
        }
    }

    /** 检查服务端连通性与密码状态 */
    async function refreshServerHealth(showError = false): Promise<boolean> {
        if (!serverEnabled.value || !serverUrl.value) {
            serverOnline.value = null
            return false
        }
        serverBusy.value = true
        try {
            const health = await apiHealth()
            serverOnline.value = true
            serverHasPassword.value = health.hasPassword
            serverPasswordUpdatedAt.value = health.passwordUpdatedAt || ''
            serverPasswordAlgo.value = health.passwordAlgo || ''
            serverCounts.value = {
                designations: health.designationCount,
                audit: health.auditCount,
            }
            serverStatusMsg.value = t('designated.serverConnected')
            refreshPasswordMeta()
            return true
        }
        catch (error) {
            serverOnline.value = false
            serverStatusMsg.value = errMsg(error)
            if (showError) {
                notify(errMsg(error), 'error')
            }
            return false
        }
        finally {
            serverBusy.value = false
        }
    }

    /** 拉取服务端权威名单并刷新本地缓存（只读，不需要登录） */
    async function syncFromServer(silent = false): Promise<boolean> {
        if (!usingServer.value) {
            return false
        }
        serverBusy.value = true
        try {
            const state = await apiState()
            serverOnline.value = true
            serverStatusMsg.value = t('designated.serverConnected')
            applySessionState(state)
            if (!silent) {
                notify(t('designated.serverSynced'), 'success')
            }
            return true
        }
        catch (error) {
            serverOnline.value = false
            serverStatusMsg.value = errMsg(error)
            if (!silent) {
                notify(errMsg(error), 'error')
            }
            return false
        }
        finally {
            serverBusy.value = false
        }
    }

    /** 保存服务端设置（启用后立即检查连通性并拉取权威名单） */
    async function saveServerSettings() {
        const url = normalizeBaseUrl(serverUrlInput.value)
        if (serverEnabledInput.value && !url) {
            notify(t('designated.serverNeedUrl'), 'warning')
            return
        }
        if (serverEnabledInput.value && !/^https?:\/\/\S+$/i.test(url)) {
            notify(t('designated.serverBadUrl'), 'warning')
            return
        }
        const cfg = saveServerConfig({ enabled: serverEnabledInput.value, baseUrl: url })
        serverEnabled.value = cfg.enabled
        serverUrl.value = cfg.baseUrl
        serverUrlInput.value = cfg.baseUrl
        serverEnabledInput.value = cfg.enabled
        clearServerToken()
        unlocked.value = false
        resetMode.value = false
        passwordInput.value = ''
        passwordConfirm.value = ''
        designated.clearDrawProofs()
        if (cfg.enabled && cfg.baseUrl) {
            const healthOk = await refreshServerHealth(true)
            if (healthOk) {
                await syncFromServer(true)
                notify(t('designated.serverSaved'), 'success')
            }
        }
        else {
            serverOnline.value = null
            serverStatusMsg.value = ''
            refreshPasswordMeta()
            notify(t('designated.serverDisabled'), 'success')
        }
    }

    async function submitPassword() {
        if (passwordBusy.value) {
            return
        }
        const pw = passwordInput.value
        if (usingServer.value) {
            const isSetup = !serverHasPassword.value
            if (isSetup) {
                if (pw.length < 4) {
                    notify(t('designated.passwordTooShort'), 'warning')
                    return
                }
                if (pw !== passwordConfirm.value) {
                    notify(t('designated.passwordMismatch'), 'warning')
                    return
                }
            }
            else if (!pw) {
                notify(t('designated.enterPasswordHint'), 'warning')
                return
            }
            passwordBusy.value = true
            try {
                const session = isSetup ? await apiSetup(pw) : await apiLogin(pw)
                setServerToken(session.token)
                serverOnline.value = true
                serverStatusMsg.value = t('designated.serverConnected')
                applySessionState(session.state)
                unlocked.value = true
                passwordInput.value = ''
                passwordConfirm.value = ''
                notify(isSetup ? t('designated.passwordSet') : t('designated.loginSuccess'), 'success')
            }
            catch (error: any) {
                if (error instanceof DesignatedServerError) {
                    serverOnline.value = !error.network
                    serverStatusMsg.value = errMsg(error)
                }
                if (error?.code === 409 && isSetup) {
                    // 服务端已有密码（可能是本地缓存的"未设密码"状态过期了）
                    await refreshServerHealth()
                }
                notify(errMsg(error), 'error')
            }
            finally {
                passwordBusy.value = false
            }
            return
        }
        if (!hasPassword.value) {
            if (pw.length < 4) {
                notify(t('designated.passwordTooShort'), 'warning')
                return
            }
            if (pw !== passwordConfirm.value) {
                notify(t('designated.passwordMismatch'), 'warning')
                return
            }
            passwordBusy.value = true
            try {
                await setSecondPassword(pw)
            }
            finally {
                passwordBusy.value = false
            }
            refreshPasswordMeta()
            unlocked.value = true
            passwordInput.value = ''
            passwordConfirm.value = ''
            notify(t('designated.passwordSet'), 'success')
            return
        }
        passwordBusy.value = true
        let ok = false
        try {
            ok = await verifySecondPassword(pw)
        }
        finally {
            passwordBusy.value = false
        }
        refreshPasswordMeta()
        if (ok) {
            unlocked.value = true
            passwordInput.value = ''
        }
        else {
            notify(t('designated.passwordWrong'), 'error')
        }
    }

    function askReset() {
        resetMode.value = true
        passwordInput.value = ''
        passwordConfirm.value = ''
    }

    function cancelReset() {
        resetMode.value = false
    }

    async function confirmReset() {
        if (usingServer.value) {
            try {
                const res = await apiReset()
                clearServerToken()
                unlocked.value = false
                applySessionState(res.state)
            }
            catch (error) {
                notify(errMsg(error), 'error')
                return
            }
        }
        else {
            resetSecondCredential()
            localSecondUnlocked.value = false
            designated.resetForAdminReset()
            refreshPasswordMeta()
        }
        resetMode.value = false
        passwordInput.value = ''
        passwordConfirm.value = ''
        notify(t('designated.resetAdminDone'), 'success')
    }

    // ---------- 修改密码 ----------
    const oldPw = ref('')
    const newPw = ref('')
    const newPw2 = ref('')

    function lock() {
        unlocked.value = false
        passwordInput.value = ''
        oldPw.value = ''
        newPw.value = ''
        newPw2.value = ''
        if (usingServer.value) {
            const pending = apiLogout().catch(() => {})
            clearServerToken()
            void pending
        }
    }

    async function submitChangePassword() {
        if (passwordBusy.value) {
            return
        }
        if (usingServer.value) {
            if (newPw.value.length < 4) {
                notify(t('designated.passwordTooShort'), 'warning')
                return
            }
            if (newPw.value !== newPw2.value) {
                notify(t('designated.passwordMismatch'), 'warning')
                return
            }
            passwordBusy.value = true
            try {
                const res = await apiChangePassword(oldPw.value, newPw.value)
                applySessionState(res.state)
                oldPw.value = ''
                newPw.value = ''
                newPw2.value = ''
                notify(t('designated.passwordUpdated'), 'success')
            }
            catch (error: any) {
                if (error?.code === 400 && /原密码/.test(error?.message || '')) {
                    notify(t('designated.oldPasswordWrong'), 'error')
                }
                else {
                    notify(errMsg(error), 'error')
                }
            }
            finally {
                passwordBusy.value = false
            }
            return
        }
        passwordBusy.value = true
        try {
            if (!(await verifySecondPassword(oldPw.value))) {
                notify(t('designated.oldPasswordWrong'), 'error')
                return
            }
            if (newPw.value.length < 4) {
                notify(t('designated.passwordTooShort'), 'warning')
                return
            }
            if (newPw.value !== newPw2.value) {
                notify(t('designated.passwordMismatch'), 'warning')
                return
            }
            await setSecondPassword(newPw.value)
        }
        finally {
            passwordBusy.value = false
        }
        refreshPasswordMeta()
        designated.recordPasswordChanged()
        oldPw.value = ''
        newPw.value = ''
        newPw2.value = ''
        notify(t('designated.passwordUpdated'), 'success')
    }

    // ---------- 奖品 / 人员选择 ----------
    const prizes = computed<IPrizeConfig[]>(() => prizeStore.prizeConfig.prizeList)
    const selectedPrizeId = ref('')
    const selectedPrize = computed(() => prizes.value.find(p => String(p.id) === selectedPrizeId.value) || null)

    watch(prizes, (list) => {
        if (!list.length) {
            selectedPrizeId.value = ''
            return
        }
        if (list.some(p => String(p.id) === selectedPrizeId.value)) {
            return
        }
        const currentId = prizeStore.prizeConfig.currentPrize?.id
        const current = list.find(p => String(p.id) === String(currentId))
        const fallback = current || list.find(p => p.isUsedCount < p.count) || list[0]
        selectedPrizeId.value = String(fallback.id)
    }, { immediate: true })

    const allPersons = computed<IPersonConfig[]>(() => personStore.personConfig.allPersonList)
    const personKeyword = ref('')
    const PERSON_PAGE_SIZE = 30
    const filteredPersons = computed<IPersonConfig[]>(() => {
        const kw = personKeyword.value.trim().toLowerCase()
        const list = allPersons.value
        if (!kw) {
            return list.slice(0, PERSON_PAGE_SIZE)
        }
        return list.filter((p) => {
            const hay = [p.name, p.department, p.uid, p.identity].filter(Boolean).join(' ').toLowerCase()
            return hay.includes(kw)
        }).slice(0, 60)
    })
    const selectedPersonId = ref<number | null>(null)
    const selectedPerson = computed(() => allPersons.value.find(p => p.id === selectedPersonId.value) || null)
    const noteInput = ref('')

    function selectPerson(id: number) {
        selectedPersonId.value = id
    }

    const personWarning = computed(() => {
        const person = selectedPerson.value
        const prize = selectedPrize.value
        if (!person || !prize) {
            return ''
        }
        if ((person.prizeId || []).map(String).includes(String(prize.id))) {
            return t('designated.warnPersonSamePrize')
        }
        if (person.isWin) {
            return t('designated.warnPersonWon')
        }
        return ''
    })

    function prizeOptionLabel(p: IPrizeConfig) {
        return t('designated.prizeOption', {
            name: p.name,
            used: p.isUsedCount,
            count: p.count,
            pending: designated.pendingCountForPrize(p.id),
        })
    }

    // ---------- 添加 / 撤销 / 清空 ----------
    async function addDesignation() {
        const prize = selectedPrize.value
        if (!prize) {
            notify(t('designated.errNoPrize'), 'warning')
            return
        }
        const person = selectedPerson.value
        if (!person) {
            notify(t('designated.errNoPerson'), 'warning')
            return
        }
        const remaining = prize.count - prize.isUsedCount
        if (prize.isUsed || remaining <= 0) {
            notify(t('designated.errPrizeFinished'), 'warning')
            return
        }
        if (designated.pendingCountForPrize(prize.id) >= remaining) {
            notify(t('designated.errNoSlot', { n: remaining }), 'warning')
            return
        }
        if (designated.hasPending(prize.id, person.id)) {
            notify(t('designated.errDuplicate'), 'warning')
            return
        }
        if (usingServer.value) {
            try {
                const res = await apiDesignate({
                    prizeId: String(prize.id),
                    prizeName: prize.name,
                    personId: person.id,
                    personName: person.name,
                    personUid: person.uid || '',
                    note: noteInput.value,
                    remainingSlots: remaining,
                })
                applySessionState(res.state)
            }
            catch (error) {
                notify(errMsg(error), 'error')
                return
            }
        }
        else {
            designated.addDesignation({ prize, person, note: noteInput.value })
        }
        noteInput.value = ''
        notify(t('designated.addSuccess'), 'success')
    }

    async function revoke(id: string) {
        if (usingServer.value) {
            try {
                const res = await apiRevoke(id)
                applySessionState(res.state)
            }
            catch (error) {
                notify(errMsg(error), 'error')
                return
            }
            notify(t('designated.revokeDone'), 'success')
            return
        }
        if (designated.revokeDesignation(id)) {
            notify(t('designated.revokeDone'), 'success')
        }
    }

    const confirmingClear = ref(false)
    function askClearAll() {
        confirmingClear.value = true
    }
    function cancelClearAll() {
        confirmingClear.value = false
    }
    async function clearAllDesignations() {
        if (usingServer.value) {
            try {
                const res = await apiClear()
                applySessionState(res.state)
            }
            catch (error) {
                notify(errMsg(error), 'error')
                return
            }
        }
        else {
            designated.clearAll()
        }
        confirmingClear.value = false
        notify(t('designated.cleared'), 'success')
    }

    // ---------- 展示辅助 ----------
    const designationsDesc = computed<DesignatedWinner[]>(() => [...designated.designations].reverse())
    const auditDesc = computed<DesignationAuditEntry[]>(() => [...designated.auditLog].reverse())

    function prizeExists(prizeId: string) {
        return prizes.value.some(p => String(p.id) === prizeId)
    }

    function statusLabel(status: DesignationStatus) {
        if (status === 'pending') {
            return t('designated.statusPending')
        }
        return status === 'fulfilled' ? t('designated.statusFulfilled') : t('designated.statusVoid')
    }

    function statusBadgeClass(status: DesignationStatus) {
        if (status === 'pending') {
            return 'badge-warning'
        }
        return status === 'fulfilled' ? 'badge-success' : 'badge-ghost'
    }

    function actionLabel(action: string) {
        return t(`designated.action_${action}`)
    }

    function auditSummary(entry: DesignationAuditEntry) {
        const parts: string[] = []
        if (entry.prizeName) {
            parts.push(`${t('designated.auditPrize')}：${entry.prizeName}`)
        }
        if (entry.personName) {
            parts.push(`${t('designated.auditPerson')}：${entry.personName}`)
        }
        if (entry.detail) {
            parts.push(entry.detail)
        }
        return parts.join(' · ')
    }

    // ---------- 导出审计日志 ----------
    async function exportAudit() {
        const lines = auditDesc.value.map((e) => {
            const parts = [`[${e.time}]`, actionLabel(e.action)]
            if (e.prizeName) {
                parts.push(`${t('designated.auditPrize')}：${e.prizeName}`)
            }
            if (e.personName) {
                parts.push(`${t('designated.auditPerson')}：${e.personName}`)
            }
            if (e.detail) {
                parts.push(`${t('designated.auditDetail')}：${e.detail}`)
            }
            return parts.join(' | ')
        })
        const header = [
            `log-lottery 指定中奖审计日志`,
            `导出时间：${dayjs().format('YYYY-MM-DD HH:mm:ss')}`,
            `记录数：${auditDesc.value.length}`,
            '',
        ].join('\n')
        const text = `${header}${lines.join('\n')}\n`
        const fileName = `designated-audit-${dayjs().format('YYYYMMDD-HHmm')}.txt`
        try {
            if (isTauri()) {
                const path = await pickSavePath(fileName, ['txt'])
                if (!path) {
                    notify(t('designated.cancelExport'), 'info')
                    return
                }
                await writeTextFile(path, text)
                notify(`${t('designated.exportAuditDone')}：${path}`, 'success')
            }
            else {
                downloadTextFile(fileName, text, 'text/plain;charset=utf-8')
                notify(t('designated.exportAuditDone'), 'success')
            }
        }
        catch (error: any) {
            notify(`${t('designated.exportAuditFail')}：${error?.message || error}`, 'error')
        }
    }

    // 进入页面时若启用了服务端校验，先检查连通性与密码状态
    if (usingServer.value) {
        void refreshServerHealth()
    }

    return {
        t,
        designated,
        // 服务端校验
        usingServer,
        serverEnabledInput,
        serverUrlInput,
        serverBusy,
        serverOnline,
        serverStatusMsg,
        serverCounts,
        saveServerSettings,
        refreshServerHealth,
        syncFromServer,
        // 验证
        hasPassword,
        gateTitle,
        gateHint,
        unlocked,
        passwordUpdatedAt,
        passwordAlgo,
        passwordBusy,
        passwordInput,
        passwordConfirm,
        resetMode,
        submitPassword,
        askReset,
        cancelReset,
        confirmReset,
        lock,
        // 密码修改
        oldPw,
        newPw,
        newPw2,
        submitChangePassword,
        // 选择
        prizes,
        selectedPrizeId,
        selectedPrize,
        prizeOptionLabel,
        allPersons,
        personKeyword,
        filteredPersons,
        selectedPersonId,
        selectedPerson,
        noteInput,
        selectPerson,
        personWarning,
        // 操作
        addDesignation,
        revoke,
        confirmingClear,
        askClearAll,
        cancelClearAll,
        clearAllDesignations,
        // 展示
        designationsDesc,
        auditDesc,
        prizeExists,
        statusLabel,
        statusBadgeClass,
        actionLabel,
        auditSummary,
        exportAudit,
    }
}

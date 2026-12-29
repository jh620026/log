import type { DesignatedWinner, DesignationAuditEntry, DesignationStatus } from '@/store/designatedWinner'
import type { IPersonConfig, IPrizeConfig } from '@/types/storeType'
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
import { downloadTextFile, isTauri, pickSavePath, writeTextFile } from '@/utils/tauriBridge'

export function useViewModel() {
    const { t } = useI18n()
    const toast = useToast()
    const { personConfig: personStore, prizeConfig: prizeStore, designatedWinner: designated } = useStore()

    type ToastType = 'success' | 'error' | 'info' | 'warning'
    function notify(message: string, type: ToastType = 'success') {
        toast.open({ message, type, position: 'top-right' })
    }

    // ---------- 进入密码验证 ----------
    // 后台重要数据管理使用进入密码（每次进入本页都需验证）。
    const hasPassword = ref(hasSecondPassword())
    const unlocked = ref(false)
    const passwordUpdatedAt = ref(secondPasswordUpdatedAt())
    const passwordAlgo = ref(secondPasswordAlgorithm())
    const passwordBusy = ref(false)
    const passwordInput = ref('')
    const passwordConfirm = ref('')
    const resetMode = ref(false)

    const gateTitle = computed(() => t('designated.adminTitle'))
    const gateHint = computed(() => (hasPassword.value ? t('designated.enterPasswordHint') : t('designated.setPasswordHint')))

    function refreshPasswordMeta() {
        hasPassword.value = hasSecondPassword()
        passwordUpdatedAt.value = secondPasswordUpdatedAt()
        passwordAlgo.value = secondPasswordAlgorithm()
    }

    async function submitPassword() {
        if (passwordBusy.value) {
            return
        }
        const pw = passwordInput.value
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
        resetSecondCredential()
        unlocked.value = false
        designated.resetForAdminReset()
        refreshPasswordMeta()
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
    }

    async function submitChangePassword() {
        if (passwordBusy.value) {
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

    // 只有参与抽奖的人员才能被设为指定中奖（不参与抽奖的人员永远不会被抽中）
    const allPersons = computed<IPersonConfig[]>(() => personStore.getJoinPersonList)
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
        // 官方需求一旦设置必须成功：已获得过本奖品、或已中奖且本奖品不允许重复中奖的人员无法再兑现，直接拒绝
        const personHasPrize = (person.prizeId || []).map(String).includes(String(prize.id))
        if (personHasPrize) {
            notify(t('designated.errPersonSamePrize'), 'warning')
            return
        }
        if (person.isWin && !prize.isAll) {
            notify(t('designated.errPersonWon'), 'warning')
            return
        }
        designated.addDesignation({ prize, person, note: noteInput.value })
        noteInput.value = ''
        notify(t('designated.addSuccess'), 'success')
    }

    async function revoke(id: string) {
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
        designated.clearAll()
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
            `log-lottery 官方需求审计日志`,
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

    return {
        t,
        designated,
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

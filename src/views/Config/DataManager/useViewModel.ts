import type { LocalizeResult } from '@/utils/avatar'
import type { AvatarFolderResult, AvatarSourceFile } from '@/utils/avatarFolder'
import type { LotteryPackage } from '@/utils/dataPackage'
import type { FsDiagnosis } from '@/utils/tauriBridge'
import { inject, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useToast } from 'vue-toast-notification'
import { loadingKey } from '@/components/Loading'
import useStore from '@/store'
import {
    applyPackage,
    buildPackageString,
    countLocalAvatars,
    DEFAULT_PACKAGE_NAME,
    validatePackage,
} from '@/utils/dataPackage'
import { isEmptyAvatar, isLocalAvatar, remoteAvatarToDataUrl } from '@/utils/avatar'
import { fromTauriFolder, fromWebFileList, matchAvatarsByFolder } from '@/utils/avatarFolder'
import { diagnoseFolderAccess, downloadTextFile, isTauri, pickFile, pickFolder, pickSavePath, writeTextFile } from '@/utils/tauriBridge'

export function useViewModel() {
    const { t } = useI18n()
    const toast = useToast()
    const loading = inject(loadingKey)
    const personConfig = useStore().personConfig
    const fileInputRef = ref<HTMLInputElement | null>(null)
    const folderInputRef = ref<HTMLInputElement | null>(null)

    const isDesktop = isTauri()
    const busy = ref(false)
    const lastExportInfo = ref('')
    const avatarStats = ref({ local: 0, remote: 0, empty: 0 })
    const overwriteExisting = ref(false)
    const folderResult = ref<AvatarFolderResult | null>(null)
    const fsDiagnosis = ref<FsDiagnosis | null>(null)

    function refreshAvatarStats() {
        avatarStats.value = countLocalAvatars(personConfig.personConfig.allPersonList)
    }
    refreshAvatarStats()

    function notify(message: string, type: 'success' | 'error' | 'info' = 'info') {
        toast.open({ message, type, position: 'top-right' })
    }

    /** 生成带时间戳的文件名 */
    function stampedName() {
        const now = new Date()
        const pad = (n: number) => String(n).padStart(2, '0')
        const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
        return `lottery-data-${stamp}.${DEFAULT_PACKAGE_NAME.split('.').pop()}`
    }

    /** 导出数据包 */
    async function exportPackage() {
        if (busy.value) {
            return
        }
        busy.value = true
        loading?.show()
        try {
            const { text, pkg } = await buildPackageString()
            let savedTo = ''
            if (isDesktop) {
                const path = await pickSavePath(stampedName())
                if (!path) {
                    notify(t('dm.cancelExport') || '已取消导出', 'info')
                    return
                }
                await writeTextFile(path, text)
                savedTo = path
            }
            else {
                downloadTextFile(stampedName(), text)
                savedTo = t('dm.browserDownload') || '浏览器下载'
            }
            savedTo = savedTo.replace(/\\/g, '/')
            lastExportInfo.value = `${savedTo} · ${pkg.counts.persons} ${t('dm.persons') || '人'} · ${pkg.counts.images} ${t('dm.images') || '图'} · ${pkg.counts.audio} ${t('dm.audio') || '曲'}`
            notify(`${t('dm.exportSuccess') || '导出成功'}：${savedTo}`, 'success')
        }
        catch (error: any) {
            notify(`${t('dm.exportFail') || '导出失败'}：${error?.message || error}`, 'error')
        }
        finally {
            busy.value = false
            loading?.hide()
        }
    }

    /** 应用并重载 */
    async function finishImport(pkg: LotteryPackage) {
        await applyPackage(pkg)
        notify(t('dm.importSuccess') || '导入成功，即将重新加载', 'success')
        setTimeout(() => window.location.reload(), 800)
    }

    /** 导入数据包（桌面） */
    async function importPackageDesktop() {
        if (busy.value) {
            return
        }
        const picked = await pickFile()
        if (!picked) {
            return
        }
        await parseAndApply(picked.content)
    }

    /** 导入数据包（Web，input change） */
    async function onWebFileChange(e: Event) {
        const input = e.target as HTMLInputElement
        const file = input.files?.[0]
        if (!file) {
            return
        }
        busy.value = true
        loading?.show()
        try {
            const text = await file.text()
            await parseAndApply(text)
        }
        catch (error: any) {
            notify(`${t('dm.readFail') || '读取失败'}：${error?.message || error}`, 'error')
        }
        finally {
            busy.value = false
            loading?.hide()
            input.value = ''
        }
    }

    async function parseAndApply(text: string) {
        busy.value = true
        loading?.show()
        try {
            const data = JSON.parse(text)
            const result = validatePackage(data)
            if (!result.ok) {
                notify(`${t('dm.invalidPackage') || '数据包无效'}：${result.reason}`, 'error')
                return
            }
            await finishImport(result.pkg!)
        }
        catch (error: any) {
            notify(`${t('dm.importFail') || '导入失败'}：${error?.message || error}`, 'error')
        }
        finally {
            busy.value = false
            loading?.hide()
        }
    }

    /** 一键本地化所有外链头像 */
    async function localizeAllAvatars() {
        if (busy.value) {
            return
        }
        const allList = personConfig.personConfig.allPersonList
        const targets = allList.filter(p => !isEmptyAvatar(p.avatar) && !isLocalAvatar(p.avatar))
        if (targets.length === 0) {
            notify(t('dm.noRemoteAvatar') || '没有需要本地化的外链头像', 'info')
            return
        }
        busy.value = true
        loading?.show()
        const result: LocalizeResult = {
            total: targets.length,
            success: 0,
            failed: 0,
            skipped: 0,
            failures: [],
        }
        try {
            for (const person of targets) {
                try {
                    const dataUrl = await remoteAvatarToDataUrl(person.avatar)
                    personConfig.updatePersonAvatar(person.id, dataUrl)
                    result.success++
                }
                catch (err: any) {
                    result.failed++
                    result.failures.push({
                        name: person.name || person.uid || '',
                        avatar: person.avatar,
                        reason: err?.message || '跨域或网络失败',
                    })
                }
            }
            refreshAvatarStats()
            const msg = `${t('dm.localizeDone') || '本地化完成'}：成功 ${result.success} / ${result.total}${result.failed ? `，失败 ${result.failed}（可在头像处手动上传）` : ''}`
            notify(msg, result.failed ? 'info' : 'success')
            if (result.failures.length) {
                console.warn('[DataManager] 头像本地化失败列表：', result.failures)
            }
        }
        finally {
            busy.value = false
            loading?.hide()
        }
    }

    /** 自检：选一个文件夹，验证 fs 读取权限是否真正生效 */
    async function runFsDiagnose() {
        if (busy.value) {
            return
        }
        const folder = await pickFolder(t('dm.diagnosePickTitle') || '选择任意文件夹进行权限自检')
        if (!folder) {
            notify(t('dm.cancelFolder') || '已取消选择文件夹', 'info')
            return
        }
        busy.value = true
        try {
            const diagnosis = await diagnoseFolderAccess(folder.path)
            fsDiagnosis.value = diagnosis
            if (diagnosis.ok) {
                notify(`${t('dm.diagnoseOk') || '权限正常'}：读取到 ${diagnosis.totalEntries} 个条目`, 'success')
            }
            else {
                notify(`${t('dm.diagnoseFail') || '权限未生效'}：${diagnosis.error || ''}`, 'error')
            }
        }
        finally {
            busy.value = false
        }
    }

    /** 执行文件名 ↔ 姓名匹配并写回头像 */
    async function runFolderMatch(files: AvatarSourceFile[]) {
        if (!files.length) {
            notify(t('dm.noFolderImage') || '文件夹中没有图片', 'info')
            return
        }
        busy.value = true
        loading?.show()
        try {
            const result = await matchAvatarsByFolder(
                files,
                personConfig.personConfig.allPersonList,
                { overwrite: overwriteExisting.value },
                (id, dataUrl) => personConfig.updatePersonAvatar(id, dataUrl),
            )
            folderResult.value = result
            refreshAvatarStats()
            const unmatchedText = result.unmatchedPersons.length
                ? `，${result.unmatchedPersons.length} ${t('dm.persons') || '人'} ${t('dm.unmatchedPersonsLabel') || '未匹配'}`
                : ''
            const skippedText = result.skippedExisting ? `，${result.skippedExisting} ${t('dm.skippedCount') || '已跳过'}` : ''
            const msg = `${t('dm.matchDone') || '匹配完成'}：${result.matched} ${t('dm.matchedCount') || '张已匹配'}${skippedText}${unmatchedText}`
            notify(msg, result.errors.length ? 'info' : 'success')
            if (result.unmatchedPersons.length || result.unmatchedFiles.length || result.errors.length) {
                console.warn('[DataManager] 头像文件夹匹配明细：', result)
            }
        }
        catch (error: any) {
            notify(`${t('dm.importFail') || '处理失败'}：${error?.message || error}`, 'error')
        }
        finally {
            busy.value = false
            loading?.hide()
        }
    }

    /** 桌面端：选择头像文件夹并匹配 */
    async function matchFromFolderDesktop() {
        if (busy.value) {
            return
        }
        const folder = await pickFolder(t('dm.folderMatchTitle') || '选择头像文件夹')
        if (!folder) {
            notify(t('dm.cancelFolder') || '已取消选择文件夹', 'info')
            return
        }
        await runFolderMatch(await fromTauriFolder(folder.path))
    }

    /** Web 端：触发文件夹选择器 */
    function chooseWebFolder() {
        folderInputRef.value?.click()
    }

    /** Web 端：文件夹选择变化 */
    async function onWebFolderChange(e: Event) {
        const input = e.target as HTMLInputElement
        const files = fromWebFileList(input.files)
        input.value = ''
        await runFolderMatch(files)
    }

    /** 触发 Web 文件上传选择器 */
    function chooseWebFile() {
        fileInputRef.value?.click()
    }

    return {
        t,
        isDesktop,
        busy,
        lastExportInfo,
        avatarStats,
        fileInputRef,
        folderInputRef,
        overwriteExisting,
        folderResult,
        fsDiagnosis,
        exportPackage,
        importPackageDesktop,
        chooseWebFile,
        onWebFileChange,
        localizeAllAvatars,
        matchFromFolderDesktop,
        chooseWebFolder,
        onWebFolderChange,
        runFsDiagnose,
        refreshAvatarStats,
    }
}

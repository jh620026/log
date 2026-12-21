/**
 * Tauri 文件桥接层
 * ------------------------------------------------------------------
 * 统一封装「桌面端原生文件对话框 + 文件系统读写」与「Web 端降级」。
 * 上层（数据管理页）只调用本模块的语义化方法，无需关心当前运行环境。
 *
 * - 桌面端（Tauri）：使用 @tauri-apps/plugin-dialog 选择文件夹 / 文件，
 *   使用 @tauri-apps/plugin-fs 读写真实磁盘文件。
 * - Web / Docker：降级为浏览器 <input type="file"> 与 <a download>。
 */

/** 是否运行在 Tauri 桌面环境 */
export function isTauri(): boolean {
    return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export interface PickedFolder {
    path: string
    /** 文件夹名称（用于展示） */
    name: string
}

export interface PickedFile {
    path: string
    name: string
    content: string
}

/** 从本地文件夹读出的图片文件（二进制） */
export interface FolderImage {
    name: string
    path: string
    data: Uint8Array
}

/** 常见图片扩展名 */
export const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|bmp|avif)$/i

/**
 * 递归读取文件夹中的所有图片（桌面端）。
 * 单个文件读取失败时跳过，避免整个批次失败。
 */
export async function readFolderImages(folderPath: string): Promise<FolderImage[]> {
    if (!isTauri()) {
        return []
    }
    const { readDir, readFile } = await import('@tauri-apps/plugin-fs')
    const images: FolderImage[] = []

    // Tauri 2 的 readDir 不提供 recursive 选项，也没有 entry.path，需自行递归拼路径
    async function walk(dir: string, depth: number): Promise<void> {
        if (depth > 8) {
            return
        }
        const entries = await readDir(dir)
        for (const entry of entries) {
            const fullPath = `${dir.replace(/[\\/]+$/, '')}/${entry.name}`
            if (entry.isDirectory) {
                await walk(fullPath, depth + 1)
                continue
            }
            if (!entry.isFile || !IMAGE_EXT_RE.test(entry.name)) {
                continue
            }
            try {
                const data = await readFile(fullPath)
                images.push({ name: entry.name, path: fullPath, data })
            }
            catch (error) {
                console.warn('[tauriBridge] 跳过无法读取的图片:', fullPath, error)
            }
        }
    }

    await walk(folderPath, 0)
    return images
}

/** 文件系统权限自检结果 */
export interface FsDiagnosis {
    tauri: boolean
    folder: string
    totalEntries: number
    imageCount: number
    ok: boolean
    error?: string
    hint?: string
}

/**
 * 诊断文件夹读取权限是否真正生效。
 * 选一个真实文件夹传入：能 readDir 成功即证明 dialog + fs 读目录权限均已生效。
 * 权限未生效时 Tauri 会抛出包含 not allowed / forbidden / scope 的错误，这里做归类提示。
 */
export async function diagnoseFolderAccess(folderPath: string): Promise<FsDiagnosis> {
    const base: FsDiagnosis = {
        tauri: isTauri(),
        folder: folderPath,
        totalEntries: 0,
        imageCount: 0,
        ok: false,
    }
    if (!base.tauri) {
        base.error = '当前不是 Tauri 桌面环境，无需文件系统权限'
        return base
    }
    try {
        const { readDir } = await import('@tauri-apps/plugin-fs')
        const entries = await readDir(folderPath)
        base.totalEntries = entries.length
        base.imageCount = entries.filter(e => e.isFile && IMAGE_EXT_RE.test(e.name)).length
        base.ok = true
        return base
    }
    catch (error: any) {
        const msg = String(error?.message || error)
        base.error = msg
        if (/not allowed|forbidden|permission|denied|scope|not permitted/i.test(msg)) {
            base.hint = '这是权限未生效的典型错误：请确认运行的是「新增权限后重新编译」的 exe，旧 exe 内不含新权限。'
        }
        else {
            base.hint = '读取失败，请确认路径存在且指向文件夹。'
        }
        return base
    }
}

/** 根据文件扩展名推断 MIME 类型 */
export function imageMime(name: string): string {
    const ext = name.split('.').pop()?.toLowerCase()
    switch (ext) {
        case 'jpg':
        case 'jpeg':
            return 'image/jpeg'
        case 'png':
            return 'image/png'
        case 'webp':
            return 'image/webp'
        case 'gif':
            return 'image/gif'
        case 'bmp':
            return 'image/bmp'
        case 'avif':
            return 'image/avif'
        default:
            return 'image/jpeg'
    }
}

/**
 * 选择一个文件夹（桌面端）。
 * Web 环境返回 null，由调用方走上传流程。
 */
export async function pickFolder(title = '选择数据存储文件夹'): Promise<PickedFolder | null> {
    if (!isTauri()) {
        return null
    }
    try {
        const { open } = await import('@tauri-apps/plugin-dialog')
        const selected = await open({
            directory: true,
            multiple: false,
            title,
        })
        if (typeof selected !== 'string' || !selected) {
            return null
        }
        const normalized = selected.replace(/\\/g, '/')
        const name = normalized.split('/').filter(Boolean).pop() || selected
        return { path: selected, name }
    }
    catch (error) {
        console.error('[tauriBridge] pickFolder failed:', error)
        return null
    }
}

/**
 * 选择一个文件并读取文本内容（桌面端）。
 */
export async function pickFile(extensions: string[] = ['json', 'lottery']): Promise<PickedFile | null> {
    if (!isTauri()) {
        return null
    }
    try {
        const { open } = await import('@tauri-apps/plugin-dialog')
        const { readTextFile } = await import('@tauri-apps/plugin-fs')
        const selected = await open({
            multiple: false,
            filters: [{ name: '抽奖数据包', extensions }],
            title: '选择数据包文件',
        })
        if (typeof selected !== 'string' || !selected) {
            return null
        }
        const content = await readTextFile(selected)
        const normalized = selected.replace(/\\/g, '/')
        const name = normalized.split('/').filter(Boolean).pop() || selected
        return { path: selected, name, content }
    }
    catch (error) {
        console.error('[tauriBridge] pickFile failed:', error)
        return null
    }
}

/**
 * 选择保存文件路径（桌面端），仅返回用户确认的路径，不写文件。
 */
export async function pickSavePath(defaultFileName: string, extensions: string[] = ['lottery', 'json']): Promise<string | null> {
    if (!isTauri()) {
        return null
    }
    try {
        const { save } = await import('@tauri-apps/plugin-dialog')
        const selected = await save({
            defaultPath: defaultFileName,
            filters: [{ name: '抽奖数据包', extensions }],
            title: '保存数据包',
        })
        return typeof selected === 'string' && selected ? selected : null
    }
    catch (error) {
        console.error('[tauriBridge] pickSavePath failed:', error)
        return null
    }
}

/** 写入文本到指定路径（桌面端） */
export async function writeTextFile(path: string, content: string): Promise<void> {
    const { writeTextFile: write } = await import('@tauri-apps/plugin-fs')
    await write(path, content)
}

/** 读取文本文件内容（桌面端，供外部已有路径使用） */
export async function readTextFile(path: string): Promise<string> {
    const { readTextFile: read } = await import('@tauri-apps/plugin-fs')
    return await read(path)
}

/** 将字符串作为文件下载（Web 降级） */
export function downloadTextFile(fileName: string, content: string, mime = 'application/json;charset=utf-8'): void {
    const blob = new Blob([content], { type: mime })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
}

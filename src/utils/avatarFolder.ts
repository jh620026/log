/**
 * 按姓名批量匹配本地头像文件夹
 * ------------------------------------------------------------------
 * 用户把全体人员头像按「姓名.jpg / 姓名.png」命名放进一个文件夹，
 * 本模块扫描图片、用文件名（去扩展名）匹配人员姓名，压缩后写回头像字段。
 *
 * 匹配容错：
 *   - 去除所有空格、统一全角/半角、忽略大小写；
 *   - 支持尾部序号：张三(1).jpg / 张三_2.jpg / 张三-3.jpg
 *   - 支持前导序号：01_张三.jpg / 003张三.jpg
 *   - 精确匹配优先，容错匹配兜底；同一张图片只分配给一个人。
 */

import type { IPersonConfig } from '@/types/storeType'
import { fileToAvatarDataUrl, isLocalAvatar } from '@/utils/avatar'
import { IMAGE_EXT_RE } from '@/utils/tauriBridge'

export interface AvatarSourceFile {
    /** 去重用的唯一键（相对路径或 name+index） */
    key: string
    /** 带扩展名文件名，用于展示 */
    name: string
    /** 去扩展名文件名 */
    baseName: string
    /** 图片二进制 */
    blob: Blob
}

export interface AvatarFolderResult {
    /** 参与匹配的人员数 */
    totalPersons: number
    /** 成功写入的头像数 */
    matched: number
    /** 已有本地头像而跳过的数量 */
    skippedExisting: number
    /** 未匹配到图片的人员姓名 */
    unmatchedPersons: string[]
    /** 文件夹里未被任何人员使用的图片名 */
    unmatchedFiles: string[]
    /** 解码/写入失败明细 */
    errors: { name: string, reason: string }[]
}

export interface MatchOptions {
    /** 是否覆盖已有的本地头像，默认 false */
    overwrite?: boolean
    /** 压缩后最大边长 */
    maxSize?: number
    /** JPEG 质量 */
    quality?: number
}

/** 全角转半角并去除所有空白、统一大小写 */
export function normalizeName(raw: string): string {
    let s = String(raw ?? '').trim()
    s = s.replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    s = s.replace(/\u3000/g, ' ')
    s = s.replace(/\s+/g, '')
    return s.toLowerCase()
}

/** 去掉尾部序号，如 张三(1) / 张三_2 / 张三-3 / 张三[4]（连分隔符一起去掉） */
export function stripTrailingSerial(name: string): string {
    return name.replace(/[-_\s]?[(（\[]?\d{1,4}[)）\]]?$/, '')
}

/** 去掉前导序号，如 01_张三 / 003张三 */
export function stripLeadingSerial(name: string): string {
    return name.replace(/^0*\d{1,4}[-_.\s]?/, '')
}

/** 从 Web 的文件夹选择器结果构造图片源 */
export function fromWebFileList(files: FileList | File[] | null | undefined): AvatarSourceFile[] {
    if (!files) {
        return []
    }
    return Array.from(files)
        .filter(file => IMAGE_EXT_RE.test(file.name))
        .map((file, index) => ({
            key: (file as File & { webkitRelativePath?: string }).webkitRelativePath || `${file.name}#${index}`,
            name: file.name,
            baseName: file.name.replace(IMAGE_EXT_RE, ''),
            blob: file,
        }))
}

/** 从桌面端选中的文件夹递归读取图片 */
export async function fromTauriFolder(folderPath: string): Promise<AvatarSourceFile[]> {
    const { readFolderImages, imageMime } = await import('@/utils/tauriBridge')
    const images = await readFolderImages(folderPath)
    return images.map((img, index) => {
        // 拷贝为独立 ArrayBuffer，避免 SharedArrayBuffer / 视图偏移带来的 Blob 类型问题
        const buffer = img.data.buffer.slice(img.data.byteOffset, img.data.byteOffset + img.data.byteLength) as ArrayBuffer
        return {
            key: img.path || `${img.name}#${index}`,
            name: img.name,
            baseName: img.name.replace(IMAGE_EXT_RE, ''),
            blob: new Blob([buffer], { type: imageMime(img.name) }),
        }
    })
}

/**
 * 执行匹配并写回头像。
 * @param files 图片源
 * @param persons 人员列表
 * @param options 匹配选项
 * @param apply 写回回调（通常是 personConfig.updatePersonAvatar）
 */
export async function matchAvatarsByFolder(
    files: AvatarSourceFile[],
    persons: IPersonConfig[],
    options: MatchOptions,
    apply: (id: any, dataUrl: string) => void | Promise<void>,
): Promise<AvatarFolderResult> {
    const { overwrite = false, maxSize = 240, quality = 0.82 } = options
    const result: AvatarFolderResult = {
        totalPersons: persons.length,
        matched: 0,
        skippedExisting: 0,
        unmatchedPersons: [],
        unmatchedFiles: [],
        errors: [],
    }

    // 三张索引表：精确 / 去尾号 / 去前号。同一文件可出现在多张表中，用 used 保证只分配一次。
    const exact = new Map<string, AvatarSourceFile>()
    const byTrailing = new Map<string, AvatarSourceFile>()
    const byLeading = new Map<string, AvatarSourceFile>()
    for (const file of files) {
        const key = normalizeName(file.baseName)
        if (!key) {
            continue
        }
        if (!exact.has(key)) {
            exact.set(key, file)
        }
        const trailing = stripTrailingSerial(key)
        if (trailing && !byTrailing.has(trailing)) {
            byTrailing.set(trailing, file)
        }
        const leading = stripLeadingSerial(key)
        if (leading && !byLeading.has(leading)) {
            byLeading.set(leading, file)
        }
    }

    const used = new Set<string>()

    function take(key: string): AvatarSourceFile | undefined {
        const file = exact.get(key)
        if (file && !used.has(file.key)) {
            used.add(file.key)
            return file
        }
        return undefined
    }

    for (const person of persons) {
        const display = person.name || (person as any).uid || ''
        if (!display) {
            continue
        }
        if (!overwrite && isLocalAvatar(person.avatar)) {
            result.skippedExisting++
            continue
        }

        const key = normalizeName(display)
        let file = take(key)
        if (!file) {
            const trailing = stripTrailingSerial(key)
            if (trailing) {
                const candidate = byTrailing.get(trailing)
                if (candidate && !used.has(candidate.key)) {
                    used.add(candidate.key)
                    file = candidate
                }
            }
        }
        if (!file) {
            const leading = stripLeadingSerial(key)
            if (leading) {
                const candidate = byLeading.get(leading)
                if (candidate && !used.has(candidate.key)) {
                    used.add(candidate.key)
                    file = candidate
                }
            }
        }

        if (!file) {
            result.unmatchedPersons.push(display)
            continue
        }

        try {
            const dataUrl = await fileToAvatarDataUrl(file.blob, maxSize, quality)
            await apply(person.id, dataUrl)
            result.matched++
        }
        catch (error: any) {
            result.errors.push({ name: display, reason: error?.message || '头像处理失败' })
        }
    }

    result.unmatchedFiles = files.filter(file => !used.has(file.key)).map(file => file.name)
    return result
}

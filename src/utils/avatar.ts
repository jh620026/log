/**
 * 头像本地化工具
 * ------------------------------------------------------------------
 * 原项目把人员头像存成外链 URL（如百度图片），离线或换机器后无法加载。
 * 本模块把头像压缩为 dataURL 直接写回 person.avatar 字段：
 *   1. 渲染层无需改动 —— dataURL 本身是合法的 <img src>；
 *   2. 天然随 IndexedDB / 数据包迁移，复制到别的电脑即可用；
 *   3. 统一压缩到指定边长，避免 IndexedDB 体积膨胀。
 */

export interface LocalizeResult {
    total: number
    success: number
    failed: number
    skipped: number
    failures: { name: string, avatar: string, reason: string }[]
}

/** 判断头像是否已经是本地内嵌数据 */
export function isLocalAvatar(avatar: string | undefined | null): boolean {
    return typeof avatar === 'string' && /^data:image\//i.test(avatar.trim())
}

/** 判断是否为空头像 */
export function isEmptyAvatar(avatar: string | undefined | null): boolean {
    return !avatar || !avatar.trim()
}

/** 把 File / Blob 压缩为 dataURL（正方形裁剪 + JPEG 压缩） */
export function fileToAvatarDataUrl(file: Blob, maxSize = 240, quality = 0.82): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(new Error('读取头像文件失败'))
        reader.onload = () => {
            const dataUrl = String(reader.result)
            compressDataUrl(dataUrl, maxSize, quality).then(resolve).catch(reject)
        }
        reader.readAsDataURL(file)
    })
}

/** 压缩一个 dataURL（居中正方形裁剪） */
export function compressDataUrl(dataUrl: string, maxSize = 240, quality = 0.82): Promise<string> {
    return new Promise((resolve, reject) => {
        const img = new Image()
        img.onload = () => {
            try {
                const size = Math.min(img.naturalWidth, img.naturalHeight)
                const sx = (img.naturalWidth - size) / 2
                const sy = (img.naturalHeight - size) / 2
                const target = Math.min(size, maxSize)
                const canvas = document.createElement('canvas')
                canvas.width = target
                canvas.height = target
                const ctx = canvas.getContext('2d')
                if (!ctx) {
                    reject(new Error('无法创建 Canvas 上下文'))
                    return
                }
                ctx.drawImage(img, sx, sy, size, size, 0, 0, target, target)
                resolve(canvas.toDataURL('image/jpeg', quality))
            }
            catch (err) {
                reject(err)
            }
        }
        img.onerror = () => reject(new Error('图片解码失败'))
        img.src = dataUrl
    })
}

/**
 * 把外链头像 URL 转换为本地 dataURL。
 * 依次尝试：fetch(blob) -> Image(crossOrigin) -> 原图直转。
 * 由于跨域限制，部分站点可能失败，调用方应保留原始 URL 并计入失败。
 */
export async function remoteAvatarToDataUrl(url: string, maxSize = 240): Promise<string> {
    // 方式一：fetch 为 Blob（要求服务端允许 CORS）
    try {
        const resp = await fetch(url, { mode: 'cors', cache: 'force-cache' })
        if (!resp.ok) {
            throw new Error(`HTTP ${resp.status}`)
        }
        const blob = await resp.blob()
        if (!blob.type.startsWith('image/')) {
            throw new Error('响应不是图片')
        }
        return await fileToAvatarDataUrl(blob, maxSize)
    }
    catch {
        // 方式二：Image + crossOrigin（部分 CDN 允许）
        try {
            const dataUrl = await new Promise<string>((resolve, reject) => {
                const img = new Image()
                img.crossOrigin = 'anonymous'
                img.onload = () => {
                    const canvas = document.createElement('canvas')
                    const size = Math.min(img.naturalWidth, img.naturalHeight)
                    const target = Math.min(size, maxSize)
                    canvas.width = target
                    canvas.height = target
                    const ctx = canvas.getContext('2d')
                    if (!ctx) {
                        reject(new Error('无法创建 Canvas 上下文'))
                        return
                    }
                    ctx.drawImage(img, (img.naturalWidth - size) / 2, (img.naturalHeight - size) / 2, size, size, 0, 0, target, target)
                    resolve(canvas.toDataURL('image/jpeg', 0.82))
                }
                img.onerror = () => reject(new Error('跨域图片加载失败'))
                img.src = url
            })
            return dataUrl
        }
        catch (err: any) {
            throw new Error(err?.message || '外链头像本地化失败')
        }
    }
}

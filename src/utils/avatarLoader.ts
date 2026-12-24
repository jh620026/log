/**
 * 首页头像读取优化
 * ------------------------------------------------------------------
 * 主页（照片墙 / 3D 球）的照片读取原来存在三个瓶颈：
 *   1. 同一张头像被 100+ 张卡片同时引用，浏览器仍会按「元素」重复进入图片加载流程；
 *   2. randomBallData 每 200ms 重新给 <img src> 赋值，导致图片反复闪烁重新解码；
 *   3. 每 200ms 对 4 张卡片做全量 style / innerHTML 写入，触发 CSS3D 整体重排。
 *
 * 本模块用「一次性预解码 + 去重引用 + 只在变化时写入」来解决：
 *   - 同一 URL 只解码一次，预热完成后各卡片直接命中内存；
 *   - 给 <img> 加 decoding="async"，避免长任务阻塞首屏；
 *   - 头像地址未变化时不重新赋值，杜绝闪烁与重复解码。
 */

/** 头像解码完成队列上限，防止弱网下堆叠过多挂起任务 */
const MAX_MEMORY_CACHE = 500

/** 单张头像预解码的兜底超时（ms），避免异常环境挂起业务 */
const AVATAR_PRELOAD_TIMEOUT = 5000

/** 已进入解码队列的头像地址，避免重复请求 */
const pendingAvatars = new Set<string>()

/** 已完成解码的头像地址（浏览器解码缓存） */
const decodedAvatars = new Set<string>()

/**
 * 判断头像是否值得预加载。
 * 外链、dataURL 都可以预解码；空值、纯色占位不处理。
 */
export function isPreloadableAvatar(avatar: string | undefined | null): boolean {
    if (!avatar) {
        return false
    }
    const value = avatar.trim()
    if (!value) {
        return false
    }
    // blob: 是运行时临时地址，随页面销毁，不需要预热
    return !value.startsWith('blob:')
}

/**
 * 预热头像：让浏览器提前完成「下载 → 解码 → 缓存」。
 * 返回 Promise，解码完成即 resolve（失败也 resolve，不阻塞业务）。
 */
export function preloadAvatar(avatar: string): Promise<void> {
    if (!isPreloadableAvatar(avatar) || decodedAvatars.has(avatar)) {
        return Promise.resolve()
    }
    if (pendingAvatars.has(avatar)) {
        return Promise.resolve()
    }
    if (pendingAvatars.size >= MAX_MEMORY_CACHE) {
        return Promise.resolve()
    }
    pendingAvatars.add(avatar)

    return new Promise<void>((resolve) => {
        let settled = false
        const done = () => {
            if (settled) {
                return
            }
            settled = true
            pendingAvatars.delete(avatar)
            decodedAvatars.add(avatar)
            resolve()
        }
        const img = new Image()
        // 与卡片 <img> 保持一致的解码策略，提升缓存命中率
        img.decoding = 'async'
        img.onload = done
        img.onerror = () => {
            // 失败也标记为一次尝试，避免每次 randomBallData 都重复请求坏链
            done()
        }
        img.src = avatar
        // 部分浏览器支持 decode()，提前完成解码
        if (typeof img.decode === 'function') {
            img.decode().then(done).catch(() => {
                // 忽略 decode 失败，交给 onload / onerror 处理
            })
        }
        // 兜底：极少数环境既不触发 onload 也不触发 onerror（如 jsdom），
        // 超时后放行，避免业务被挂起；真实环境下图片不会超过该时长才可用
        setTimeout(done, AVATAR_PRELOAD_TIMEOUT)
    })
}

/**
 * 批量预热一组头像（去重 + 并发上限）。
 * 优先保证 priority 列表里的头像先解码，再处理其余头像。
 * @param avatars 头像地址列表
 * @param concurrency 同时解码数量
 * @param priority 优先解码的头像地址
 */
export async function preloadAvatars(
    avatars: (string | undefined | null)[],
    concurrency = 8,
    priority: (string | undefined | null)[] = [],
): Promise<void> {
    const seen = new Set<string>()
    const unique: string[] = []
    const pushUnique = (avatar: string | undefined | null) => {
        if (!avatar || !isPreloadableAvatar(avatar) || seen.has(avatar)) {
            return
        }
        if (decodedAvatars.has(avatar) || pendingAvatars.has(avatar)) {
            return
        }
        seen.add(avatar)
        unique.push(avatar)
    }
    priority.forEach(pushUnique)
    avatars.forEach(pushUnique)
    if (!unique.length) {
        return
    }

    let cursor = 0
    const workers = Array.from({ length: Math.min(concurrency, unique.length) }, async () => {
        while (cursor < unique.length) {
            const avatar = unique[cursor++]
            await preloadAvatar(avatar)
        }
    })
    await Promise.all(workers)
}

/**
 * 给头像 <img> 打上非阻塞加载标记，减少首屏解码造成的掉帧。
 */
export function applyAvatarLoadingHint(img: HTMLImageElement | null | undefined): void {
    if (!img) {
        return
    }
    img.decoding = 'async'
    img.loading = 'lazy'
    img.draggable = false
}

/**
 * 只在头像地址真正发生变化时才写入 src。
 * 这是消除「每 200ms 图片闪烁、重复解码」的关键。
 * @returns 是否发生了写入
 */
export function assignAvatarSrc(img: HTMLImageElement | null | undefined, avatar: string | undefined | null): boolean {
    if (!img) {
        return false
    }
    const next = avatar ?? ''
    if (img.getAttribute('src') === next) {
        return false
    }
    img.setAttribute('src', next)
    return true
}

/** 清空解码状态（用于热更新 / 测试） */
export function resetAvatarCache(): void {
    pendingAvatars.clear()
    decodedAvatars.clear()
}

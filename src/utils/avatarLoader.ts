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
 *   - 头像地址未变化时不重新赋值，杜绝重复解码；
 *   - 首屏首次加载时先占位、load 之后淡入，避免照片突兀弹出；
 *   - 之后的换图（照片墙随机变换）直接切 src，不再回到占位态，保证瞬时切换不闪烁。
 */

/** 头像解码完成队列上限，防止弱网下堆叠过多挂起任务 */
const MAX_MEMORY_CACHE = 500

/** 单张头像预解码的兜底超时（ms），避免异常环境挂起业务 */
const AVATAR_PRELOAD_TIMEOUT = 5000

/** 头像尚未加载完成时挂在 <img> 上的占位 class（样式里做 opacity 淡入） */
export const AVATAR_PENDING_CLASS = 'avatar-pending'

/** 已进入解码队列的头像地址，避免重复请求 */
const pendingAvatars = new Set<string>()

/** 已完成解码的头像地址（浏览器解码缓存） */
const decodedAvatars = new Set<string>()

/** 已打过加载标记的 <img>：useElementStyle 每 200ms 都会摸一次同一批元素，避免重复写属性 */
let hintedAvatars = new WeakSet<HTMLImageElement>()

/** 已绑定淡入监听的 <img>：保证 load / error 只绑定一次 */
let revealAvatars = new WeakSet<HTMLImageElement>()

/** 判断是否为图片元素（非头像模式下卡片第 4 个子节点是占位 div） */
function isImageElement(el: unknown): el is HTMLImageElement {
    return typeof HTMLImageElement !== 'undefined' && el instanceof HTMLImageElement
}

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
 * 给头像 <img> 打上加载标记，减少首屏解码造成的掉帧。
 *
 * 关于 loading 策略：CSS3D 场景用 transform 做布局，卡片会「飞」进视口，
 * 浏览器的懒加载判定基于可见性且不会随 transform 动画及时重新判定，
 * 一旦保持 loading="lazy"，卡片就会在球/照片墙里长时间不出图。
 * 因此这里统一用 eager，节奏控制交给 preloadAvatars（并发 8 + 优先队列）：
 * 真实请求数量只等于「去重后的人数」，不会因为 119 张卡片而翻倍。
 */
export function applyAvatarLoadingHint(img: HTMLImageElement | null | undefined): void {
    if (!isImageElement(img) || hintedAvatars.has(img)) {
        return
    }
    hintedAvatars.add(img)
    img.decoding = 'async'
    img.loading = 'eager'
    img.draggable = false
}

/**
 * 绑定头像淡入：首屏首次加载时挂上占位 class，load / error 后移除，配合 CSS transition 淡入。
 * 同一元素只会绑定一次监听（useElementStyle 每 200ms 会反复操作同一批 <img>）。
 * 后续换图（照片墙随机变换）不再重新进入占位态，见 assignAvatarSrc。
 */
export function bindAvatarReveal(img: HTMLImageElement | null | undefined): void {
    if (!isImageElement(img) || revealAvatars.has(img)) {
        return
    }
    revealAvatars.add(img)
    const reveal = () => {
        img.classList.remove(AVATAR_PENDING_CLASS)
    }
    // 已经可用（内存缓存命中 / 无需加载）时直接展示，避免无意义地闪一下
    if (!img.complete || img.naturalWidth === 0) {
        img.classList.add(AVATAR_PENDING_CLASS)
    }
    img.addEventListener('load', reveal)
    img.addEventListener('error', reveal)
}

/**
 * 只在头像地址真正发生变化时才写入 src。
 * 这是消除「每 200ms 图片重复解码」的关键。
 *
 * 关于占位淡入：只由 bindAvatarReveal 在首屏首次加载时负责（那时元素还没 reveal 过）。
 * 这里换 src 不再重新挂 avatar-pending —— 照片墙每 200ms 会随机换图，
 * 若每次都回到 opacity:0 + 200ms 淡入，整面墙会持续半透明闪烁，
 * 「照片随机变换」看起来就像一直没加载出来。
 * preloadHomeAvatars 已经预解码了全部人员头像，随机换图基本都命中内存缓存，
 * 直接换 src 即可瞬时切换。
 * @returns 是否发生了写入
 */
export function assignAvatarSrc(img: HTMLImageElement | null | undefined, avatar: string | undefined | null): boolean {
    if (!isImageElement(img)) {
        return false
    }
    const next = avatar ?? ''
    if (img.getAttribute('src') === next) {
        return false
    }
    img.setAttribute('src', next)
    return true
}

/** 清空解码与元素标记状态（用于热更新 / 测试） */
export function resetAvatarCache(): void {
    pendingAvatars.clear()
    decodedAvatars.clear()
    hintedAvatars = new WeakSet<HTMLImageElement>()
    revealAvatars = new WeakSet<HTMLImageElement>()
}

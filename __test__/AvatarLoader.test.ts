import { beforeEach, describe, expect, it } from 'vitest'
import {
    applyAvatarLoadingHint,
    assignAvatarSrc,
    AVATAR_PENDING_CLASS,
    bindAvatarReveal,
    isPreloadableAvatar,
    preloadAvatars,
    resetAvatarCache,
} from '@/utils/avatarLoader'

describe('avatarLoader', () => {
    beforeEach(() => {
        resetAvatarCache()
    })

    it('过滤空值与 blob 临时地址', () => {
        expect(isPreloadableAvatar(undefined)).toBe(false)
        expect(isPreloadableAvatar('')).toBe(false)
        expect(isPreloadableAvatar('   ')).toBe(false)
        expect(isPreloadableAvatar('blob:http://localhost/xxx')).toBe(false)
        expect(isPreloadableAvatar('data:image/jpeg;base64,abc')).toBe(true)
        expect(isPreloadableAvatar('https://example.com/a.png')).toBe(true)
    })

    it('头像地址未变化时不重复写入 src', () => {
        const img = document.createElement('img')
        img.setAttribute('src', 'https://example.com/a.png')

        expect(assignAvatarSrc(img, 'https://example.com/a.png')).toBe(false)
        expect(img.getAttribute('src')).toBe('https://example.com/a.png')
    })

    it('头像地址变化时才写入 src', () => {
        const img = document.createElement('img')
        expect(assignAvatarSrc(img, 'https://example.com/a.png')).toBe(true)
        expect(img.getAttribute('src')).toBe('https://example.com/a.png')

        expect(assignAvatarSrc(img, 'https://example.com/b.png')).toBe(true)
        expect(img.getAttribute('src')).toBe('https://example.com/b.png')
    })

    it('批量预热时对头像去重', async () => {
        const avatars = [
            'https://example.com/a.png',
            'https://example.com/a.png',
            'https://example.com/b.png',
            '',
        ]
        // 不等待真实网络：jsdom 不会真正加载图片，用超时兜底保证不挂起
        await expect(preloadAvatars(avatars, 2)).resolves.toBeUndefined()
    }, 15000)

    it('给图片打上异步解码标记，并用 eager 代替 lazy', () => {
        const img = document.createElement('img')
        applyAvatarLoadingHint(img)
        expect(img.decoding).toBe('async')
        // CSS3D 用 transform 布局，lazy 会让卡片进到眼前仍然不出图
        expect(img.loading).toBe('eager')
        expect(img.draggable).toBe(false)
    })

    it('同一元素只打一次加载标记（重复调用不改写属性）', () => {
        const img = document.createElement('img')
        applyAvatarLoadingHint(img)
        // 模拟外部把属性改掉，重复调用应直接短路，不再写回
        img.loading = 'lazy'
        applyAvatarLoadingHint(img)
        expect(img.loading).toBe('lazy')
    })

    it('非图片节点不会被当成头像处理', () => {
        const div = document.createElement('div')
        applyAvatarLoadingHint(div as unknown as HTMLImageElement)
        bindAvatarReveal(div as unknown as HTMLImageElement)
        expect(div.classList.contains(AVATAR_PENDING_CLASS)).toBe(false)
        expect(assignAvatarSrc(div as unknown as HTMLImageElement, 'https://example.com/a.png')).toBe(false)
    })

    it('头像加载完成前处于占位态，load 之后淡入', () => {
        const img = document.createElement('img')
        bindAvatarReveal(img)
        expect(img.classList.contains(AVATAR_PENDING_CLASS)).toBe(true)

        img.dispatchEvent(new Event('load'))
        expect(img.classList.contains(AVATAR_PENDING_CLASS)).toBe(false)
    })

    it('加载失败同样退出占位态，不会一直空白', () => {
        const img = document.createElement('img')
        bindAvatarReveal(img)
        expect(img.classList.contains(AVATAR_PENDING_CLASS)).toBe(true)

        img.dispatchEvent(new Event('error'))
        expect(img.classList.contains(AVATAR_PENDING_CLASS)).toBe(false)
    })

    it('已可用（缓存命中）的头像不进入占位态', () => {
        const img = document.createElement('img')
        Object.defineProperty(img, 'complete', { value: true })
        Object.defineProperty(img, 'naturalWidth', { value: 128 })
        bindAvatarReveal(img)
        expect(img.classList.contains(AVATAR_PENDING_CLASS)).toBe(false)
    })

    it('重复绑定淡入监听不会重新进入占位态', () => {
        const img = document.createElement('img')
        bindAvatarReveal(img)
        img.dispatchEvent(new Event('load'))
        expect(img.classList.contains(AVATAR_PENDING_CLASS)).toBe(false)

        // useElementStyle 每 200ms 都会摸到同一个 <img>，不能重复挂监听
        bindAvatarReveal(img)
        expect(img.classList.contains(AVATAR_PENDING_CLASS)).toBe(false)
    })

    it('src 变化后瞬时切换，不重新进入占位态', () => {
        const img = document.createElement('img')
        bindAvatarReveal(img)
        img.dispatchEvent(new Event('load'))

        expect(assignAvatarSrc(img, 'https://example.com/a.png')).toBe(true)
        expect(img.getAttribute('src')).toBe('https://example.com/a.png')
        // 照片墙每 200ms 随机换图，若每次都回到 opacity:0 + 200ms 淡入会一直半透明闪烁
        expect(img.classList.contains(AVATAR_PENDING_CLASS)).toBe(false)

        // 地址没变时不重新写 src，也不会回到占位态
        expect(assignAvatarSrc(img, 'https://example.com/a.png')).toBe(false)
        expect(img.classList.contains(AVATAR_PENDING_CLASS)).toBe(false)
    })

    it('从未 reveal 过的元素换图后仍处于占位态，等首次 load 才淡入', () => {
        const img = document.createElement('img')
        bindAvatarReveal(img)
        expect(img.classList.contains(AVATAR_PENDING_CLASS)).toBe(true)

        // 首屏还没出图就换了地址：仍保持占位，不能提前露出半张图
        expect(assignAvatarSrc(img, 'https://example.com/a.png')).toBe(true)
        expect(img.classList.contains(AVATAR_PENDING_CLASS)).toBe(true)

        img.dispatchEvent(new Event('load'))
        expect(img.classList.contains(AVATAR_PENDING_CLASS)).toBe(false)
    })
})

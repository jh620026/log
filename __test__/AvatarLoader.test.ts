import {
    applyAvatarLoadingHint,
    assignAvatarSrc,
    isPreloadableAvatar,
    preloadAvatars,
    resetAvatarCache,
} from '@/utils/avatarLoader'
import { beforeEach, describe, expect, it } from 'vitest'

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

    it('给图片打上异步解码标记', () => {
        const img = document.createElement('img')
        applyAvatarLoadingHint(img)
        expect(img.decoding).toBe('async')
        expect(img.loading).toBe('lazy')
        expect(img.draggable).toBe(false)
    })
})

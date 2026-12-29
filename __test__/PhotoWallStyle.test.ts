import { describe, expect, it } from 'vitest'
import { useElementStyle } from '@/hooks/useElement'
import { AVATAR_PENDING_CLASS } from '@/utils/avatarLoader'

interface ICardFixture {
    element: HTMLElement
    avatar: HTMLImageElement
}

/** 复刻 initThreeJs 里创建卡片 DOM 的结构：编号 / 姓名 / 详情 / 头像 */
function createCard(): ICardFixture {
    const element = document.createElement('div')
    element.className = 'element-card'
    const id = document.createElement('div')
    id.className = 'card-id'
    const name = document.createElement('div')
    name.className = 'card-name'
    const detail = document.createElement('div')
    detail.className = 'card-detail'
    const avatar = document.createElement('img')
    avatar.className = 'card-avatar'
    element.append(id, name, detail, avatar)
    return { element, avatar }
}

const baseProps = {
    patternList: [1],
    patternColor: '#ff0000',
    cardColor: '#00ff88',
    cardSize: { width: 140, height: 120 },
    scale: 1,
    textSize: 20,
}

function person(overrides: Record<string, unknown> = {}) {
    return ({
        id: 1,
        uid: '001',
        name: '张三',
        department: '研发',
        identity: '工程师',
        avatar: 'https://example.com/a.png',
        ...overrides,
    }) as any
}

describe('useElementStyle 照片墙分支', () => {
    it('非中奖态写入 cardColor 的随机明暗背景色，并随每次刷新变化', () => {
        const { element } = createCard()

        // index=5 → index+1=6 不在 patternList([1]) 里，走 cardColor 随机明暗分支
        useElementStyle({ ...baseProps, element, person: person(), index: 5, mod: 'default', photoWall: true })

        expect(element.className).toBe('element-card photo-wall-card')
        // 浏览器会把 rgba 序列化成逗号后带空格的形式；alpha 在 0.25~0.75 之间随机
        expect(element.style.backgroundColor).toMatch(/^rgba\(0, 255, 136, 0\.\d+\)$/)
        // 光环颜色仍按设置的颜色写入
        expect(element.style.getPropertyValue('--halo-core')).toBe('rgba(0,255,136,0.95)')

        // randomBallData 每 200ms 再跑一次，随机明暗必须真的在变（卡片颜色与设置颜色保持关联）
        const seen = new Set<string>()
        for (let i = 0; i < 8; i++) {
            useElementStyle({ ...baseProps, element, person: person(), index: 5, mod: 'default', photoWall: true })
            seen.add(element.style.backgroundColor)
        }
        expect(seen.size).toBeGreaterThan(1)
    })

    it('图案卡片在照片墙下写入 patternColor 的随机亮底背景', () => {
        const { element } = createCard()

        // baseProps.patternList = [1]，index=0 → index+1=1 命中图案卡
        useElementStyle({ ...baseProps, element, person: person(), index: 0, mod: 'default', photoWall: true })

        // patternColor(#ff0000) 随机 0.8~1.0；alpha 四舍五入到 1 时 jsdom 会序列化成 rgb()
        expect(element.style.backgroundColor).toMatch(/^rgba?\(255, 0, 0(?:, (?:0\.\d+|1))?\)$/)
        // 图案卡用的是 patternColor，不是 cardColor
        expect(element.style.backgroundColor).not.toContain('136')
    })

    it('随机刷新（换人）会把照片换成随机人员的头像，且不再重新淡出', () => {
        const { element, avatar } = createCard()

        useElementStyle({
            ...baseProps,
            element,
            person: person({ avatar: 'https://example.com/a.png' }),
            index: 3,
            mod: 'default',
            photoWall: true,
        })
        expect(avatar.getAttribute('src')).toBe('https://example.com/a.png')
        // 首屏首次加载：进入占位态，等 load 之后淡入
        expect(avatar.classList.contains(AVATAR_PENDING_CLASS)).toBe(true)
        avatar.dispatchEvent(new Event('load'))
        expect(avatar.classList.contains(AVATAR_PENDING_CLASS)).toBe(false)

        // randomBallData 每 200ms 会用随机人员再跑一次 → 照片随机变换（即时切换，不回到占位态）
        useElementStyle({
            ...baseProps,
            element,
            person: person({ id: 9, uid: '009', name: '李四', avatar: 'https://example.com/b.png' }),
            index: 3,
            mod: 'default',
            photoWall: true,
        })
        expect(avatar.getAttribute('src')).toBe('https://example.com/b.png')
        expect(avatar.classList.contains(AVATAR_PENDING_CLASS)).toBe(false)
    })

    it('光环呼吸错峰：按序号给出固定的负延迟', () => {
        const first = createCard()
        const second = createCard()

        useElementStyle({ ...baseProps, element: first.element, person: person(), index: 0, mod: 'default', photoWall: true })
        useElementStyle({ ...baseProps, element: second.element, person: person(), index: 1, mod: 'default', photoWall: true })

        expect(first.element.style.getPropertyValue('--halo-delay')).toBe('0s')
        expect(second.element.style.getPropertyValue('--halo-delay')).toBe('-0.25s')
    })

    it('中奖态保留背景色，并把照片换成中奖者本人的照片', () => {
        const { element, avatar } = createCard()
        avatar.setAttribute('src', 'https://example.com/other.png')

        useElementStyle({
            ...baseProps,
            element,
            person: person({ avatar: 'https://example.com/winner.png', name: '中奖者' }),
            index: 0,
            mod: 'lucky',
            photoWall: true,
        })

        expect(element.className).toBe('lucky-element-card lucky-photo-card')
        // 浏览器会把 rgba 序列化成逗号后带空格的形式
        expect(element.style.backgroundColor).toBe('rgba(0, 255, 136, 0.8)')
        expect(avatar.getAttribute('src')).toBe('https://example.com/winner.png')
        // 中奖者名字显示在照片下方
        expect(element.children[1].textContent).toBe('中奖者')
    })

    it('随机人 → 换随机人照片；person 为空（ESC 回墙 / transform onComplete）→ 照片保持不变', () => {
        const { element, avatar } = createCard()
        avatar.setAttribute('src', 'https://example.com/self.png')

        useElementStyle({
            ...baseProps,
            element,
            person: person({ avatar: 'https://example.com/random.png' }),
            index: 0,
            mod: 'default',
            photoWall: true,
        })

        // 照片随机变换：跟随 randomBallData 传入的随机人员
        expect(avatar.getAttribute('src')).toBe('https://example.com/random.png')
        expect(avatar.loading).toBe('eager')
        expect(avatar.decoding).toBe('async')

        // returnToPhotoWall / transform onComplete 传的是空对象：不能清空、不能重新进占位态
        avatar.dispatchEvent(new Event('load'))
        expect(avatar.classList.contains(AVATAR_PENDING_CLASS)).toBe(false)
        useElementStyle({ ...baseProps, element, person: {} as any, index: 0, mod: 'default', photoWall: true })
        expect(avatar.getAttribute('src')).toBe('https://example.com/random.png')
        expect(avatar.classList.contains(AVATAR_PENDING_CLASS)).toBe(false)
    })

    it('中奖换图后回照片墙：空 person 保持中奖者照片，随机刷新再换成随机照片', () => {
        const { element, avatar } = createCard()
        avatar.setAttribute('src', 'https://example.com/self.png')

        // 中奖：换成中奖者本人照片
        useElementStyle({
            ...baseProps,
            element,
            person: person({ avatar: 'https://example.com/winner.png' }),
            index: 0,
            mod: 'lucky',
            photoWall: true,
        })
        expect(avatar.getAttribute('src')).toBe('https://example.com/winner.png')

        // 按 ESC 回照片墙（returnToPhotoWall 传的是空对象）→ 照片保持不动，不闪不白
        useElementStyle({ ...baseProps, element, person: {} as any, index: 0, mod: 'default', photoWall: true })
        expect(avatar.getAttribute('src')).toBe('https://example.com/winner.png')

        // 下一次随机刷新传入随机人员 → 照片随机变换
        useElementStyle({
            ...baseProps,
            element,
            person: person({ avatar: 'https://example.com/random.png' }),
            index: 0,
            mod: 'default',
            photoWall: true,
        })
        expect(avatar.getAttribute('src')).toBe('https://example.com/random.png')
    })

    it('连续两次传入相同 boxShadow 原始串只写一次（浏览器序列化形式不同也不重写）', () => {
        const { element } = createCard()

        useElementStyle({ ...baseProps, element, person: person(), index: 0, mod: 'default', photoWall: true })
        // 模拟 Chrome 的序列化结果：颜色前置 + 补齐 0px，和我们写入的原始串完全对不上
        element.style.boxShadow = 'rgba(0, 255, 136, 0.5) 0px 0px 12px 0px'
        const serialized = element.style.boxShadow
        expect(serialized).toContain('0px')

        useElementStyle({ ...baseProps, element, person: person(), index: 0, mod: 'default', photoWall: true })
        // 原始串没变 → 直接跳过写入，序列化结果保持原样
        expect(element.style.boxShadow).toBe(serialized)
    })

    it('hover 监听与「上次写入值」缓存保持一致，悬停后能被下一次刷新还原', () => {
        const { element } = createCard()
        const props = { ...baseProps, element, person: person(), index: 0, mod: 'default' as const, type: 'add' as const }

        useElementStyle(props)
        const baseBorder = element.style.border
        const baseShadow = element.style.boxShadow

        element.dispatchEvent(new MouseEvent('mouseenter'))
        expect(element.style.boxShadow).not.toBe(baseShadow)

        // 悬停后缓存被更新，下一次刷新必须把样式写回来，否则会一直停在 hover 态
        useElementStyle({ ...props })
        expect(element.style.border).toBe(baseBorder)
        expect(element.style.boxShadow).toBe(baseShadow)
    })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { useElementStyle } from '@/hooks/useElement'
import { AVATAR_PENDING_CLASS } from '@/utils/avatarLoader'

interface ICardFixture {
    element: HTMLElement
    avatar: HTMLImageElement
}

interface IHaloColor {
    rgb: string
    alpha: number
}

/** 与实现同款：透明度保留 3 位小数（0.8 * 0.45 会带出 0.9100000000000001 这种浮点脏值） */
function roundAlpha(value: number): number {
    return Math.round(value * 1000) / 1000
}

/** 读取 --halo-* 变量，拆成 "r,g,b" 与 alpha 两段 */
function readHalo(element: HTMLElement, name: string): IHaloColor {
    const raw = element.style.getPropertyValue(name)
    const match = raw.match(/^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/)
    if (!match) {
        throw new Error(`${name} 不是预期的 rgba 形式: ${raw}`)
    }
    return {
        rgb: `${match[1]},${match[2]},${match[3]}`,
        alpha: Number(match[4]),
    }
}

/** 从 jsdom 序列化后的颜色串里取 alpha（rgb() 形式视为 1） */
function readAlpha(color: string): number {
    const match = color.match(/rgba?\(([^)]+)\)/)
    if (!match) {
        throw new Error(`无法解析颜色: ${color}`)
    }
    const parts = match[1].split(',').map(part => part.trim())
    return parts.length > 3 ? Number(parts[3]) : 1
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
    afterEach(() => {
        vi.restoreAllMocks()
    })

    it('普通卡：底色与光环同源 cardColor，光环明暗随底色随机同步', () => {
        const { element } = createCard()

        // index=5 → index+1=6 不在 patternList([1]) 里，走 cardColor 随机明暗分支
        useElementStyle({ ...baseProps, element, person: person(), index: 5, mod: 'default', photoWall: true })

        expect(element.className).toBe('element-card photo-wall-card')
        // 浏览器会把 rgba 序列化成逗号后带空格的形式；alpha 在 0.25~0.75 之间随机
        expect(element.style.backgroundColor).toMatch(/^rgba\(0, 255, 136, 0\.\d+\)$/)
        // 底色 alpha 每次刷新随机，光环颜色跟随卡片颜色（cardColor → 0,255,136）
        const bgAlpha = readAlpha(element.style.backgroundColor)
        expect(bgAlpha).toBeGreaterThanOrEqual(0.25)
        expect(bgAlpha).toBeLessThanOrEqual(0.75)

        const core = readHalo(element, '--halo-core')
        const mid = readHalo(element, '--halo-mid')
        const soft = readHalo(element, '--halo-soft')
        expect(core.rgb).toBe('0,255,136')
        expect(mid.rgb).toBe('0,255,136')
        expect(soft.rgb).toBe('0,255,136')

        // 明暗公式：strength = 0.55 + 底色 alpha * 0.45，core/mid/soft = 1 : 0.58 : 0.26
        const strength = 0.55 + bgAlpha * 0.45
        expect(core.alpha).toBeCloseTo(strength, 2)
        expect(mid.alpha).toBeCloseTo(strength * 0.58, 2)
        expect(soft.alpha).toBeCloseTo(strength * 0.26, 2)

        // randomBallData 每 200ms 再跑一次，底色与光环明暗必须一起真的在变
        const seenBg = new Set<string>()
        const seenHalo = new Set<string>()
        for (let i = 0; i < 8; i++) {
            useElementStyle({ ...baseProps, element, person: person(), index: 5, mod: 'default', photoWall: true })
            seenBg.add(element.style.backgroundColor)
            seenHalo.add(element.style.getPropertyValue('--halo-core'))
        }
        expect(seenBg.size).toBeGreaterThan(1)
        expect(seenHalo.size).toBeGreaterThan(1)
    })

    it('光环明暗与底色随机同步：同一个随机数推导，底色越亮光环越亮', () => {
        const cores: number[] = []
        for (const random of [0.1, 0.9]) {
            const { element } = createCard()
            vi.spyOn(Math, 'random').mockReturnValue(random)

            useElementStyle({ ...baseProps, element, person: person(), index: 5, mod: 'default', photoWall: true })
            vi.restoreAllMocks()

            const bgAlpha = random * 0.5 + 0.25
            const strength = 0.55 + bgAlpha * 0.45
            // 底色 alpha 就是这个随机数算出来的
            expect(readAlpha(element.style.backgroundColor)).toBeCloseTo(bgAlpha, 3)

            const core = readHalo(element, '--halo-core')
            const mid = readHalo(element, '--halo-mid')
            const soft = readHalo(element, '--halo-soft')
            // 光环三个变量由同一个 strength 按固定比例推导
            expect(core.alpha).toBe(roundAlpha(strength))
            expect(mid.alpha).toBe(roundAlpha(strength * 0.58))
            expect(soft.alpha).toBe(roundAlpha(strength * 0.26))
            expect(core.alpha).toBeGreaterThan(soft.alpha)
            cores.push(core.alpha)
        }
        // 随机数更大 → 底色更亮 → 光环也一定更亮（不再是写死的固定透明度）
        expect(cores[1]).toBeGreaterThan(cores[0])
    })

    it('同一次计算只取一个随机数：底色与光环不会各自取随机值', () => {
        // 普通卡：第一次取值 0.9（亮底），之后再取值固定返回 0.1（暗）
        // → 若底色与光环各自取随机数，光环明暗会和底色对不上，且调用次数会变成 2
        const normalRandom = vi.spyOn(Math, 'random').mockReturnValueOnce(0.9).mockReturnValue(0.1)
        const { element } = createCard()
        useElementStyle({ ...baseProps, element, person: person(), index: 5, mod: 'default', photoWall: true })
        expect(normalRandom).toHaveBeenCalledTimes(1)

        const bgAlpha = 0.9 * 0.5 + 0.25
        const strength = 0.55 + bgAlpha * 0.45
        expect(readAlpha(element.style.backgroundColor)).toBeCloseTo(bgAlpha, 3)
        expect(readHalo(element, '--halo-core').alpha).toBe(roundAlpha(strength))
        expect(readHalo(element, '--halo-mid').alpha).toBe(roundAlpha(strength * 0.58))
        expect(readHalo(element, '--halo-soft').alpha).toBe(roundAlpha(strength * 0.26))
        normalRandom.mockRestore()

        // 图案卡：同样只取一个随机数
        const patternRandom = vi.spyOn(Math, 'random').mockReturnValueOnce(0.5).mockReturnValue(0.1)
        const pattern = createCard()
        useElementStyle({ ...baseProps, element: pattern.element, person: person(), index: 0, mod: 'default', photoWall: true })
        expect(patternRandom).toHaveBeenCalledTimes(1)
        expect(readHalo(pattern.element, '--halo-core').alpha).toBe(roundAlpha(0.55 + (0.5 * 0.2 + 0.8) * 0.45))
        patternRandom.mockRestore()

        // 中奖卡：底色与光环都是固定 0.8，一个随机数都不该取
        const luckyRandom = vi.spyOn(Math, 'random').mockReturnValue(0.5)
        const lucky = createCard()
        useElementStyle({
            ...baseProps,
            element: lucky.element,
            person: person(),
            cardColor: '#ffcc00',
            index: 0,
            mod: 'lucky',
            photoWall: true,
        })
        expect(luckyRandom).not.toHaveBeenCalled()
        expect(lucky.element.style.getPropertyValue('--halo-core')).toBe('rgba(255,204,0,0.91)')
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

    it('图案卡：光环与描边/外发光都跟随 patternColor，而不是 cardColor', () => {
        const random = 0.5
        vi.spyOn(Math, 'random').mockReturnValue(random)
        const { element } = createCard()

        useElementStyle({ ...baseProps, element, person: person(), index: 0, mod: 'default', photoWall: true })

        const bgAlpha = random * 0.2 + 0.8
        const strength = 0.55 + bgAlpha * 0.45
        expect(element.style.getPropertyValue('--halo-core')).toBe(`rgba(255,0,0,${roundAlpha(strength)})`)
        expect(element.style.getPropertyValue('--halo-mid')).toBe(`rgba(255,0,0,${roundAlpha(strength * 0.58)})`)
        expect(element.style.getPropertyValue('--halo-soft')).toBe(`rgba(255,0,0,${roundAlpha(strength * 0.26)})`)
        // 整卡颜色一致：描边与外发光同样是 patternColor（border 会被序列化成带空格形式）
        expect(element.style.border).toMatch(/rgba\(255, ?0, ?0, ?0\.25\)/)
        expect(element.style.boxShadow).toContain('rgba(255,0,0,0.5)')
        expect(element.style.border).not.toContain('136')
        expect(element.style.boxShadow).not.toContain('136')
    })

    it('中奖卡：光环跟随传入的 cardColor（lucky 模式即 luckyColor）', () => {
        const { element } = createCard()
        const luckyColor = '#ffcc00'

        useElementStyle({
            ...baseProps,
            element,
            cardColor: luckyColor,
            person: person({ name: '中奖者' }),
            index: 0,
            mod: 'lucky',
            photoWall: true,
        })

        // 中奖卡 bgAlpha 固定 0.8 → strength = 0.91，core/mid/soft = 0.91 / 0.528 / 0.237
        // 与原先写死的 0.95 / 0.55 / 0.25 基本一致，视觉不跳变
        expect(element.style.backgroundColor).toBe('rgba(255, 204, 0, 0.8)')
        expect(element.style.getPropertyValue('--halo-core')).toBe('rgba(255,204,0,0.91)')
        expect(element.style.getPropertyValue('--halo-mid')).toBe('rgba(255,204,0,0.528)')
        expect(element.style.getPropertyValue('--halo-soft')).toBe('rgba(255,204,0,0.237)')
        // 中奖者名字的 textShadow 仍然用传入的 cardColor
        expect(element.children[1].style.textShadow).toContain('rgba(255,204,0,0.95)')
    })

    it('光环变量值没变时不重写（浏览器序列化成带空格形式也不重写）', () => {
        const random = 0.5
        vi.spyOn(Math, 'random').mockReturnValue(random)
        const { element } = createCard()

        useElementStyle({ ...baseProps, element, person: person(), index: 0, mod: 'default', photoWall: true })
        const strength = 0.55 + (random * 0.2 + 0.8) * 0.45
        const expected = `rgba(255,0,0,${roundAlpha(strength)})`
        expect(element.style.getPropertyValue('--halo-core')).toBe(expected)

        // 模拟 Chrome 把自定义属性序列化成带空格的形式
        element.style.setProperty('--halo-core', 'rgba(255, 0, 0, 0.955)')
        useElementStyle({ ...baseProps, element, person: person(), index: 0, mod: 'default', photoWall: true })
        // 上次写入的原始串没变 → 直接跳过，不会每 200ms 重写一次
        expect(element.style.getPropertyValue('--halo-core')).toBe('rgba(255, 0, 0, 0.955)')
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

/*
 * 照片墙改造不得影响 3D 球 / 横铺分支的取色：
 * 这里锁定改造前的既有行为（图案卡只换底色、描边与外发光始终用 cardColor，且不写 --halo-*）。
 */
describe('useElementStyle 非照片墙分支（3D 球 / 横铺）取色不回归', () => {
    afterEach(() => {
        vi.restoreAllMocks()
    })

    it('图案卡：底色用 patternColor 随机亮底，描边/外发光仍用 cardColor', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.5)
        const { element } = createCard()

        useElementStyle({ ...baseProps, element, person: person(), index: 0, mod: 'default' })

        expect(element.className).toBe('element-card')
        // patternColor(#ff0000) 随机 0.8~1.0 → 0.5 * 0.2 + 0.8 = 0.9
        expect(element.style.backgroundColor).toBe('rgba(255, 0, 0, 0.9)')
        // 非照片墙分支的描边/外发光始终跟随 cardColor(#00ff88)，不能跟着图案卡改成 patternColor
        expect(element.style.border).toMatch(/rgba\(0, ?255, ?136, ?0\.25\)/)
        expect(element.style.boxShadow).toContain('rgba(0,255,136,0.5)')
    })

    it('普通卡 / 球态：底色用 cardColor 随机 0.25~0.75', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0)
        const { element } = createCard()
        useElementStyle({ ...baseProps, element, person: person(), index: 5, mod: 'default' })
        expect(element.style.backgroundColor).toBe('rgba(0, 255, 136, 0.25)')

        const sphere = createCard()
        useElementStyle({ ...baseProps, element: sphere.element, person: person(), index: 5, mod: 'sphere' })
        expect(sphere.element.style.backgroundColor).toBe('rgba(0, 255, 136, 0.25)')
    })

    it('中奖态：底色固定 0.8，类名为 lucky-element-card', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0)
        const { element } = createCard()

        useElementStyle({ ...baseProps, element, person: person(), cardColor: '#ffcc00', index: 0, mod: 'lucky' })

        expect(element.className).toBe('lucky-element-card')
        expect(element.style.backgroundColor).toBe('rgba(255, 204, 0, 0.8)')
    })

    it('非照片墙分支不写 --halo-* 变量，并清掉 photo-wall 标记', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.5)
        const { element } = createCard()

        // 先按照片墙跑一次，写入光环变量
        useElementStyle({ ...baseProps, element, person: person(), index: 0, mod: 'default', photoWall: true })
        expect(element.dataset.photoWall).toBe('1')
        const haloCore = element.style.getPropertyValue('--halo-core')
        expect(haloCore).not.toBe('')

        // 再切回非照片墙分支：光环变量必须原样保留（该分支不参与光环取色）
        useElementStyle({ ...baseProps, element, person: person(), index: 5, mod: 'default' })
        expect(element.dataset.photoWall).toBeUndefined()
        expect(element.style.getPropertyValue('--halo-core')).toBe(haloCore)
        // 底色已按非照片墙分支的 cardColor 随机值重算（0.5 * 0.5 + 0.25 = 0.5）
        expect(element.style.backgroundColor).toBe('rgba(0, 255, 136, 0.5)')
    })
})

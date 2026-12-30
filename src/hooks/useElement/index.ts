import type { IPersonConfig } from '@/types/storeType'
import { applyAvatarLoadingHint, assignAvatarSrc, bindAvatarReveal } from '@/utils/avatarLoader'
import { rgba } from '@/utils/color'

/**
 * 去掉空白后比较样式值。
 * 浏览器会把 rgba(0,255,136,0.8) 序列化成 "rgba(0, 255, 136, 0.8)"（逗号后带空格），
 * 直接和原始字符串比会永远不相等，导致「变化才写」的优化在真实浏览器里失效。
 */
function normalizeStyleValue(value: string) {
    return value.replace(/\s+/g, '')
}

/**
 * 每个元素「上次写入的原始样式值」缓存。
 * 只靠读回 el.style[prop] 比较是不可靠的：Chrome 会把
 *   box-shadow: 0 0 12px rgba(0,255,136,0.5)
 * 序列化成
 *   rgba(0, 0, 0, 0.5) 0px 0px 12px 0px
 * （颜色前置、补齐 0px 单位），顺序和单位都对不上，归一化也救不回来，
 * 结果就是每 200ms 仍然重写一次 boxShadow 并触发重绘。
 * 所以这里记住自己上次写进去的原始字符串：相同就直接跳过，不同才写并更新缓存。
 */
const lastWrittenStyles = new WeakMap<HTMLElement, Record<string, string>>()

function getStyleCache(el: HTMLElement): Record<string, string> {
    let cache = lastWrittenStyles.get(el)
    if (!cache) {
        cache = {}
        lastWrittenStyles.set(el, cache)
    }
    return cache
}

/**
 * 只在值变化时才写入 style，避免每 200ms 的随机刷新触发无意义的样式重算。
 * 注意：任何直接改内联样式的路径（例如 hover 监听）都必须走这个 helper，
 * 否则缓存会和真实内联样式脱节，出现「样式回不去」的问题。
 */
function setStyleIfChanged(el: HTMLElement, prop: 'width' | 'height' | 'border' | 'boxShadow' | 'backgroundColor', value: string) {
    const cache = getStyleCache(el)
    const last = cache[prop]
    if (last === value) {
        return
    }
    if (last === undefined) {
        // 首次写入：元素上可能已有外部写入的内联值，再做一次归一化比较兜底
        const current = el.style[prop]
        if (current === value || normalizeStyleValue(current) === normalizeStyleValue(value)) {
            cache[prop] = value
            return
        }
    }
    cache[prop] = value
    el.style[prop] = value
}

/**
 * 只在值变化时才写入 CSS 自定义属性，避免每 200ms 的随机刷新触发无意义的样式重算。
 * 与 setStyleIfChanged 同理：读回 getPropertyValue 在真实浏览器里拿到的是序列化后的
 * token 流（rgba(0,255,136,0.8) → rgba(0, 255, 136, 0.8)），永远和原始串不相等，
 * 所以这里同样以「上次写入的原始串」为准，首次写入再用归一化比较兜底。
 */
function setCssVarIfChanged(el: HTMLElement, name: string, value: string) {
    const cache = getStyleCache(el)
    const last = cache[name]
    if (last === value) {
        return
    }
    if (last === undefined) {
        // 首次写入：元素上可能已有外部写入的内联值，归一化后再比较兜底
        const current = el.style.getPropertyValue(name)
        if (current !== '' && normalizeStyleValue(current) === normalizeStyleValue(value)) {
            cache[name] = value
            return
        }
    }
    cache[name] = value
    el.style.setProperty(name, value)
}

/**
 * 透明度保留 3 位小数。
 * 0.8 * 0.45 这类乘法会带出浮点误差（0.9100000000000001），直接写进 rgba() 既不美观
 * 也会让「值没变就跳过」的比较失效，统一在这里收口。
 */
function roundAlpha(value: number) {
    return Math.round(value * 1000) / 1000
}

function setTextIfChanged(el: Element | null | undefined, value: string) {
    if (el && el.textContent !== value) {
        el.textContent = value
    }
}

function setFontSizeIfChanged(el: HTMLElement | undefined, value: string) {
    if (el && el.style.fontSize !== value) {
        el.style.fontSize = value
    }
}

interface IUseElementStyle {
    element: any
    person: IPersonConfig
    index: number
    patternList: number[]
    patternColor: string
    cardColor: string
    cardSize: { width: number, height: number }
    scale: number
    textSize: number
    mod: 'default' | 'lucky' | 'sphere'
    type?: 'add' | 'change'
    /** 照片墙模式：矩形照片 + 绑定设置颜色的光环 */
    photoWall?: boolean

}
export function useElementStyle(props: IUseElementStyle) {
    const { element, person, index, patternList, patternColor, cardColor, cardSize, scale, textSize, mod, type, photoWall } = props
    const children = Array.from(element.children) as HTMLElement[]

    if (photoWall) {
        const isWinner = mod === 'lucky'
        const nextClass = isWinner ? 'lucky-element-card lucky-photo-card' : 'element-card photo-wall-card'
        if (element.className !== nextClass) {
            element.className = nextClass
        }
        /*
         * 底色与光环同源取色：先按卡片类型定下本次的 baseColor + bgAlpha，
         * 再由同一组值同时推导 backgroundColor 与 --halo-* 三个变量。
         *  - 图案卡：patternColor 随机 0.8~1.0（图案卡的亮底）
         *  - 中奖态：cardColor 固定 0.8（lucky 模式下调用方传的是 luckyColor）
         *  - 其余：cardColor 随机 0.25~0.75（每次刷新都不同的随机明暗）
         * 随机值每次必然不同，setStyleIfChanged 会照常写入 —— 这正是预期的「随机明暗」效果；
         * 照片未加载完成时的占位期也依赖这层底色，不能省略。
         * 同一次计算里只取一个随机数：底色 alpha 与光环明暗都由它推导，
         * 于是图案卡亮底 → 光环更亮，普通卡暗底 → 光环相应变暗，且随 200ms 刷新一起呼吸。
         */
        const isPattern = patternList.includes(index + 1) && mod === 'default'
        let baseColor = cardColor
        let bgAlpha = 0.8
        if (isPattern) {
            baseColor = patternColor
            bgAlpha = Math.random() * 0.2 + 0.8
        }
        else if (isWinner) {
            baseColor = cardColor
            bgAlpha = 0.8
        }
        else {
            baseColor = cardColor
            bgAlpha = Math.random() * 0.5 + 0.25
        }
        setStyleIfChanged(element, 'backgroundColor', rgba(baseColor, bgAlpha))
        /*
         * 光环明暗 = 0.55 + 底色 alpha * 0.45，范围 [0.55, 1]：
         *  - 中奖卡（bgAlpha=0.8）→ 0.91 / 0.528 / 0.237，与原先固定的 0.95/0.55/0.25 基本一致；
         *  - 普通卡（bgAlpha 0.25~0.75）→ 光环在 0.66~0.89 之间随底色同步明暗。
         * core / mid / soft 维持 1 : 0.58 : 0.26 的原有视觉比例。
         */
        const strength = 0.55 + bgAlpha * 0.45
        setCssVarIfChanged(element, '--halo-core', rgba(baseColor, roundAlpha(strength)))
        setCssVarIfChanged(element, '--halo-mid', rgba(baseColor, roundAlpha(strength * 0.58)))
        setCssVarIfChanged(element, '--halo-soft', rgba(baseColor, roundAlpha(strength * 0.26)))
        const nextDataset = isWinner ? 'winner' : '1'
        if (element.dataset.photoWall !== nextDataset) {
            element.dataset.photoWall = nextDataset
        }
        // 呼吸光环错峰：按卡片序号给一个固定的负延迟，119 张卡片不再整齐划一地闪
        const delayOffset = (index % 12) * 0.25
        const haloDelay = delayOffset === 0 ? '0s' : `-${delayOffset}s`
        setCssVarIfChanged(element, '--halo-delay', haloDelay)
        setStyleIfChanged(element, 'width', `${cardSize.width * scale}px`)
        setStyleIfChanged(element, 'height', `${cardSize.height * scale}px`)
        // 整卡描边/外发光跟随 baseColor，保证图案卡卡片本体与光环是同一套颜色
        setStyleIfChanged(element, 'border', `1px solid ${rgba(baseColor, 0.25)}`)
        setStyleIfChanged(element, 'boxShadow', `0 0 12px ${rgba(baseColor, 0.5)}`)
        // 照片墙隐藏姓名/编号/部门；中奖公布在照片下方显示中奖者名字
        if (children[0] && children[0].style.display !== 'none') {
            children[0].style.display = 'none'
        }
        if (children[2] && children[2].style.display !== 'none') {
            children[2].style.display = 'none'
        }
        if (isWinner) {
            const nameEl = children[1] as HTMLElement
            if (nameEl) {
                if (nameEl.className !== 'card-name card-avatar-name') {
                    nameEl.className = 'card-name card-avatar-name'
                }
                if (nameEl.style.display !== 'block') {
                    nameEl.style.display = 'block'
                }
                setFontSizeIfChanged(nameEl, `${textSize * scale}px`)
                const lineHeight = `${textSize * scale * 1.4}px`
                if (nameEl.style.lineHeight !== lineHeight) {
                    nameEl.style.lineHeight = lineHeight
                }
                const textShadow = `0 0 12px ${rgba(cardColor, 0.95)}`
                if (nameEl.style.textShadow !== textShadow) {
                    nameEl.style.textShadow = textShadow
                }
                if (person?.name) {
                    setTextIfChanged(nameEl, person.name)
                }
            }
        }
        else if (children[1] && children[1].style.display !== 'none') {
            children[1].style.display = 'none'
        }
        /*
         * 头像：跟随 person.avatar。
         *  - randomBallData（每 200ms）传进来的是随机人员 → 照片随机变换（首页原有的随机效果）；
         *  - initThreeJs 传的是 tableData[i] → 首屏展示卡片自己的照片；
         *  - 中奖态 mod='lucky' 传的是中奖者 → 换成中奖者本人照片。
         * person 为空（returnToPhotoWall / transform onComplete 传的是 {}）时保持当前照片不动：
         * 既不清空也不重新进入占位态，避免回墙瞬间整面墙集体闪白一下。
         * 淡入监听只绑定一次；换图不再重新进入占位态（见 assignAvatarSrc）。
         */
        const photoAvatarEl = children[3] as HTMLImageElement | undefined
        if (photoAvatarEl) {
            applyAvatarLoadingHint(photoAvatarEl)
            bindAvatarReveal(photoAvatarEl)
            const avatarSrc = person?.avatar
            if (avatarSrc) {
                assignAvatarSrc(photoAvatarEl, avatarSrc)
            }
            else if (!photoAvatarEl.getAttribute('src')) {
                // 占位数据没有头像时首次写入空值，保证后续有真实数据时能正常覆盖
                photoAvatarEl.setAttribute('src', '')
            }
        }
        return element
    }
    if (element.dataset.photoWall) {
        delete element.dataset.photoWall
    }
    if (patternList.includes(index + 1) && mod === 'default') {
        setStyleIfChanged(element, 'backgroundColor', rgba(patternColor, Math.random() * 0.2 + 0.8))
    }
    else if (mod === 'sphere' || mod === 'default') {
        setStyleIfChanged(element, 'backgroundColor', rgba(cardColor, Math.random() * 0.5 + 0.25))
    }
    else if (mod === 'lucky') {
        setStyleIfChanged(element, 'backgroundColor', rgba(cardColor, 0.8))
    }
    setStyleIfChanged(element, 'border', `1px solid ${rgba(cardColor, 0.25)}`)
    setStyleIfChanged(element, 'boxShadow', `0 0 12px ${rgba(cardColor, 0.5)}`)
    setStyleIfChanged(element, 'width', `${cardSize.width * scale}px`)
    setStyleIfChanged(element, 'height', `${cardSize.height * scale}px`)
    const nextClass = mod === 'lucky' ? 'lucky-element-card' : 'element-card'
    if (element.className !== nextClass) {
        element.className = nextClass
    }
    if (type === 'add') {
        // hover 直接改内联样式，必须同样走 setStyleIfChanged，保证「上次写入值」缓存不失真
        element.addEventListener('mouseenter', (ev: MouseEvent) => {
            const target = ev.target as HTMLElement
            setStyleIfChanged(target, 'border', `1px solid ${rgba(cardColor, 0.75)}`)
            setStyleIfChanged(target, 'boxShadow', `0 0 12px ${rgba(cardColor, 0.75)}`)
        })
        element.addEventListener('mouseleave', (ev: MouseEvent) => {
            const target = ev.target as HTMLElement
            setStyleIfChanged(target, 'border', `1px solid ${rgba(cardColor, 0.25)}`)
            setStyleIfChanged(target, 'boxShadow', `0 0 12px ${rgba(cardColor, 0.5)}`)
        })
    }
    if (children[0]) {
        setFontSizeIfChanged(children[0] as HTMLElement, `${textSize * scale * 0.5}px`)
        if (person.uid) {
            setTextIfChanged(children[0], person.uid)
        }
    }

    if (children[1]) {
        const nameEl = children[1] as HTMLElement
        setFontSizeIfChanged(nameEl, `${textSize * scale}px`)
        const lineHeight = `${textSize * scale * 3}px`
        if (nameEl.style.lineHeight !== lineHeight) {
            nameEl.style.lineHeight = lineHeight
        }
        const textShadow = `0 0 12px ${rgba(cardColor, 0.95)}`
        if (nameEl.style.textShadow !== textShadow) {
            nameEl.style.textShadow = textShadow
        }
        if (person.name) {
            setTextIfChanged(nameEl, person.name)
        }
    }

    if (children[2]) {
        const detailEl = children[2] as HTMLElement
        setFontSizeIfChanged(detailEl, `${textSize * scale * 0.5}px`)
        // 设置部门和身份的默认值（只有内容变化时才写 innerHTML，避免重复解析）
        const detailHtml = (person.department || person.identity)
            ? `${person.department ? person.department : ''}<br/>${person.identity ? person.identity : ''}`
            : ''
        if (detailEl.dataset.detailHtml !== detailHtml) {
            detailEl.dataset.detailHtml = detailHtml
            detailEl.innerHTML = detailHtml
        }
    }

    // 头像：只有地址真正变化时才写 src，避免每 200ms 的随机刷新反复重新解码图片
    const avatarEl = children[3] as HTMLImageElement | undefined
    if (avatarEl) {
        applyAvatarLoadingHint(avatarEl)
        bindAvatarReveal(avatarEl)
        const avatarSrc = person?.avatar
        if (avatarSrc) {
            assignAvatarSrc(avatarEl, avatarSrc)
        }
        else if (!avatarEl.getAttribute('src')) {
            // 占位数据没有头像时，首次写入一个空值，保证后续有真实数据时能正常覆盖
            avatarEl.setAttribute('src', '')
        }
        // 已有 src 且本次没有新头像（随机刷新占位对象）时保持原图，避免闪烁
    }
    return element
}
interface CardRule {
    [key: number]: {
        maxLine: number
        scale: number
        rule: number[]
        length: number
    }
}
const cardRule: CardRule = {
    1: {
        maxLine: 5,
        scale: 2,
        rule: [1],
        length: 1,
    },
    2: {
        maxLine: 5,
        scale: 2,
        rule: [2],
        length: 1,
    },
    3: {
        maxLine: 5,
        scale: 2,
        rule: [3],
        length: 1,
    },
    4: {
        maxLine: 5,
        scale: 2,
        rule: [4],
        length: 1,
    },
    5: {
        maxLine: 5,
        scale: 2,
        rule: [5],
        length: 1,
    },
    6: {
        maxLine: 3,
        scale: 2,
        rule: [3, 3],
        length: 2,
    },
    7: {
        maxLine: 4,
        scale: 2,
        rule: [3, 4],
        length: 2,
    },
    8: {
        maxLine: 5,
        scale: 2,
        rule: [3, 5],
        length: 2,
    },
    9: {
        maxLine: 5,
        scale: 2,
        rule: [4, 5],
        length: 2,
    },
    10: {
        maxLine: 5,
        scale: 2,
        rule: [5, 5],
        length: 2,
    },
    11: {
        maxLine: 6,
        scale: 1.8,
        rule: [5, 6],
        length: 2,
    },
    12: {
        maxLine: 6,
        scale: 1.8,
        rule: [6, 6],
        length: 2,
    },
    13: {
        maxLine: 7,
        scale: 1.6,
        rule: [6, 7],
        length: 2,
    },
    14: {
        maxLine: 7,
        scale: 1.6,
        rule: [7, 7],
        length: 2,
    },
    15: {
        maxLine: 8,
        scale: 1.5,
        rule: [7, 8],
        length: 2,
    },
    16: {
        maxLine: 8,
        scale: 1.5,
        rule: [8, 8],
        length: 2,
    },
    17: {
        maxLine: 6,
        scale: 1.6,
        rule: [5, 6, 6],
        length: 3,
    },
    18: {
        maxLine: 6,
        scale: 1.6,
        rule: [6, 6, 6],
        length: 3,
    },
    19: {
        maxLine: 7,
        scale: 1.6,
        rule: [6, 6, 7],
        length: 3,
    },
    20: {
        maxLine: 5,
        scale: 1.6,
        rule: [6, 7, 7],
        length: 3,
    },
    21: {
        maxLine: 7,
        scale: 1.6,
        rule: [7, 7, 7],
        length: 3,
    },
    22: {
        maxLine: 8,
        scale: 1.5,
        rule: [7, 7, 8],
        length: 3,
    },
    23: {
        maxLine: 8,
        scale: 1.5,
        rule: [7, 8, 8],
        length: 3,
    },
    24: {
        maxLine: 8,
        scale: 1.5,
        rule: [8, 8, 8],
        length: 3,
    },
    25: {
        maxLine: 9,
        scale: 1.3,
        rule: [8, 8, 9],
        length: 3,
    },
    26: {
        maxLine: 9,
        scale: 1.3,
        rule: [8, 9, 9],
        length: 3,
    },
    27: {
        maxLine: 9,
        scale: 1.3,
        rule: [9, 9, 9],
        length: 3,
    },
    28: {
        maxLine: 10,
        scale: 1.2,
        rule: [9, 9, 10],
        length: 3,
    },
    29: {
        maxLine: 10,
        scale: 1.2,
        rule: [9, 10, 10],
        length: 3,
    },
    30: {
        maxLine: 10,
        scale: 1.2,
        rule: [10, 10, 10],
        length: 3,
    },
}
/**
 * @description 设置抽中卡片的位置
 */
function createRuleForCount(count: number) {
    // 动态生成规则：行数在 3-5 之间，尽可能均匀分配
    const len = Math.min(5, Math.max(3, Math.ceil(count / 10)))
    const base = Math.floor(count / len)
    let rem = count % len
    const rule = Array.from({ length: len }).fill(0).map(() => base + (rem > 0 ? (rem--, 1) : 0))
    const scale = Math.max(0.9, 1.2 - (len - 3) * 0.1)
    return { maxLine: Math.min(10, Math.ceil(count / len)), scale, rule, length: len }
}

export function useElementPosition(
    element: any,
    count: number,
    totalCount: number,
    cardSize: { width: number, height: number },
    windowSize: { width: number, height: number },
    cardIndex: number,
): {
    xTable: number
    yTable: number
    scale: number
} {
    let xTable = 0
    let yTable = 0
    const centerPosition = {
        x: 0,
        y: windowSize.height / 2,
    }
    const ruleObj = cardRule[totalCount] ?? createRuleForCount(totalCount)
    const { scale, rule, length } = ruleObj
    // 计算缩放后的卡片尺寸
    const scaledCardWidth = cardSize.width * scale
    const scaledCardHeight = cardSize.height * scale
    // 计算当前卡片在第几行（从0开始）
    let currentRow = 0
    let cardIndexInRow = cardIndex // 当前卡片在其所在行中的索引

    // 根据规则确定卡片在哪一行及行内索引
    let cumulativeCount = 0
    for (let i = 0; i < rule.length; i++) {
        if (cardIndex < cumulativeCount + rule[i]) {
            currentRow = i
            cardIndexInRow = cardIndex - cumulativeCount
            break
        }
        cumulativeCount += rule[i]
    }

    // 计算当前行的卡片数量
    const cardsInCurrentRow = rule[currentRow]

    // 计算每行的垂直中心位置
    const verticalSpacing = scaledCardHeight * 1.1 // 垂直间距基于缩放后的高度
    // 计算整体高度并调整居中
    const totalHeight = (length - 1) * verticalSpacing + scaledCardHeight // 包含卡片本身的高度
    const centerYOffset = -totalHeight / 2

    // 修改此处逻辑，确保当length=2时，两行围绕中心点对称分布
    centerPosition.y = windowSize.height / 2 - totalHeight / 2

    yTable = centerPosition.y + currentRow * verticalSpacing + centerYOffset // 添加卡片高度的一半作为修正
    // 计算当前行的水平居中偏移
    const horizontalSpacing = scaledCardWidth * 1.2 // 水平间距基于缩放后的宽度
    const rowWidth = (cardsInCurrentRow - 1) * horizontalSpacing
    const offsetX = -rowWidth / 2 // 行内水平居中

    xTable = centerPosition.x + offsetX + cardIndexInRow * horizontalSpacing

    return { xTable, yTable, scale }
}

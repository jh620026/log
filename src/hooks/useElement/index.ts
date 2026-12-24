import type { IPersonConfig } from '@/types/storeType'
import { applyAvatarLoadingHint, assignAvatarSrc } from '@/utils/avatarLoader'
import { rgba } from '@/utils/color'

/**
 * 只在值变化时才写入 style，避免每 200ms 的随机刷新触发无意义的样式重算。
 */
function setStyleIfChanged(el: HTMLElement, prop: 'width' | 'height' | 'border' | 'boxShadow' | 'backgroundColor', value: string) {
    if (el.style[prop] !== value) {
        el.style[prop] = value
    }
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
        // 光环颜色用 CSS 变量承载，只在颜色变化时写入
        const haloCore = rgba(cardColor, 0.95)
        const haloMid = rgba(cardColor, 0.55)
        const haloSoft = rgba(cardColor, 0.25)
        if (element.style.getPropertyValue('--halo-core') !== haloCore) {
            element.style.setProperty('--halo-core', haloCore)
        }
        if (element.style.getPropertyValue('--halo-mid') !== haloMid) {
            element.style.setProperty('--halo-mid', haloMid)
        }
        if (element.style.getPropertyValue('--halo-soft') !== haloSoft) {
            element.style.setProperty('--halo-soft', haloSoft)
        }
        const nextDataset = isWinner ? 'winner' : '1'
        if (element.dataset.photoWall !== nextDataset) {
            element.dataset.photoWall = nextDataset
        }
        setStyleIfChanged(element, 'width', `${cardSize.width * scale}px`)
        setStyleIfChanged(element, 'height', `${cardSize.height * scale}px`)
        // 保持矩形卡片与随机明暗/图案效果
        if (patternList.includes(index + 1) && mod === 'default') {
            setStyleIfChanged(element, 'backgroundColor', rgba(patternColor, Math.random() * 0.2 + 0.8))
        }
        else if (isWinner) {
            setStyleIfChanged(element, 'backgroundColor', rgba(cardColor, 0.8))
        }
        else {
            setStyleIfChanged(element, 'backgroundColor', rgba(cardColor, Math.random() * 0.5 + 0.25))
        }
        setStyleIfChanged(element, 'border', `1px solid ${rgba(cardColor, 0.25)}`)
        setStyleIfChanged(element, 'boxShadow', `0 0 12px ${rgba(cardColor, 0.5)}`)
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
        element.addEventListener('mouseenter', (ev: MouseEvent) => {
            const target = ev.target as HTMLElement
            target.style.border = `1px solid ${rgba(cardColor, 0.75)}`
            target.style.boxShadow = `0 0 12px ${rgba(cardColor, 0.75)}`
        })
        element.addEventListener('mouseleave', (ev: MouseEvent) => {
            const target = ev.target as HTMLElement
            target.style.border = `1px solid ${rgba(cardColor, 0.25)}`
            target.style.boxShadow = `0 0 12px ${rgba(cardColor, 0.5)}`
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

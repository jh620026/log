import type { IPersonConfig } from '@/types/storeType'
import { describe, expect, it } from 'vitest'
import {
    filterJoinPersonList,
    filterNotJoinPersonList,
    filterNotPersonList,
    filterNotThisPrizePersonList,
    isJoiningPerson,
} from '@/store/personConfig'
import { addOtherInfo } from '@/utils'
import { initTableData } from '@/views/Home/utils/table'

/** 构造一条测试用人员数据 */
function createPerson(overrides: Partial<IPersonConfig> = {}): IPersonConfig {
    return {
        id: 1,
        uid: 'U001',
        uuid: 'uuid-1',
        name: '测试人员',
        department: '测试部门',
        identity: '测试身份',
        avatar: '',
        isWin: false,
        x: 1,
        y: 1,
        createTime: '2024-01-01 00:00:00:000',
        updateTime: '2024-01-01 00:00:00:000',
        prizeName: [],
        prizeTime: [],
        prizeId: [],
        ...overrides,
    }
}

describe('isJoiningPerson', () => {
    it('缺省（undefined）视为参与抽奖', () => {
        expect(isJoiningPerson({ isJoin: undefined })).toBe(true)
        expect(isJoiningPerson(createPerson())).toBe(true)
    })

    it('显式 true 为参与抽奖', () => {
        expect(isJoiningPerson({ isJoin: true })).toBe(true)
    })

    it('只有显式 false 才是不参与抽奖', () => {
        expect(isJoiningPerson({ isJoin: false })).toBe(false)
    })

    it('空对象 / null / undefined 均视为参与抽奖（兼容旧数据）', () => {
        expect(isJoiningPerson({})).toBe(true)
        expect(isJoiningPerson(null)).toBe(true)
        expect(isJoiningPerson(undefined)).toBe(true)
    })
})

describe('addOtherInfo', () => {
    it('缺少 isJoin 时补全为 true（参与抽奖）', () => {
        const result = addOtherInfo([{ uid: 'U1', name: '张三' }])
        expect(result[0].isJoin).toBe(true)
    })

    it('显式传入的 isJoin: false 必须保留（不参与抽奖）', () => {
        const result = addOtherInfo([{ uid: 'U2', name: '李四', isJoin: false }])
        expect(result[0].isJoin).toBe(false)
    })

    it('显式传入的 isJoin: true 保持 true', () => {
        const result = addOtherInfo([{ uid: 'U3', name: '王五', isJoin: true }])
        expect(result[0].isJoin).toBe(true)
    })
})

describe('抽奖池过滤（不参与抽奖的人员永远不会被抽中）', () => {
    const joining = createPerson({ id: 1, name: '参与A', isJoin: true })
    const legacy = createPerson({ id: 2, name: '旧数据B' })
    const notJoining = createPerson({ id: 3, name: '不参与C', isJoin: false })
    const notJoiningWinner = createPerson({ id: 4, name: '不参与已中奖D', isJoin: false, isWin: true })
    const list = [joining, legacy, notJoining, notJoiningWinner]

    it('getJoinPersonList 语义：只保留参与抽奖人员', () => {
        const result = filterJoinPersonList(list)
        expect(result.map(item => item.id)).toEqual([1, 2])
    })

    it('getNotJoinPersonList 语义：只保留不参与抽奖人员', () => {
        const result = filterNotJoinPersonList(list)
        expect(result.map(item => item.id)).toEqual([3, 4])
    })

    it('getNotPersonList 语义：未中奖且参与抽奖', () => {
        const withWinner = [
            ...list,
            createPerson({ id: 5, name: '已中奖参与E', isJoin: true, isWin: true }),
        ]
        const result = filterNotPersonList(withWinner)
        expect(result.map(item => item.id)).toEqual([1, 2])
    })

    it('getNotThisPrizePersonList 语义：参与抽奖且未获得该奖品', () => {
        const withPrize = [
            ...list,
            createPerson({ id: 6, name: '已获本奖参与F', isJoin: true, prizeId: ['001'] }),
        ]
        const result = filterNotThisPrizePersonList(withPrize, '001')
        expect(result.map(item => item.id)).toEqual([1, 2])
    })
})

describe('照片墙展示（initTableData）', () => {
    it('不参与抽奖的人员同样出现在照片墙卡片数据中', () => {
        const allPersonList = [
            createPerson({ id: 1, name: '参与A', isJoin: true }),
            createPerson({ id: 2, name: '不参与B', isJoin: false }),
            createPerson({ id: 3, name: '旧数据C' }),
        ]
        const tableData = initTableData({ allPersonList, rowCount: 7 })

        expect(tableData.length).toBe(49)
        expect(tableData.some(item => item.name === '不参与B')).toBe(true)
        expect(tableData.some(item => item.name === '参与A')).toBe(true)
        expect(tableData.some(item => item.name === '旧数据C')).toBe(true)
    })

    it('人数充足时按人数截取，仍包含不参与抽奖人员', () => {
        const allPersonList: IPersonConfig[] = []
        for (let i = 0; i < 60; i++) {
            allPersonList.push(createPerson({ id: i + 1, name: `人员${i + 1}`, isJoin: i % 3 !== 0 }))
        }
        const tableData = initTableData({ allPersonList, rowCount: 7 })

        expect(tableData.length).toBe(49)
        expect(tableData.some(item => item.isJoin === false)).toBe(true)
    })
})

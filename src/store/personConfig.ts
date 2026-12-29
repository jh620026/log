import type { IPersonConfig, IPrizeConfig } from '@/types/storeType'
import dayjs from 'dayjs'
import { defineStore } from 'pinia'
import { v4 as uuidv4 } from 'uuid'
import { computed, ref, toRaw } from 'vue'
import { IndexDb } from '@/utils/dexie'
import { defaultPersonList } from './data'
import { usePrizeConfig } from './prizeConfig'

// 获取IPersonConfig的key组成数组
export const personListKey = Object.keys(defaultPersonList[0])

/**
 * @description 判断该人员是否参与抽奖
 * 兼容存量数据：`isJoin` 缺省（undefined / null）一律视为参与，只有显式 false 才是不参与。
 * @param person 人员（或只含 isJoin 字段的对象）
 * @returns 是否参与抽奖
 */
export function isJoiningPerson(person?: Pick<IPersonConfig, 'isJoin'> | null): boolean {
    return person?.isJoin !== false
}

/**
 * @description 过滤出参与抽奖的人员（纯函数，便于测试与复用）
 * @param list 人员列表
 * @returns 参与抽奖的人员列表
 */
export function filterJoinPersonList(list: IPersonConfig[]): IPersonConfig[] {
    return (list || []).filter((item: IPersonConfig) => isJoiningPerson(item))
}

/**
 * @description 过滤出不参与抽奖的人员（纯函数，便于测试与复用）
 * @param list 人员列表
 * @returns 不参与抽奖的人员列表
 */
export function filterNotJoinPersonList(list: IPersonConfig[]): IPersonConfig[] {
    return (list || []).filter((item: IPersonConfig) => !isJoiningPerson(item))
}

/**
 * @description 过滤出「未中奖且参与抽奖」的人员（纯函数，对应 getNotPersonList）
 * @param list 人员列表
 * @returns 未中奖且参与抽奖的人员列表
 */
export function filterNotPersonList(list: IPersonConfig[]): IPersonConfig[] {
    return (list || []).filter((item: IPersonConfig) => item.isWin === false && isJoiningPerson(item))
}

/**
 * @description 过滤出「参与抽奖且未获得指定奖品」的人员（纯函数，对应 getNotThisPrizePersonList）
 * @param list 人员列表
 * @param prizeId 当前奖品 id
 * @returns 可参与该奖品抽取的人员列表
 */
export function filterNotThisPrizePersonList(list: IPersonConfig[], prizeId: string): IPersonConfig[] {
    return (list || []).filter((item: IPersonConfig) => {
        return isJoiningPerson(item) && !(item.prizeId || []).map(String).includes(String(prizeId))
    })
}

export const usePersonConfig = defineStore('person', () => {
    const personDb = new IndexDb('person', ['allPersonList', 'alreadyPersonList'], 1, ['createTime'])
    // NOTE: state
    const personConfig = ref({
        allPersonList: [] as IPersonConfig[],
        alreadyPersonList: [] as IPersonConfig[],
    })
    personDb.getDataSortedByDateTime('allPersonList', 'createTime').then((data) => {
        personConfig.value.allPersonList = data
    })
    personDb.getAllData('alreadyPersonList').then((data) => {
        personConfig.value.alreadyPersonList = data
    })

    // NOTE: getter
    // 获取全部配置
    const getPersonConfig = computed(() => personConfig.value)
    // 获取全部人员名单
    const getAllPersonList = computed(() => personConfig.value.allPersonList)
    // 获取未获此奖的人员名单（仅参与抽奖的人员）
    const getNotThisPrizePersonList = computed(() => {
        const currentPrize = usePrizeConfig().prizeConfig.currentPrize
        return filterNotThisPrizePersonList(personConfig.value.allPersonList, String(currentPrize.id))
    })

    // 获取已中奖人员名单
    const getAlreadyPersonList = computed(() => {
        return personConfig.value.allPersonList.filter((item: IPersonConfig) => {
            return item.isWin === true
        })
    })
    // 获取中奖人员详情
    const getAlreadyPersonDetail = computed(() => personConfig.value.alreadyPersonList)
    // 获取未中奖人员名单（未中奖且参与抽奖）
    const getNotPersonList = computed(() => filterNotPersonList(personConfig.value.allPersonList))
    // 获取参与抽奖的人员名单
    const getJoinPersonList = computed(() => filterJoinPersonList(personConfig.value.allPersonList))
    // 获取不参与抽奖的人员名单
    const getNotJoinPersonList = computed(() => filterNotJoinPersonList(personConfig.value.allPersonList))
    // NOTE: action
    // 添加全部未中奖人员
    function addNotPersonList(personList: IPersonConfig[]) {
        if (personList.length <= 0) {
            return
        }
        personList.forEach((item: IPersonConfig) => {
            personConfig.value.allPersonList.push(item)
        })
        personDb.setAllData('allPersonList', personList)
    }
    // 添加数据
    function addOnePerson(person: IPersonConfig[]) {
        if (person.length <= 0) {
            return
        }
        if (person.length > 1) {
            console.warn('只支持添加单个用户')
            return
        }
        person.forEach((item: IPersonConfig) => {
            personConfig.value.allPersonList.push(item)
            personDb.setData('allPersonList', item)
        })
    }
    // 添加已中奖人员
    function addAlreadyPersonList(personList: IPersonConfig[], prize: IPrizeConfig | null) {
        if (personList.length <= 0) {
            return
        }
        personList.forEach((person: IPersonConfig) => {
            personConfig.value.allPersonList.map((item: IPersonConfig) => {
                if (item.id === person.id && prize != null) {
                    item.isWin = true
                    // person.isWin = true
                    item.prizeName.push(prize.name)
                    // person.prizeName += prize.name
                    item.prizeTime.push(dayjs(new Date()).format('YYYY-MM-DD HH:mm:ss'))
                    // person.prizeTime = new Date().toString()
                    item.prizeId.push(prize.id as string)
                }
                return item
            })
            personConfig.value.alreadyPersonList.push(person)
            personDb.updateData('allPersonList', toRaw(person))
            personDb.setData('alreadyPersonList', toRaw(person))
        })
    }
    // 从已中奖移动到未中奖
    function moveAlreadyToNot(person: IPersonConfig) {
        if (person.id === undefined || person.id == null) {
            return
        }
        const alreadyPersonListLength = personConfig.value.alreadyPersonList.length
        for (let i = 0; i < personConfig.value.allPersonList.length; i++) {
            if (person.id === personConfig.value.allPersonList[i].id) {
                personConfig.value.allPersonList[i].isWin = false
                personConfig.value.allPersonList[i].prizeName = []
                personConfig.value.allPersonList[i].prizeTime = []
                personConfig.value.allPersonList[i].prizeId = []
                personDb.updateData('allPersonList', toRaw(personConfig.value.allPersonList[i]))
                break
            }
        }
        const alreadyPersonListRaw = toRaw(personConfig.value.alreadyPersonList)
        for (let i = 0; i < alreadyPersonListLength; i++) {
            personConfig.value.alreadyPersonList = alreadyPersonListRaw.filter((item: IPersonConfig) =>
                item.id !== person.id,
            )
        }
        personDb.deleteData('alreadyPersonList', person)
    }
    // 删除指定人员
    function deletePerson(person: IPersonConfig) {
        if (person.id !== undefined || person.id != null) {
            const allPersonListRaw = toRaw(personConfig.value.allPersonList)
            const alreadyPersonListRaw = toRaw(personConfig.value.alreadyPersonList)
            personConfig.value.allPersonList = allPersonListRaw.filter((item: IPersonConfig) => item.id !== person.id)
            personConfig.value.alreadyPersonList = alreadyPersonListRaw.filter((item: IPersonConfig) => item.id !== person.id)
            personDb.deleteData('allPersonList', person)
            personDb.deleteData('alreadyPersonList', person)
        }
    }
    // 删除所有人员
    function deleteAllPerson() {
        personConfig.value.allPersonList = []
        personConfig.value.alreadyPersonList = []
        personDb.deleteAll('allPersonList')
        personDb.deleteAll('alreadyPersonList')
    }

    // 删除所有人员
    function resetPerson() {
        personConfig.value.allPersonList = []
        personConfig.value.alreadyPersonList = []
        personDb.deleteAll('allPersonList')
        personDb.deleteAll('alreadyPersonList')
    }
    // 重置已中奖人员
    async function resetAlreadyPerson() {
        // 把已中奖人员合并到未中奖人员，要验证是否已存在
        personConfig.value.allPersonList.forEach((item: IPersonConfig) => {
            item.isWin = false
            item.prizeName = []
            item.prizeTime = []
            item.prizeId = []
        })
        personConfig.value.alreadyPersonList = []
        const allPersonListRaw = toRaw(personConfig.value.allPersonList)
        await personDb.deleteAll('allPersonList')
        await personDb.setAllData('allPersonList', allPersonListRaw)
        await personDb.deleteAll('alreadyPersonList')
    }
    function setDefaultPersonList() {
        personConfig.value.allPersonList = defaultPersonList.map((item: any) => {
            item.uuid = uuidv4()
            return item
        })
        personConfig.value.alreadyPersonList = []
        personDb.setAllData('allPersonList', defaultPersonList)
        personDb.deleteAll('alreadyPersonList')
    }
    // 重置所有配置
    function reset() {
        personConfig.value = {
            allPersonList: [] as IPersonConfig[],
            alreadyPersonList: [] as IPersonConfig[],
        }
        personDb.deleteAll('allPersonList')
        personDb.deleteAll('alreadyPersonList')
    }

    // 批量替换全部人员（用于数据包导入 / 批量本地化头像后整体写回）
    async function replaceAllPersonList(allList: IPersonConfig[], alreadyList: IPersonConfig[]) {
        personConfig.value.allPersonList = allList
        personConfig.value.alreadyPersonList = alreadyList
        await personDb.deleteAll('allPersonList')
        await personDb.deleteAll('alreadyPersonList')
        if (allList.length) {
            await personDb.setAllData('allPersonList', toRaw(allList) as any)
        }
        if (alreadyList.length) {
            await personDb.setAllData('alreadyPersonList', toRaw(alreadyList) as any)
        }
    }

    // 设置人员是否参与抽奖（true 参与 / false 不参与），并持久化到 IndexedDB
    function setPersonJoin(person: IPersonConfig, isJoin: boolean) {
        if (!person || person.id === undefined || person.id === null) {
            return
        }
        const item = personConfig.value.allPersonList.find(p => String(p.id) === String(person.id))
        if (!item) {
            return
        }
        item.isJoin = isJoin !== false
        item.updateTime = dayjs(new Date()).format('YYYY-MM-DD HH:mm:ss:ms')
        personDb.updateData('allPersonList', toRaw(item))
    }

    // 更新单个人员头像（本地化后写回）
    function updatePersonAvatar(id: any, avatar: string) {
        const item = personConfig.value.allPersonList.find(p => p.id === id)
        if (item) {
            item.avatar = avatar
            personDb.updateData('allPersonList', toRaw(item))
        }
        const winner = personConfig.value.alreadyPersonList.find(p => p.id === id)
        if (winner) {
            winner.avatar = avatar
            personDb.updateData('alreadyPersonList', toRaw(winner))
        }
    }
    return {
        personConfig,
        getPersonConfig,
        getAllPersonList,
        getNotThisPrizePersonList,
        getAlreadyPersonList,
        getAlreadyPersonDetail,
        getNotPersonList,
        getJoinPersonList,
        getNotJoinPersonList,
        addNotPersonList,
        addOnePerson,
        addAlreadyPersonList,
        moveAlreadyToNot,
        deletePerson,
        deleteAllPerson,
        resetPerson,
        resetAlreadyPerson,
        setDefaultPersonList,
        reset,
        replaceAllPersonList,
        updatePersonAvatar,
        setPersonJoin,
    }
})

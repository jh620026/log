import type { IPrizeConfig } from '@/types/storeType'
import localforage from 'localforage'
import { cloneDeep } from 'lodash-es'
import { storeToRefs } from 'pinia'
import { onMounted, ref, watch } from 'vue'
import { useToast } from 'vue-toast-notification'
import i18n from '@/locales/i18n'
import useStore from '@/store'

export function usePrizeConfig() {
    const toast = useToast()
    const imageDbStore = localforage.createInstance({
        name: 'imgStore',
    })
    const prizeConfig = useStore().prizeConfig
    const globalConfig = useStore().globalConfig
    const designatedWinner = useStore().designatedWinner
    const { getPrizeConfig: localPrizeList, getCurrentPrize: currentPrize } = storeToRefs(prizeConfig)
    // 记录奖项人数修改前的值，用于「官方需求一旦设置必须成功」的校验回滚
    const countSnapshot = new Map<string, number>()

    function rememberPrizeCount(item: IPrizeConfig) {
        countSnapshot.set(String(item.id), Number(item.count))
    }

    const { getImageList: localImageList } = storeToRefs(globalConfig)
    const imgList = ref<any[]>([])

    const prizeList = ref(cloneDeep(localPrizeList.value))
    const selectedPrize = ref<IPrizeConfig | null>()

    function selectPrize(item: IPrizeConfig) {
        selectedPrize.value = item
        selectedPrize.value.isUsedCount = 0
        selectedPrize.value.isUsed = false

        if (selectedPrize.value.separateCount.countList.length > 1) {
            return
        }
        selectedPrize.value.separateCount = {
            enable: true,
            countList: [
                {
                    id: '0',
                    count: item.count,
                    isUsedCount: 0,
                },
            ],
        }
    }

    function changePrizeStatus(item: IPrizeConfig, event?: Event) {
        // 仍有待兑现记录时不允许把奖品标记为已抽完（否则该记录无法再兑现）
        if (!item.isUsed) {
            const pending = designatedWinner.pendingCountForPrize(item.id)
            if (pending > 0) {
                if (event?.target)
                    (event.target as HTMLInputElement).checked = false
                toast.open({
                    message: i18n.global.t('designated.errPrizePendingCount', { n: pending }),
                    type: 'warning',
                    position: 'top-right',
                    duration: 6000,
                })
                return
            }
        }
        item.isUsed ? item.isUsedCount = 0 : item.isUsedCount = item.count
        item.separateCount.countList = []
        item.isUsed = !item.isUsed
    }

    function changePrizePerson(item: IPrizeConfig) {
        const key = String(item.id)
        const pending = designatedWinner.pendingCountForPrize(item.id)
        // 待兑现记录数量不能超过奖品总名额，否则会有记录永远无法兑现
        if (!item.isUsed && pending > 0 && Number(item.count) < pending) {
            const prev = countSnapshot.get(key)
            item.count = prev !== undefined && prev >= pending ? prev : pending
            toast.open({
                message: i18n.global.t('designated.errPrizePendingCount', { n: pending }),
                type: 'warning',
                position: 'top-right',
                duration: 6000,
            })
            return
        }
        let indexPrize = -1
        for (let i = 0; i < prizeList.value.length; i++) {
            if (prizeList.value[i].id === item.id) {
                indexPrize = i
                break
            }
        }
        if (indexPrize > -1) {
            prizeList.value[indexPrize].separateCount.countList = []
            prizeList.value[indexPrize].isUsed ? prizeList.value[indexPrize].isUsedCount = prizeList.value[indexPrize].count : prizeList.value[indexPrize].isUsedCount = 0
        }
    }
    function submitData(value: any) {
        selectedPrize.value!.separateCount.countList = value
        selectedPrize.value = null
    }

    async function getImageDbStore() {
        const keys = await imageDbStore.keys()
        if (keys.length > 0) {
            imageDbStore.iterate((value, key) => {
                imgList.value.push({
                    key,
                    value,
                })
            })
        }
    }

    function delItem(item: IPrizeConfig) {
        const pending = designatedWinner.pendingCountForPrize(item.id)
        if (pending > 0) {
            toast.open({
                message: i18n.global.t('designated.errPrizePendingDelete', { n: pending }),
                type: 'warning',
                position: 'top-right',
                duration: 6000,
            })
            return
        }
        prizeConfig.deletePrizeConfig(item.id)
        toast.success(i18n.global.t('error.deleteSuccess'))
    }
    function addPrize() {
        const defaultPrizeCOnfig: IPrizeConfig = {
            id: new Date().getTime().toString(),
            name: i18n.global.t('data.prizeName'),
            sort: 0,
            isAll: false,
            count: 1,
            isUsedCount: 0,
            picture: {
                id: '',
                name: '',
                url: '',
            },
            separateCount: {
                enable: false,
                countList: [],
            },
            desc: '',
            isUsed: false,
            isShow: true,
            frequency: 1,
        }
        prizeList.value.push(defaultPrizeCOnfig)
        toast.success(i18n.global.t('error.success'))
    }
    function resetDefault() {
        if (designatedWinner.pendingList.length > 0) {
            toast.open({
                message: i18n.global.t('designated.errAnyPending'),
                type: 'warning',
                position: 'top-right',
                duration: 6000,
            })
            return
        }
        prizeConfig.resetDefault()
        prizeList.value = cloneDeep(localPrizeList.value)
        toast.success(i18n.global.t('error.success'))
    }
    async function delAll() {
        if (designatedWinner.pendingList.length > 0) {
            toast.open({
                message: i18n.global.t('designated.errAnyPending'),
                type: 'warning',
                position: 'top-right',
                duration: 6000,
            })
            return
        }
        prizeList.value = []
        toast.success(i18n.global.t('error.success'))
    }
    onMounted(() => {
        getImageDbStore()
    })
    watch(() => prizeList.value, (val: IPrizeConfig[]) => {
        prizeConfig.setPrizeConfig(val)
    }, { deep: true })

    return {
        addPrize,
        resetDefault,
        delAll,
        delItem,
        prizeList,
        currentPrize,
        selectedPrize,
        submitData,
        changePrizePerson,
        changePrizeStatus,
        rememberPrizeCount,
        selectPrize,
        localImageList,
    }
}

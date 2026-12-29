import type { IPersonConfig } from '@/types/storeType'
import { storeToRefs } from 'pinia'
import { v4 as uuidv4 } from 'uuid'
import { ref, toRaw } from 'vue'
import { useI18n } from 'vue-i18n'
import { useToast } from 'vue-toast-notification'
import useStore from '@/store'
import { addOtherInfo } from '@/utils'
import { tableColumns } from './columns'

type IBasePersonConfig = Pick<IPersonConfig, 'uid' | 'name' | 'department' | 'identity' | 'avatar'> & { isJoin?: boolean }

/** 新增人员的表单初始值：不参与抽奖 */
function createDefaultPersonForm(): IBasePersonConfig {
    return {
        uid: '',
        name: '',
        department: '',
        avatar: '',
        identity: '',
        isJoin: false,
    }
}

export function useViewModel() {
    const { t } = useI18n()
    const toast = useToast()
    const store = useStore()
    const personConfig = store.personConfig
    const designatedWinner = store.designatedWinner
    const { getNotJoinPersonList: notJoinPersonList } = storeToRefs(personConfig)
    const tableColumnList = tableColumns({ handleMoveToJoin: moveToJoin, handleDeletePerson: delPersonItem })
    const addPersonModalVisible = ref(false)
    const singlePersonData = ref<IBasePersonConfig>(createDefaultPersonForm())

    /** 移回抽奖名单（重新参与抽奖） */
    function moveToJoin(row: IPersonConfig) {
        personConfig.setPersonJoin(row, true)
    }

    /** 删除人员：存在待兑现的指定中奖时不允许删除 */
    function delPersonItem(row: IPersonConfig) {
        const hasPending = designatedWinner.pendingList.some(item => String(item.personId) === String(row.id))
        if (hasPending) {
            toast.open({
                message: t('designated.errPersonPendingDelete'),
                type: 'warning',
                position: 'top-right',
                duration: 6000,
            })
            return
        }
        personConfig.deletePerson(row)
    }

    /** 新增不参与抽奖人员：提交时强制标记为不参与抽奖 */
    function addOnePerson(addOnePersonDrawerRef: any, event: any) {
        event.preventDefault()
        const personData = addOtherInfo([toRaw(singlePersonData.value)])
        personData[0].id = uuidv4()
        personData[0].isJoin = false
        personConfig.addOnePerson(personData)
        addOnePersonDrawerRef.closeDrawer()
        singlePersonData.value = createDefaultPersonForm()
    }

    return {
        notJoinPersonList,
        tableColumnList,
        addPersonModalVisible,
        singlePersonData,
        moveToJoin,
        addOnePerson,
    }
}

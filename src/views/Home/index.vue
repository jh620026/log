<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useToast } from 'vue-toast-notification'
import CustomDialog from '@/components/Dialog/index.vue'
import useStore from '@/store'
import HeaderTitle from './components/HeaderTitle/index.vue'
import OptionButton from './components/OptionsButton/index.vue'
import PrizeList from './components/PrizeList/index.vue'
import StarsBackground from './components/StarsBackground/index.vue'
import { useViewModel } from './useViewModel'
import 'vue-toast-notification/dist/theme-sugar.css'

const viewModel = useViewModel()
const { setDefaultPersonList, tableData, currentStatus, enterLottery, stopLottery, containerRef, startLottery, continueLottery, quitLottery, isInitialDone, titleFont, titleFontSyncGlobal } = viewModel
const store = useStore()
const globalConfig = store.globalConfig
const { t } = useI18n()
const toast = useToast()
const clearWinnersDialogRef = ref()

const { getAlreadyPersonList: alreadyPersonList } = storeToRefs(store.personConfig)
const winnerCount = computed(() => alreadyPersonList.value.length)

async function clearAllWinners() {
    await store.personConfig.resetAlreadyPerson()
    store.prizeConfig.resetAllProgress()
    toast.open({
        message: t('dialog.clearWinnersDone'),
        type: 'success',
        position: 'top-right',
    })
    // 重新加载页面以重置抽奖场景与动画状态
    setTimeout(() => window.location.reload(), 400)
}

const { getTopTitle: topTitle, getTextColor: textColor, getTextSize: textSize, getBackground: homeBackground } = storeToRefs(globalConfig)
</script>

<template>
  <HeaderTitle
    :table-data="tableData"
    :text-size="textSize"
    :text-color="textColor"
    :top-title="topTitle"
    :set-default-person-list="setDefaultPersonList"
    :is-initial-done="isInitialDone"
    :title-font="titleFont"
    :title-font-sync-global="titleFontSyncGlobal"
  />
  <button
    v-if="isInitialDone && winnerCount > 0"
    class="absolute z-20 btn btn-error btn-sm top-4 right-4"
    @click="clearWinnersDialogRef.showDialog()"
  >
    {{ t('button.clearAllWinners') }}
  </button>
  <CustomDialog
    ref="clearWinnersDialogRef"
    :title="t('dialog.titleTip')"
    :desc="t('dialog.dialogClearWinners')"
    :submit-func="clearAllWinners"
  />
  <div id="container" ref="containerRef" class="3dContainer">
    <OptionButton
      :current-status="currentStatus"
      :table-data="tableData"
      :enter-lottery="enterLottery"
      :start-lottery="startLottery"
      :stop-lottery="stopLottery"
      :continue-lottery="continueLottery"
      :quit-lottery="quitLottery"
    />
  </div>
  <StarsBackground :home-background="homeBackground" />
  <PrizeList class="absolute left-0 top-32" />
</template>

<style scoped lang="scss">
</style>

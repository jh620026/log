<script setup lang='ts'>
import OfficialPrizeList from './parts/OfficialPrizeList/index.vue'
import OperationButton from './parts/OperationButton.vue'
import { usePrizeList } from './usePrizeList'

const {
    prizeShow,
    currentPrize,
    localPrizeList,
    isMobile,
} = usePrizeList()
</script>

<template>
  <div v-if="localPrizeList.length" class="flex h-2/3 items-center overflow-hidden">
    <div class="h-full">
      <OfficialPrizeList
        v-model:prize-show="prizeShow"
        :local-prize-list="localPrizeList"
        :current-prize="currentPrize"
        :is-mobile="isMobile"
      />
    </div>
    <OperationButton v-model:prize-show="prizeShow" />
  </div>
</template>

<style lang='scss' scoped>
@use "./index.scss";
</style>

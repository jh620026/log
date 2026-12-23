<script setup lang='ts'>
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useToast } from 'vue-toast-notification'
import DaiysuiTable from '@/components/DaiysuiTable/index.vue'
import CustomDialog from '@/components/Dialog/index.vue'
import PageHeader from '@/components/PageHeader/index.vue'
import useStore from '@/store'
import { useViewModel } from './useViewModel'

const { t } = useI18n()
const toast = useToast()
const store = useStore()
const clearWinnersDialogRef = ref()

const { alreadyPersonList, alreadyPersonDetail, isDetail, tableColumnsList, tableColumnsDetail } = useViewModel()

async function clearAllWinners() {
    await store.personConfig.resetAlreadyPerson()
    store.prizeConfig.resetAllProgress()
    toast.open({
        message: t('dialog.clearWinnersDone'),
        type: 'success',
        position: 'top-right',
    })
}
</script>

<template>
  <div class="overflow-y-auto">
    <CustomDialog
      ref="clearWinnersDialogRef"
      :title="t('dialog.titleTip')"
      :desc="t('dialog.dialogClearWinners')"
      :submit-func="clearAllWinners"
    />
    <PageHeader :title="t('viewTitle.winnerManagement')">
      <template #buttons>
        <div class="flex items-center justify-start gap-10">
          <div>
            <span>{{ t('table.luckyPeopleNumber') }}：</span>
            <span>{{ alreadyPersonList.length }}</span>
          </div>

          <div class="flex flex-col">
            <div class="form-control">
              <label class="label flex items-center gap-2">
                <p class="label-text">{{ t('table.detail') }}:</p>
                <div class="flex items-center">
                  <!-- <Switch v-model="isDetail" class="cursor-pointer" /> -->
                  <input v-model="isDetail" type="checkbox" :checked="isDetail" class="toggle toggle-primary">
                </div>
              </label>
            </div>
          </div>

          <button
            v-if="alreadyPersonList.length > 0"
            class="btn btn-error btn-sm"
            @click="clearWinnersDialogRef.showDialog()"
          >
            {{ t('button.clearAllWinners') }}
          </button>
        </div>
      </template>
    </PageHeader>

    <DaiysuiTable v-if="!isDetail" :table-columns="tableColumnsList" :data="alreadyPersonList" />

    <DaiysuiTable v-if="isDetail" :table-columns="tableColumnsDetail" :data="alreadyPersonDetail" />
  </div>
</template>

<style lang='scss' scoped></style>

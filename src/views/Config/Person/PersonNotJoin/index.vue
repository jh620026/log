<script setup lang='ts'>
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import DaiysuiTable from '@/components/DaiysuiTable/index.vue'
import CustomDrawer from '@/components/Drawer/index.vue'
import PageHeader from '@/components/PageHeader/index.vue'
import SinglePersonContent from '../PersonAll/components/SinglePerson.vue'
import { useViewModel } from './useViewModel'

const addOnePersonDrawerRef = ref()
const { t } = useI18n()
const {
    notJoinPersonList,
    tableColumnList,
    singlePersonData,
    addOnePerson,
} = useViewModel()
</script>

<template>
  <CustomDrawer ref="addOnePersonDrawerRef">
    <template #content>
      <SinglePersonContent
        v-model:single-person-data="singlePersonData"
        :add-one-person-drawer-ref="addOnePersonDrawerRef"
        :add-one-person="addOnePerson"
        disable-join-switch
      />
    </template>
  </CustomDrawer>

  <div class="min-w-1000px">
    <PageHeader :title="t('viewTitle.notJoinPersonManagement')">
      <template #buttons>
        <div class="flex items-center gap-3">
          <button class="btn btn-neutral btn-sm" @click="addOnePersonDrawerRef.showDrawer()">
            {{ t('button.addNotJoinPerson') }}
          </button>
          <div>
            <span>{{ t('table.notJoinPeopleNumber') }}：</span>
            <span>{{ notJoinPersonList.length }}</span>
          </div>
        </div>
      </template>
    </PageHeader>

    <DaiysuiTable :table-columns="tableColumnList" :data="notJoinPersonList" />
  </div>
</template>

<style lang='scss' scoped></style>

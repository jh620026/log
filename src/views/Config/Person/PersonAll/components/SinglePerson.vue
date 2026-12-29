<script setup lang='ts'>
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useToast } from 'vue-toast-notification'
import { fileToAvatarDataUrl, isLocalAvatar } from '@/utils/avatar'

defineProps<{
    addOnePersonDrawerRef: any
    addOnePerson: (addOnePersonDrawerRef: any, event: any) => void
    /** 是否禁用「参与抽奖」开关（在「不参与抽奖」页添加人员时锁定为不参与） */
    disableJoinSwitch?: boolean
}>()

const { t } = useI18n()
const toast = useToast()
const singlePersonData = defineModel<any>('singlePersonData', { required: true })
const fileInputRef = ref<HTMLInputElement | null>(null)
const compressing = ref(false)

async function onAvatarFileChange(e: Event) {
    const input = e.target as HTMLInputElement
    const file = input.files?.[0]
    if (!file) {
        return
    }
    if (!file.type.startsWith('image/')) {
        toast.open({ message: t('error.notImage') || '请选择图片文件', type: 'error', position: 'top-right' })
        return
    }
    compressing.value = true
    try {
        singlePersonData.value.avatar = await fileToAvatarDataUrl(file)
        toast.open({ message: t('error.uploadSuccess') || '头像已加载（已保存到本地）', type: 'success', position: 'top-right' })
    }
    catch (err: any) {
        toast.open({ message: err?.message || '头像处理失败', type: 'error', position: 'top-right' })
    }
    finally {
        compressing.value = false
        input.value = ''
    }
}

function clearAvatar() {
    singlePersonData.value.avatar = ''
}
</script>

<template>
  <form class="fieldset rounded-box w-xs p-4" @submit="(e) => addOnePerson(addOnePersonDrawerRef, e)">
    <label class="fieldset">
      <span class="label">{{ t('table.number') }}</span>
      <input v-model="singlePersonData.uid" type="text" class="input validator" :placeholder="t('table.number')">
    </label>
    <fieldset class="fieldset">
      <label class="label" required>{{ t('table.name') }}<span class="text-red-500">*</span></label>
      <input v-model="singlePersonData.name" type="text" class="input validator" :placeholder="t('table.name')" required minlength="1">
      <p class="validator-hint hidden">
        {{ t('error.personNameEmpty') }}
      </p>
    </fieldset>
    <label class="fieldset">
      <span class="label">{{ t('table.department') }}</span>
      <input v-model="singlePersonData.department" type="text" class="input validator" :placeholder="t('table.department')">
    </label>
    <label class="fieldset">
      <span class="label">{{ t('table.avatar') }}（本地 / 链接）</span>
      <div class="flex items-center gap-2">
        <div class="avatar placeholder shrink-0">
          <div class="bg-neutral text-neutral-content rounded-full w-12 h-12 overflow-hidden">
            <img v-if="singlePersonData.avatar" :src="singlePersonData.avatar" class="w-full h-full object-cover" alt="avatar">
            <span v-else class="text-xs">?</span>
          </div>
        </div>
        <div class="flex flex-col gap-1 flex-1">
          <button type="button" class="btn btn-xs btn-primary" :disabled="compressing" @click="fileInputRef?.click()">
            {{ compressing ? (t('button.loading') || '处理中...') : (t('button.upload') || '上传头像') }}
          </button>
          <button v-if="singlePersonData.avatar" type="button" class="btn btn-xs btn-ghost" @click="clearAvatar">
            {{ t('button.delete') || '清除' }}
          </button>
        </div>
      </div>
      <input ref="fileInputRef" type="file" accept="image/*" class="hidden" @change="onAvatarFileChange">
      <input v-model="singlePersonData.avatar" type="text" class="input validator mt-1" :placeholder="t('table.avatar')">
      <span v-if="isLocalAvatar(singlePersonData.avatar)" class="text-xs text-success">
        ✓ 已本地化（随数据一起保存）
      </span>
    </label>
    <label class="fieldset">
      <span class="label">{{ t('table.identity') }}</span>
      <input v-model="singlePersonData.identity" type="text" class="input validator" :placeholder="t('table.identity')">
    </label>
    <label class="fieldset">
      <span class="label">{{ t('data.isJoin') }}</span>
      <div class="flex items-center gap-2">
        <input
          v-model="singlePersonData.isJoin" type="checkbox" class="toggle toggle-primary"
          :disabled="disableJoinSwitch"
        >
        <span class="text-sm">{{ singlePersonData.isJoin !== false ? t('data.yes') : t('data.no') }}</span>
      </div>
    </label>
    <button class="btn btn-neutral mt-4" type="submit">
      {{ t('button.confirm') }}
    </button>
    <button class="btn btn-ghost mt-1" type="reset" @click="addOnePersonDrawerRef.closeDrawer()">
      {{ t('button.cancel') }}
    </button>
  </form>
</template>

<style scoped>

</style>

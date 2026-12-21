<script setup lang="ts">
import { ArrowLeft, KeyRound, LockKeyhole, RotateCcw, ShieldCheck } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useToast } from 'vue-toast-notification'
import {
    adminPasswordAlgorithm,
    adminPasswordUpdatedAt,
    adminUnlocked,
    hasAdminPassword,
    resetAdminCredential,
    setAdminPassword,
    verifyAdminPassword,
} from '@/utils/designatedAuth'

const { t } = useI18n()
const router = useRouter()
const toast = useToast()

const hasPassword = ref(hasAdminPassword())
const passwordUpdatedAt = ref(adminPasswordUpdatedAt())
const passwordAlgo = ref(adminPasswordAlgorithm())
const passwordInput = ref('')
const passwordConfirm = ref('')
const busy = ref(false)
const resetMode = ref(false)
const errorMsg = ref('')

const buttonLabel = computed(() => {
    if (busy.value) {
        return t('backendAuth.verifying')
    }
    return hasPassword.value ? t('backendAuth.enter') : t('backendAuth.setAndEnter')
})

function refreshMeta() {
    hasPassword.value = hasAdminPassword()
    passwordUpdatedAt.value = adminPasswordUpdatedAt()
    passwordAlgo.value = adminPasswordAlgorithm()
}

function notify(message: string, type: 'success' | 'error' | 'info' | 'warning' = 'success') {
    toast.open({ message, type, position: 'top-right' })
}

async function submit() {
    if (busy.value) {
        return
    }
    errorMsg.value = ''
    const pw = passwordInput.value
    if (!hasPassword.value) {
        if (pw.length < 4) {
            errorMsg.value = t('backendAuth.passwordTooShort')
            return
        }
        if (pw !== passwordConfirm.value) {
            errorMsg.value = t('backendAuth.passwordMismatch')
            return
        }
        busy.value = true
        try {
            await setAdminPassword(pw)
        }
        catch (error: any) {
            errorMsg.value = error?.message || String(error)
            busy.value = false
            return
        }
        busy.value = false
        refreshMeta()
        passwordInput.value = ''
        passwordConfirm.value = ''
        adminUnlocked.value = true
        notify(t('backendAuth.passwordSet'))
        return
    }
    if (!pw) {
        errorMsg.value = t('backendAuth.needPassword')
        return
    }
    busy.value = true
    let ok = false
    try {
        ok = await verifyAdminPassword(pw)
    }
    finally {
        busy.value = false
    }
    refreshMeta()
    if (ok) {
        adminUnlocked.value = true
        passwordInput.value = ''
        notify(t('backendAuth.unlocked'))
    }
    else {
        errorMsg.value = t('backendAuth.passwordWrong')
    }
}

function askReset() {
    resetMode.value = true
    errorMsg.value = ''
    passwordInput.value = ''
    passwordConfirm.value = ''
}

function cancelReset() {
    resetMode.value = false
}

function confirmReset() {
    resetAdminCredential()
    refreshMeta()
    resetMode.value = false
    notify(t('backendAuth.resetDone'))
}

function backHome() {
    router.push('/log-lottery/home')
}
</script>

<template>
  <div class="flex items-center justify-center min-h-[calc(100vh-120px)] px-4">
    <div class="w-full max-w-md">
      <div class="flex flex-col items-center mb-5 text-center">
        <div class="flex items-center justify-center w-14 h-14 mb-3 rounded-2xl bg-primary/15 text-primary">
          <LockKeyhole class="w-7 h-7" />
        </div>
        <h1 class="text-xl font-semibold">
          {{ t('backendAuth.pageTitle') }}
        </h1>
        <p class="mt-2 text-sm opacity-70">
          {{ t('backendAuth.subtitle') }}
        </p>
      </div>

      <div class="alert alert-info text-xs mb-4">
        <ShieldCheck class="w-5 h-5 shrink-0" />
        <span>{{ t('backendAuth.intro') }}</span>
      </div>

      <fieldset class="p-5 border border-base-300 rounded-box bg-base-100/60">
        <legend class="fieldset-legend flex items-center gap-2">
          <KeyRound class="w-4 h-4" />
          {{ hasPassword ? t('backendAuth.enterTitle') : t('backendAuth.setTitle') }}
        </legend>

        <template v-if="!resetMode">
          <p class="mb-4 text-sm opacity-80">
            {{ hasPassword ? t('backendAuth.enterPasswordHint') : t('backendAuth.setPasswordHint') }}
          </p>

          <input
            v-model="passwordInput"
            type="password"
            autocomplete="off"
            class="w-full mb-3 input input-bordered input-sm"
            :placeholder="t('backendAuth.passwordPlaceholder')"
            :disabled="busy"
            @keyup.enter="submit"
          >
          <input
            v-if="!hasPassword"
            v-model="passwordConfirm"
            type="password"
            autocomplete="off"
            class="w-full mb-3 input input-bordered input-sm"
            :placeholder="t('backendAuth.confirmPasswordPlaceholder')"
            :disabled="busy"
            @keyup.enter="submit"
          >

          <p v-if="errorMsg" class="mb-3 text-sm text-error">
            {{ errorMsg }}
          </p>

          <div class="flex flex-wrap items-center gap-3">
            <button class="btn btn-primary btn-sm" :disabled="busy" @click="submit">
              {{ buttonLabel }}
            </button>
            <button v-if="hasPassword" class="btn btn-ghost btn-sm" :disabled="busy" @click="askReset">
              <RotateCcw class="w-3.5 h-3.5" />
              {{ t('backendAuth.forgotPassword') }}
            </button>
          </div>

          <p v-if="hasPassword && passwordUpdatedAt" class="mt-3 text-xs break-all opacity-50">
            {{ passwordUpdatedAt }}
            <span v-if="passwordAlgo"> · {{ passwordAlgo }}</span>
          </p>
        </template>

        <template v-else>
          <p class="mb-4 text-sm text-warning">
            {{ t('backendAuth.resetConfirmHint') }}
          </p>
          <div class="flex flex-wrap gap-3">
            <button class="btn btn-error btn-sm" @click="confirmReset">
              {{ t('backendAuth.resetBtn') }}
            </button>
            <button class="btn btn-ghost btn-sm" @click="cancelReset">
              {{ t('backendAuth.cancel') }}
            </button>
          </div>
        </template>
      </fieldset>

      <div class="flex items-center justify-between mt-4">
        <button class="btn btn-ghost btn-sm" @click="backHome">
          <ArrowLeft class="w-4 h-4" />
          {{ t('backendAuth.backHome') }}
        </button>
      </div>

      <p class="mt-3 text-xs opacity-60">
        {{ t('backendAuth.footerNote') }}
      </p>
    </div>
  </div>
</template>

<style scoped>
</style>

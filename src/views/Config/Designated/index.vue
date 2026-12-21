<script setup lang='ts'>
import { Download, KeyRound, ListChecks, Lock, ScrollText, Server, ShieldAlert, UserRound } from 'lucide-vue-next'
import PageHeader from '@/components/PageHeader/index.vue'
import { useViewModel } from './useViewModel'

const {
    t,
    usingServer,
    serverEnabledInput,
    serverUrlInput,
    serverBusy,
    serverOnline,
    serverStatusMsg,
    serverCounts,
    saveServerSettings,
    refreshServerHealth,
    syncFromServer,
    hasPassword,
    gateTitle,
    gateHint,
    unlocked,
    passwordUpdatedAt,
    passwordAlgo,
    passwordBusy,
    passwordInput,
    passwordConfirm,
    resetMode,
    submitPassword,
    askReset,
    cancelReset,
    confirmReset,
    lock,
    oldPw,
    newPw,
    newPw2,
    submitChangePassword,
    prizes,
    selectedPrizeId,
    selectedPrize,
    prizeOptionLabel,
    allPersons,
    personKeyword,
    filteredPersons,
    selectedPersonId,
    selectedPerson,
    noteInput,
    selectPerson,
    personWarning,
    addDesignation,
    revoke,
    confirmingClear,
    askClearAll,
    cancelClearAll,
    clearAllDesignations,
    designationsDesc,
    auditDesc,
    prizeExists,
    statusLabel,
    statusBadgeClass,
    actionLabel,
    auditSummary,
    exportAudit,
} = useViewModel()
</script>

<template>
  <div class="pb-10 max-w-4xl">
    <PageHeader :title="t('designated.pageTitle')">
      <template #buttons>
        <div v-if="unlocked" class="flex items-center gap-3 text-sm">
          <span class="opacity-70">{{ t('designated.unlockedHint') }}</span>
          <button class="btn btn-ghost btn-xs" @click="lock">
            <Lock class="w-3.5 h-3.5" />
            {{ t('designated.lock') }}
          </button>
        </div>
      </template>
    </PageHeader>

    <!-- 未解锁：进入密码验证 -->
    <div v-if="!unlocked" class="max-w-md">
      <div class="alert alert-warning text-sm mb-5">
        <ShieldAlert class="w-5 h-5 shrink-0" />
        <span>{{ t('designated.intro') }}</span>
      </div>

      <fieldset class="p-5 border border-base-300 rounded-box">
        <legend class="fieldset-legend flex items-center gap-2">
          <KeyRound class="w-4 h-4" />
          {{ gateTitle }}
        </legend>

        <template v-if="!resetMode">
          <p class="text-sm opacity-80 mb-4">
            {{ gateHint }}
          </p>
          <input
            v-model="passwordInput" type="password" autocomplete="off"
            class="input input-bordered input-sm w-full mb-3" :placeholder="t('designated.passwordPlaceholder')"
            @keyup.enter="submitPassword"
          >
          <input
            v-if="!hasPassword" v-model="passwordConfirm" type="password" autocomplete="off"
            class="input input-bordered input-sm w-full mb-3" :placeholder="t('designated.confirmPasswordPlaceholder')"
            @keyup.enter="submitPassword"
          >
          <div class="flex flex-wrap gap-3 items-center">
            <button class="btn btn-primary btn-sm" :disabled="passwordBusy" @click="submitPassword">
              {{ hasPassword ? t('designated.unlock') : t('designated.setAndEnter') }}
            </button>
            <button v-if="hasPassword" class="btn btn-ghost btn-sm" :disabled="passwordBusy" @click="askReset">
              {{ t('designated.forgotPassword') }}
            </button>
          </div>
          <p v-if="hasPassword && passwordUpdatedAt" class="text-xs opacity-50 mt-3 break-all">
            {{ passwordUpdatedAt }}
            <span v-if="passwordAlgo"> · {{ passwordAlgo }}</span>
          </p>
        </template>

        <template v-else>
          <p class="text-sm text-warning mb-4">
            {{ t('designated.resetAdminConfirmHint') }}
          </p>
          <div class="flex flex-wrap gap-3">
            <button class="btn btn-error btn-sm" @click="confirmReset">
              {{ t('designated.resetAdminBtn') }}
            </button>
            <button class="btn btn-ghost btn-sm" @click="cancelReset">
              {{ t('designated.cancel') }}
            </button>
          </div>
        </template>
      </fieldset>
      <p class="text-xs opacity-60 mt-4">
        {{ usingServer ? t('designated.serverNote') : t('designated.localNote') }}
      </p>
    </div>

    <!-- 已解锁 -->
    <div v-else>
      <div class="alert alert-warning text-sm mb-5">
        <ShieldAlert class="w-5 h-5 shrink-0" />
        <span>{{ t('designated.notice') }}</span>
      </div>

      <!-- 添加官方需求 -->
      <fieldset class="p-5 border border-base-300 rounded-box mb-5">
        <legend class="fieldset-legend flex items-center gap-2">
          <UserRound class="w-4 h-4" />
          {{ t('designated.addSection') }}
        </legend>

        <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
          <label class="w-full form-control">
            <div class="label">
              <span class="label-text">{{ t('designated.prizeLabel') }}</span>
            </div>
            <select v-model="selectedPrizeId" class="w-full select select-bordered select-sm">
              <option value="" disabled>{{ t('designated.prizePlaceholder') }}</option>
              <option v-for="p in prizes" :key="p.id" :value="String(p.id)">
                {{ prizeOptionLabel(p) }}
              </option>
            </select>
            <div v-if="!prizes.length" class="mt-1 text-xs text-warning">
              {{ t('designated.noPrizes') }}
            </div>
          </label>
          <label class="w-full form-control">
            <div class="label">
              <span class="label-text">{{ t('designated.noteLabel') }}</span>
            </div>
            <input
              v-model="noteInput" type="text" class="w-full input input-bordered input-sm"
              :placeholder="t('designated.notePlaceholder')"
            >
          </label>
        </div>

        <div class="mt-4">
          <div class="label">
            <span class="label-text">{{ t('designated.personLabel') }}</span>
          </div>
          <input
            v-model="personKeyword" type="text" class="w-full mb-2 input input-bordered input-sm"
            :placeholder="t('designated.personSearchPlaceholder')"
          >
          <div class="overflow-y-auto border border-base-300 rounded-box max-h-60">
            <button
              v-for="p in filteredPersons" :key="p.id" type="button"
              class="flex items-center justify-between w-full px-3 py-2 text-sm text-left hover:bg-base-200"
              :class="selectedPersonId === p.id ? 'bg-primary/20' : ''"
              @click="selectPerson(p.id)"
            >
              <span>
                {{ p.name }}
                <span class="text-xs opacity-60">{{ p.department }} {{ p.uid }}</span>
              </span>
              <span v-if="p.isWin" class="badge badge-neutral badge-xs">{{ t('designated.alreadyWon') }}</span>
            </button>
            <div v-if="!filteredPersons.length" class="px-3 py-3 text-sm opacity-60">
              {{ t('designated.personEmpty') }}
            </div>
          </div>
          <div v-if="!personKeyword" class="mt-1 text-xs opacity-60">
            {{ t('designated.personListHint', { shown: filteredPersons.length, total: allPersons.length }) }}
          </div>
        </div>

        <div v-if="selectedPerson && selectedPrize" class="mt-3 text-sm">
          <span class="opacity-70">{{ t('designated.selectedPerson') }}：</span>
          <span class="font-medium">{{ selectedPerson.name }}</span>
          <span class="mx-1 opacity-60">→</span>
          <span class="font-medium">{{ selectedPrize.name }}</span>
          <div v-if="personWarning" class="mt-1 text-xs text-warning">
            {{ personWarning }}
          </div>
        </div>

        <button class="mt-4 btn btn-primary btn-sm" :disabled="!prizes.length" @click="addDesignation">
          {{ t('designated.addBtn') }}
        </button>
      </fieldset>

      <!-- 官方需求名单 -->
      <fieldset class="p-5 border border-base-300 rounded-box mb-5">
        <legend class="fieldset-legend flex items-center gap-2">
          <ListChecks class="w-4 h-4" />
          {{ t('designated.listSection') }}（{{ designationsDesc.length }}）
        </legend>

        <div v-if="!designationsDesc.length" class="text-sm opacity-60">
          {{ t('designated.listEmpty') }}
        </div>
        <div v-else class="overflow-x-auto">
          <table class="table table-sm">
            <thead>
              <tr>
                <th>{{ t('designated.colPrize') }}</th>
                <th>{{ t('designated.colPerson') }}</th>
                <th>{{ t('designated.colNote') }}</th>
                <th>{{ t('designated.colStatus') }}</th>
                <th>{{ t('designated.colCreatedAt') }}</th>
                <th>{{ t('designated.colAction') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in designationsDesc" :key="item.id">
                <td>
                  {{ item.prizeName }}
                  <span v-if="!prizeExists(item.prizeId)" class="text-xs text-error">{{ t('designated.prizeDeleted') }}</span>
                </td>
                <td>
                  {{ item.personName }}
                  <span v-if="item.personUid" class="text-xs opacity-60">{{ item.personUid }}</span>
                </td>
                <td class="break-all max-w-40">
                  {{ item.note || '-' }}
                </td>
                <td>
                  <span class="badge badge-sm" :class="statusBadgeClass(item.status)">{{ statusLabel(item.status) }}</span>
                  <div v-if="item.status === 'void' && item.statusReason" class="mt-1 text-xs opacity-60">
                    {{ item.statusReason }}
                  </div>
                  <div v-if="item.status === 'fulfilled' && item.fulfilledAt" class="mt-1 text-xs opacity-60">
                    {{ item.fulfilledAt }}
                  </div>
                </td>
                <td class="text-xs whitespace-nowrap opacity-70">
                  {{ item.createdAt }}
                </td>
                <td>
                  <button v-if="item.status === 'pending'" class="btn btn-error btn-xs" @click="revoke(item.id)">
                    {{ t('designated.revokeBtn') }}
                  </button>
                  <span v-else class="opacity-40">-</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="flex flex-wrap items-center gap-3 mt-4">
          <template v-if="!confirmingClear">
            <button class="btn btn-error btn-outline btn-sm" :disabled="!designationsDesc.length" @click="askClearAll">
              {{ t('designated.clearAllBtn') }}
            </button>
          </template>
          <template v-else>
            <span class="text-sm text-error">{{ t('designated.clearAllConfirm') }}</span>
            <button class="btn btn-error btn-sm" @click="clearAllDesignations">
              {{ t('designated.confirm') }}
            </button>
            <button class="btn btn-ghost btn-sm" @click="cancelClearAll">
              {{ t('designated.cancel') }}
            </button>
          </template>
        </div>
      </fieldset>

      <!-- 审计日志 -->
      <fieldset class="p-5 border border-base-300 rounded-box mb-5">
        <legend class="fieldset-legend flex items-center gap-2">
          <ScrollText class="w-4 h-4" />
          {{ t('designated.auditSection') }}（{{ auditDesc.length }}）
        </legend>

        <div class="mb-3">
          <button class="btn btn-secondary btn-sm" :disabled="!auditDesc.length" @click="exportAudit">
            <Download class="w-4 h-4" />
            {{ t('designated.exportAuditBtn') }}
          </button>
        </div>

        <div v-if="!auditDesc.length" class="text-sm opacity-60">
          {{ t('designated.auditEmpty') }}
        </div>
        <ul v-else class="pr-1 space-y-1 overflow-y-auto text-xs max-h-72">
          <li v-for="e in auditDesc" :key="e.id" class="flex gap-2">
            <span class="whitespace-nowrap opacity-60">{{ e.time }}</span>
            <span class="badge badge-xs badge-ghost whitespace-nowrap">{{ actionLabel(e.action) }}</span>
            <span class="break-all opacity-80">{{ auditSummary(e) }}</span>
          </li>
        </ul>
      </fieldset>

      <!-- 修改密码 -->
      <details class="collapse collapse-arrow bg-base-200 rounded-box">
        <summary class="flex items-center gap-2 text-sm font-medium collapse-title">
          <KeyRound class="w-4 h-4" />
          {{ t('designated.passwordSection') }}
        </summary>
        <div class="space-y-2 text-sm collapse-content">
          <input
            v-model="oldPw" type="password" autocomplete="off" class="w-full max-w-xs input input-bordered input-sm"
            :placeholder="t('designated.oldPasswordPlaceholder')"
          >
          <input
            v-model="newPw" type="password" autocomplete="off" class="w-full max-w-xs input input-bordered input-sm"
            :placeholder="t('designated.newPasswordPlaceholder')"
          >
          <input
            v-model="newPw2" type="password" autocomplete="off" class="w-full max-w-xs input input-bordered input-sm"
            :placeholder="t('designated.confirmPasswordPlaceholder')"
          >
          <div>
            <button class="btn btn-primary btn-sm" :disabled="passwordBusy" @click="submitChangePassword">
              {{ t('designated.changePasswordBtn') }}
            </button>
          </div>
        </div>
      </details>

      <p class="text-xs opacity-60 mt-4">
        {{ usingServer ? t('designated.serverNote') : t('designated.localNote') }}
      </p>
    </div>

    <!-- 服务端校验设置（始终可见） -->
    <details class="mt-8 collapse collapse-arrow bg-base-200 rounded-box">
      <summary class="flex flex-wrap items-center gap-2 text-sm font-medium collapse-title">
        <Server class="w-4 h-4" />
        {{ t('designated.serverSection') }}
        <span
          v-if="usingServer"
          class="badge badge-xs"
          :class="serverOnline === true ? 'badge-success' : serverOnline === false ? 'badge-error' : 'badge-ghost'"
        >
          {{ serverOnline === true ? t('designated.serverConnected') : serverOnline === false ? t('designated.serverOffline') : '…' }}
        </span>
      </summary>
      <div class="space-y-2 text-sm collapse-content">
        <p class="text-xs opacity-70">
          {{ t('designated.serverDesc') }}
        </p>
        <label class="flex gap-2 items-center cursor-pointer">
          <input v-model="serverEnabledInput" type="checkbox" class="toggle toggle-sm toggle-primary">
          <span>{{ t('designated.serverEnable') }}</span>
        </label>
        <input
          v-model="serverUrlInput" type="text" :disabled="!serverEnabledInput"
          class="w-full max-w-md input input-bordered input-sm"
          :placeholder="t('designated.serverUrlPlaceholder')"
        >
        <div class="flex flex-wrap gap-2">
          <button class="btn btn-primary btn-sm" :disabled="serverBusy" @click="saveServerSettings">
            {{ t('designated.serverSaveBtn') }}
          </button>
          <button v-if="usingServer" class="btn btn-ghost btn-sm" :disabled="serverBusy" @click="refreshServerHealth(true)">
            {{ t('designated.serverTestBtn') }}
          </button>
          <button v-if="usingServer" class="btn btn-ghost btn-sm" :disabled="serverBusy" @click="syncFromServer()">
            {{ t('designated.serverSyncBtn') }}
          </button>
        </div>
        <div v-if="usingServer" class="text-xs opacity-70 space-y-0.5">
          <div>{{ t('designated.serverStatusLabel') }}: {{ serverStatusMsg || '…' }}</div>
          <div>{{ t('designated.serverCounts', { d: serverCounts.designations, a: serverCounts.audit }) }}</div>
        </div>
      </div>
    </details>
  </div>
</template>

<style scoped>
</style>

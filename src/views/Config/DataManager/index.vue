<script setup lang='ts'>
import { CircleCheck, CircleX, Database, Download, FolderOpen, HardDrive, Image, RefreshCw, ShieldCheck, Upload, UserRound, Users } from 'lucide-vue-next'
import PageHeader from '@/components/PageHeader/index.vue'
import { useViewModel } from './useViewModel'

const {
    t,
    isDesktop,
    busy,
    lastExportInfo,
    avatarStats,
    fileInputRef,
    folderInputRef,
    overwriteExisting,
    folderResult,
    fsDiagnosis,
    exportPackage,
    importPackageDesktop,
    chooseWebFile,
    onWebFileChange,
    localizeAllAvatars,
        matchFromFolderDesktop,
        chooseWebFolder,
        onWebFolderChange,
        runFsDiagnose,
} = useViewModel()
</script>

<template>
  <div class="pb-10 max-w-3xl">
    <PageHeader :title="t('sidebar.dataManager') || '数据管理'" />

    <div class="alert alert-info mb-6 text-sm">
      <Database class="w-5 h-5 shrink-0" />
      <span>
        {{ t('dm.intro') || '所有数据（人员、头像、奖项、图片、音乐、配置）可打包为一个文件，复制到别的电脑后导入即可完整还原，头像不再依赖网络。' }}
      </span>
    </div>

    <!-- 统计卡片 -->
    <div class="grid grid-cols-3 gap-3 mb-6">
      <div class="stat bg-base-200 rounded-box p-4">
        <div class="stat-title text-xs">{{ t('dm.localAvatar') || '本地头像' }}</div>
        <div class="stat-value text-2xl text-success">{{ avatarStats.local }}</div>
      </div>
      <div class="stat bg-base-200 rounded-box p-4">
        <div class="stat-title text-xs">{{ t('dm.remoteAvatar') || '外链头像' }}</div>
        <div class="stat-value text-2xl text-warning">{{ avatarStats.remote }}</div>
      </div>
      <div class="stat bg-base-200 rounded-box p-4">
        <div class="stat-title text-xs">{{ t('dm.emptyAvatar') || '无头像' }}</div>
        <div class="stat-value text-2xl text-gray-400">{{ avatarStats.empty }}</div>
      </div>
    </div>

    <!-- 头像本地化 -->
    <fieldset class="p-5 border border-base-300 rounded-box mb-5">
      <legend class="fieldset-legend flex items-center gap-2">
        <UserRound class="w-4 h-4" />
        {{ t('dm.avatarSection') || '头像本地化' }}
      </legend>
      <p class="text-sm opacity-70 mb-4">
        {{ t('dm.avatarTip') || '把外链头像下载并压缩后内嵌到数据里，离线和换电脑都能显示。部分外链站点有跨域限制会失败，可在人员编辑处手动上传。' }}
      </p>
      <button class="btn btn-primary btn-sm" :disabled="busy" @click="localizeAllAvatars">
        <RefreshCw class="w-4 h-4" :class="busy ? 'animate-spin' : ''" />
        {{ t('dm.localizeBtn') || '一键本地化所有头像' }}
      </button>

      <div class="divider my-5"></div>

      <div class="flex items-start gap-2 mb-2">
        <FolderOpen class="w-4 h-4 mt-1 shrink-0" />
        <div>
          <div class="font-medium text-sm">
            {{ t('dm.folderMatchTitle') || '按姓名匹配本地头像文件夹' }}
          </div>
          <p class="text-sm opacity-70">
            {{ t('dm.folderMatchTip') || '把头像按「张三.jpg」这样的文件名放进同一个文件夹，程序会自动按文件名匹配人员并写入。' }}
          </p>
        </div>
      </div>
      <label class="flex items-center gap-2 text-sm mb-3 cursor-pointer">
        <input v-model="overwriteExisting" type="checkbox" class="checkbox checkbox-sm checkbox-primary">
        {{ t('dm.overwriteLabel') || '覆盖已有本地头像' }}
      </label>
      <div class="flex flex-wrap gap-3">
        <button class="btn btn-secondary btn-sm" :disabled="busy" @click="isDesktop ? matchFromFolderDesktop() : chooseWebFolder()">
          <FolderOpen class="w-4 h-4" />
          {{ t('dm.matchFolderBtn') || '选择头像文件夹并匹配' }}
        </button>
        <input
          ref="folderInputRef" type="file" webkitdirectory directory multiple class="hidden"
          @change="onWebFolderChange"
        >
      </div>
      <p v-if="!isDesktop" class="text-xs opacity-60 mt-2">
        {{ t('dm.webFolderNote') || '网页版会打开文件夹选择框（需浏览器支持）。' }}
      </p>

      <div v-if="folderResult" class="mt-4 p-3 rounded-box bg-base-200 text-xs space-y-2">
        <div class="font-medium text-success">
          {{ t('dm.matchDone') || '匹配完成' }}：{{ folderResult.matched }} {{ t('dm.matchedCount') || '张已匹配' }}
          <span v-if="folderResult.skippedExisting" class="font-normal opacity-70">
            · {{ folderResult.skippedExisting }} {{ t('dm.skippedCount') || '张已有本地头像（跳过）' }}
          </span>
        </div>
        <details v-if="folderResult.unmatchedPersons.length" class="collapse collapse-arrow bg-base-100 rounded-box">
          <summary class="collapse-title py-2 text-warning">
            {{ t('dm.unmatchedPersonsLabel') || '未找到图片的人员' }}（{{ folderResult.unmatchedPersons.length }}）
          </summary>
          <div class="collapse-content pt-0 opacity-70 break-all">
            {{ folderResult.unmatchedPersons.join('、') }}
          </div>
        </details>
        <details v-if="folderResult.unmatchedFiles.length" class="collapse collapse-arrow bg-base-100 rounded-box">
          <summary class="collapse-title py-2 opacity-70">
            {{ t('dm.unmatchedFilesLabel') || '未匹配到人员的图片' }}（{{ folderResult.unmatchedFiles.length }}）
          </summary>
          <div class="collapse-content pt-0 opacity-70 break-all">
            {{ folderResult.unmatchedFiles.join('、') }}
          </div>
        </details>
        <details v-if="folderResult.errors.length" class="collapse collapse-arrow bg-base-100 rounded-box">
          <summary class="collapse-title py-2 text-error">
            {{ t('dm.errorLabel') || '处理失败' }}（{{ folderResult.errors.length }}）
          </summary>
          <div class="collapse-content pt-0 opacity-70 break-all">
            <div v-for="item in folderResult.errors" :key="item.name">
              {{ item.name }}：{{ item.reason }}
            </div>
          </div>
        </details>
      </div>

      <div class="divider my-5"></div>

      <!-- 权限自检 -->
      <div class="flex items-start gap-2 mb-2">
        <ShieldCheck class="w-4 h-4 mt-1 shrink-0" />
        <div>
          <div class="font-medium text-sm">
            {{ t('dm.diagnoseTitle') || '权限自检（确认新 exe 已包含权限）' }}
          </div>
          <p class="text-xs opacity-70">
            {{ t('dm.diagnoseTip') || '选一个任意文件夹，若能读出内容即证明 dialog 与 fs 读取权限已生效；若报 not allowed / forbidden，说明运行的仍是旧版 exe。' }}
          </p>
        </div>
      </div>
      <button v-if="isDesktop" class="btn btn-ghost btn-sm" :disabled="busy" @click="runFsDiagnose">
        <ShieldCheck class="w-4 h-4" />
        {{ t('dm.diagnoseBtn') || '选择文件夹并检测权限' }}
      </button>
      <div v-if="fsDiagnosis" class="mt-3 p-3 rounded-box text-xs" :class="fsDiagnosis.ok ? 'bg-success/10 text-success' : 'bg-error/10 text-error'">
        <div class="flex items-center gap-2 font-medium">
          <CircleCheck v-if="fsDiagnosis.ok" class="w-4 h-4" />
          <CircleX v-else class="w-4 h-4" />
          <span>{{ fsDiagnosis.ok ? (t('dm.diagnoseOk') || '权限正常') : (t('dm.diagnoseFail') || '权限未生效') }}</span>
        </div>
        <div class="mt-1 break-all opacity-80">{{ fsDiagnosis.folder }}</div>
        <div v-if="fsDiagnosis.ok" class="mt-1 opacity-80">
          {{ t('dm.diagnoseEntries') || '读取到' }} {{ fsDiagnosis.totalEntries }} {{ t('dm.diagnoseItems') || '个条目' }}（{{ fsDiagnosis.imageCount }} {{ t('dm.images') || '张图片' }}）
        </div>
        <div v-else class="mt-1 opacity-80 break-all">
          {{ fsDiagnosis.error }}
        </div>
        <div v-if="fsDiagnosis.hint" class="mt-1 opacity-70 italic">
          {{ fsDiagnosis.hint }}
        </div>
      </div>
    </fieldset>

    <!-- 数据包 -->
    <fieldset class="p-5 border border-base-300 rounded-box mb-5">
      <legend class="fieldset-legend flex items-center gap-2">
        <HardDrive class="w-4 h-4" />
        {{ t('dm.packageSection') || '数据包（复制带走）' }}
      </legend>
      <p class="text-sm opacity-70 mb-4">
        {{ isDesktop
          ? (t('dm.desktopTip') || '桌面版会打开系统保存对话框，可自由选择任意文件夹保存数据包。')
          : (t('dm.webTip') || '网页版将直接下载数据包文件到浏览器默认下载目录。') }}
      </p>
      <div class="flex flex-wrap gap-3">
        <button class="btn btn-success btn-sm" :disabled="busy" @click="exportPackage">
          <Download class="w-4 h-4" />
          {{ t('dm.exportBtn') || '导出数据包到文件夹' }}
        </button>
        <button v-if="isDesktop" class="btn btn-primary btn-sm" :disabled="busy" @click="importPackageDesktop">
          <Upload class="w-4 h-4" />
          {{ t('dm.importBtn') || '从文件导入数据包' }}
        </button>
        <button v-else class="btn btn-primary btn-sm" :disabled="busy" @click="chooseWebFile">
          <Upload class="w-4 h-4" />
          {{ t('dm.importBtn') || '从文件导入数据包' }}
        </button>
        <input
          ref="fileInputRef" type="file" accept=".lottery,.json,application/json" class="hidden"
          @change="onWebFileChange"
        >
      </div>
      <div v-if="lastExportInfo" class="mt-4 alert alert-success text-xs py-2">
        <Image class="w-4 h-4" />
        <span class="break-all">{{ lastExportInfo }}</span>
      </div>
    </fieldset>

    <!-- 说明 -->
    <div class="collapse collapse-arrow bg-base-200 rounded-box">
      <input type="checkbox">
      <div class="collapse-title text-sm font-medium flex items-center gap-2">
        <Users class="w-4 h-4" />
        {{ t('dm.howto') || '如何使用 / 迁移到其他电脑' }}
      </div>
      <div class="collapse-content text-sm space-y-2 opacity-80">
        <p>1. {{ t('dm.step1') || '在本机点击「导出数据包到文件夹」，保存生成的 .lottery 文件。' }}</p>
        <p>2. {{ t('dm.step2') || '把该文件和抽奖程序（或网页版数据）一起复制到另一台电脑。' }}</p>
        <p>3. {{ t('dm.step3') || '在新电脑打开程序，进入本页点击「从文件导入数据包」，选择该文件即可完整还原。' }}</p>
        <p>4. {{ t('dm.step4') || '也可以把头像按「姓名.jpg」命名放进一个文件夹，用上方「选择头像文件夹并匹配」批量导入。' }}</p>
        <p class="text-warning">
          ⚠️ {{ t('dm.warn') || '导入会覆盖当前全部数据（含人员、奖项、配置、图片、音乐），请先导出备份。' }}
        </p>
      </div>
    </div>
  </div>
</template>

<style scoped>
</style>

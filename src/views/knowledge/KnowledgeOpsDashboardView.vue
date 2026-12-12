<script setup lang="ts">
import { computed, onActivated, onErrorCaptured, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  Activity,
  AlertTriangle,
  Bot,
  ExternalLink,
  Link2Off,
  Loader2,
  RefreshCw,
} from 'lucide-vue-next'
import KbAccessDenied from '@/components/knowledge/KbAccessDenied.vue'
import KbOpsCostTrendChart from '@/components/knowledge/KbOpsCostTrendChart.vue'
import KbOpsDriftPanel from '@/components/knowledge/KbOpsDriftPanel.vue'
import KbOpsEvalQualityPanel from '@/components/knowledge/KbOpsEvalQualityPanel.vue'
import KbOpsSyncTrendChart from '@/components/knowledge/KbOpsSyncTrendChart.vue'
import SegmentControl from '@/components/ui/SegmentControl.vue'
import {
  getKbLintIssuesApi,
  getKbLlmConfigApi,
  getKbPlatformLlmConfigApi,
  getKbSyncLogsApi,
  loadKbOpsDashboardVo,
} from '@/api/knowledge'
import { useKbSpace } from '@/composables/useKbSpace'
import { assertAction } from '@/composables/useActionPermissions'
import { showToast } from '@/composables/useToast'
import { API_SUCCESS_CODE } from '@/types/api'
import type {
  KbLlmConfig,
  KbOpsDashboardVo,
  KbOpsEvalSummary,
  KbOpsLlmSummary,
} from '@/types/knowledge'
import { PERM } from '@/constants/permissions'
import {
  aggregatePendingIssues,
  aggregateSyncTrendByDay,
  applyKbOpsDashboardVo,
  formatDayLabel,
  formatHitPct,
  formatUsd,
  normalizeLlmSummary,
  pickLlmSummary,
  toNumberOrNull,
  topBrokenLinkIssues,
  type KbBrokenLinkRow,
  type KbPendingIssueBucket,
  type KbSyncTrendDay,
} from '@/utils/kbOpsDashboard'
import { kbLintRoute, kbLlmSettingsRoute, kbWikiGovernRoute } from '@/utils/kbWorkflowRoutes'
import {
  KB_PLATFORM_LLM_UPDATED_EVENT,
  mergeKbLlmDisplayConfig,
} from '@/utils/kbPlatformLlm'

type OpsDashboardTab = 'overview' | 'quality' | 'drift'

const { t, locale } = useI18n()
const router = useRouter()
const { spaces } = useKbSpace()

const canView = computed(() => assertAction(PERM.KB_OPS_DASHBOARD))

const activeTab = ref<OpsDashboardTab>('overview')
const tabOptions = computed(() => [
  { value: 'overview', label: t('knowledge.opsDashboard.tabOverview') },
  { value: 'quality', label: t('knowledge.opsDashboard.tabQuality') },
  { value: 'drift', label: t('knowledge.opsDashboard.tabDrift') },
])

const loading = ref(false)
let loadGen = 0
let pageRevealTimer = 0
const syncTrend = ref<KbSyncTrendDay[]>([])
const pendingBuckets = ref<KbPendingIssueBucket[]>([])
const brokenTop = ref<KbBrokenLinkRow[]>([])
const llmConfig = ref<KbLlmConfig | null>(null)
const llmOps = ref<KbOpsLlmSummary | null>(null)
const retrievalQuality = ref<KbOpsEvalSummary | null>(null)
const unresolvedRelationCount = ref(0)
const syncLogTotal = ref(0)
const dashboardSource = ref<'api' | 'legacy'>('api')
const dashboardAggregateLoaded = ref(false)
const renderError = ref('')

const hasDashboardContent = computed(
  () =>
    Boolean(llmConfig.value)
    || pendingBuckets.value.length > 0
    || syncTrend.value.length > 0
    || Boolean(llmOps.value),
)
const showPageLoading = computed(() => loading.value && !hasDashboardContent.value)

const pendingTotal = computed(() => pendingBuckets.value.reduce((sum, row) => sum + row.count, 0))
const syncWeekTotal = computed(() =>
  syncTrend.value.reduce((sum, row) => sum + row.success + row.fail, 0),
)
const syncWeekFails = computed(() => syncTrend.value.reduce((sum, row) => sum + row.fail, 0))
const localeTag = computed(() => (locale.value === 'ja' ? 'ja-JP' : locale.value === 'en' ? 'en-US' : 'zh-CN'))

const llmStatus = computed<'ok' | 'warn' | 'off'>(() => {
  const cfg = llmConfig.value
  if (!cfg) return 'off'
  if (cfg.available) return 'ok'
  if (cfg.configEnabled || cfg.apiKeyConfigured) return 'warn'
  return 'off'
})

const sceneRows = computed(() => {
  const map = llmOps.value?.callsByScene ?? {}
  return Object.entries(map).map(([scene, count]) => ({ scene, count: Number(count) || 0 }))
})
const d6Total = computed(() => formatD6Count(llmOps.value?.totalCalls))
const d6Success = computed(() => formatD6Count(llmOps.value?.successCalls))
const d6Fail = computed(() => formatD6Count(llmOps.value?.failCalls))
const d6CallLogOff = computed(() => llmOps.value != null && llmOps.value.callLogEnabled === false)
const d6StatsPending = computed(() => !llmOps.value && !dashboardAggregateLoaded.value)

function formatD6Count(value: unknown): string {
  const n = toNumberOrNull(value)
  return n == null ? '—' : String(n)
}

function issueTypeLabel(type: string) {
  const key = `knowledge.opsDashboard.issueTypes.${type}`
  const translated = t(key)
  return translated === key ? type : translated
}

/** D3 模型行：跟平台配置页一致，不用 dashboard 聚合里的 yaml 回退模型。 */
async function syncLlmDisplayConfig() {
  try {
    const askRes = await getKbLlmConfigApi()
    let ask = askRes.code === API_SUCCESS_CODE && askRes.data ? askRes.data : null
    let platform = null
    if (assertAction(PERM.KB_PLATFORM_LLM)) {
      const platRes = await getKbPlatformLlmConfigApi()
      if (platRes.code === API_SUCCESS_CODE && platRes.data) {
        platform = platRes.data
      }
    }
    const merged = mergeKbLlmDisplayConfig(ask, platform)
    if (merged) {
      llmConfig.value = {
        ...llmConfig.value,
        ...merged,
      }
    }
  } catch {
    // 静默：概览其它卡片不依赖此请求
  }
}

async function loadDashboardLegacy() {
  const [issuesRes, logsRes] = await Promise.all([
    getKbLintIssuesApi({ status: 0, pageNum: 1, pageSize: 20 }),
    getKbSyncLogsApi({ pageNum: 1, pageSize: 20 }),
  ])

  void syncLlmDisplayConfig()

  const issues = issuesRes.code === API_SUCCESS_CODE ? issuesRes.data?.records ?? [] : []
  if (issuesRes.code !== API_SUCCESS_CODE) {
    showToast('error', issuesRes.msg || t('knowledge.opsDashboard.loadIssuesFailed'))
  }

  const logs = logsRes.code === API_SUCCESS_CODE ? logsRes.data?.records ?? [] : []
  syncLogTotal.value = logsRes.data?.total ?? logs.length
  if (logsRes.code !== API_SUCCESS_CODE) {
    showToast('error', logsRes.msg || t('knowledge.opsDashboard.loadLogsFailed'))
  }

  if (dashboardSource.value === 'api') return

  syncTrend.value = aggregateSyncTrendByDay(logs, 7).map((row) => ({
    ...row,
    label: formatDayLabel(row.date, localeTag.value),
  }))
  pendingBuckets.value = aggregatePendingIssues(issues, spaces.value)
  brokenTop.value = topBrokenLinkIssues(issues, spaces.value, 10)
}

function applyLlmOpsSummary(llm: KbOpsLlmSummary) {
  llmOps.value = normalizeLlmSummary(llm)
  if (llm.callLogEnabled != null) {
    llmConfig.value = {
      ...llmConfig.value,
      available: llmConfig.value?.available ?? Boolean(llm.available),
      configEnabled: llmConfig.value?.configEnabled ?? Boolean(llm.enabled),
      apiKeyConfigured: llmConfig.value?.apiKeyConfigured ?? Boolean(llm.available || llm.enabled),
      callLogEnabled: llm.callLogEnabled === true || String(llm.callLogEnabled) === 'true',
    }
  }
}

function writeDashboardLlm(raw: unknown): boolean {
  const llm = pickLlmSummary(raw)
  if (!llm) return false
  applyLlmOpsSummary(llm)
  return true
}

function fetchDashboardAggregate(seq: number) {
  void loadKbOpsDashboardVo()
    .then((data) => {
      if (seq !== loadGen) return
      writeDashboardLlm(data)
      void syncLlmDisplayConfig()
      dashboardSource.value = 'api'
      queueMicrotask(() => {
        if (seq !== loadGen) return
        try {
          applyDashboardPayload(data)
        } catch (e) {
          showToast('error', e instanceof Error ? e.message : t('knowledge.opsDashboard.loadFallbackLegacy'))
        }
      })
    })
    .catch((e) => {
      if (seq === loadGen) {
        dashboardSource.value = 'legacy'
        showToast('error', e instanceof Error ? e.message : t('knowledge.opsDashboard.loadFailed'))
      }
    })
    .finally(() => {
      if (seq === loadGen) dashboardAggregateLoaded.value = true
    })
}

function applyDashboardPayload(data: KbOpsDashboardVo) {
  writeDashboardLlm(data)
  const mapped = applyKbOpsDashboardVo(
    data,
    spaces.value,
    t('knowledge.opsDashboard.allSpaces'),
    localeTag.value,
  )
  syncTrend.value = mapped.syncTrend.map((row) => ({
    ...row,
    label: formatDayLabel(row.date, localeTag.value),
  }))
  pendingBuckets.value = mapped.pendingBuckets
  brokenTop.value = mapped.brokenTop
  syncLogTotal.value = mapped.openCount
  retrievalQuality.value = mapped.retrievalQuality ?? { strategies: [] }
  unresolvedRelationCount.value = mapped.unresolvedRelationCount
}

async function loadDashboard() {
  if (!canView.value) {
    loading.value = false
    return
  }

  const seq = ++loadGen
  loading.value = true
  dashboardAggregateLoaded.value = false
  renderError.value = ''
  if (pageRevealTimer) window.clearTimeout(pageRevealTimer)
  pageRevealTimer = window.setTimeout(() => {
    if (seq === loadGen) loading.value = false
  }, 400)

  fetchDashboardAggregate(seq)

  window.setTimeout(() => {
    if (seq !== loadGen) return
    void loadDashboardLegacy().catch((e) => {
      if (seq === loadGen) {
        showToast('error', e instanceof Error ? e.message : t('knowledge.opsDashboard.loadFailed'))
      }
    })
  }, 100)

  if (seq === loadGen) loading.value = false
}

onErrorCaptured((err) => {
  loading.value = false
  renderError.value = err instanceof Error ? err.message : String(err)
  showToast('error', renderError.value || t('knowledge.opsDashboard.loadFailed'))
})

function goLint(spaceId?: string) {
  void router.push(kbLintRoute({ spaceId: spaceId && spaceId !== '_unknown' ? spaceId : null }))
}

function goLintSync() {
  void router.push(kbLintRoute({ tab: 'sync' }))
}

function goWikiGovern() {
  void router.push(kbWikiGovernRoute(null))
}

function goLlmSettings() {
  void router.push(kbLlmSettingsRoute())
}

watch(canView, (ok) => {
  if (ok && loadGen === 0) void loadDashboard()
})

onMounted(() => {
  if (!canView.value) {
    loading.value = false
    return
  }
  if (loadGen === 0) void loadDashboard()
  window.addEventListener(KB_PLATFORM_LLM_UPDATED_EVENT, syncLlmDisplayConfig)
})

onActivated(() => {
  if (canView.value) void syncLlmDisplayConfig()
})

onUnmounted(() => {
  if (pageRevealTimer) window.clearTimeout(pageRevealTimer)
  window.removeEventListener(KB_PLATFORM_LLM_UPDATED_EVENT, syncLlmDisplayConfig)
})
</script>

<template>
  <div class="page-stack">
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="page-title">{{ t('knowledge.opsDashboard.title') }}</h1>
        <p class="page-subtitle">{{ t('knowledge.opsDashboard.subtitle') }}</p>
      </div>
      <button
        v-if="canView"
        type="button"
        class="btn-ghost shrink-0"
        :disabled="loading"
        @click="loadDashboard"
      >
        <RefreshCw class="h-4 w-4" :class="loading && 'animate-spin'" />
        {{ t('common.refresh') }}
      </button>
    </header>

    <KbAccessDenied
      v-if="!canView"
      :title="t('knowledge.opsDashboard.noPermTitle')"
      :message="t('knowledge.opsDashboard.noPermMessage')"
      :hint="t('knowledge.opsDashboard.noPermHint')"
    />

    <template v-else>
      <nav class="kb-doc-manage-tabs" :aria-label="t('knowledge.opsDashboard.title')">
        <SegmentControl v-model="activeTab" :options="tabOptions" />
      </nav>

      <p v-if="renderError" class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
        {{ renderError }}
      </p>

      <p v-if="showPageLoading && activeTab === 'overview'" class="card p-16 text-center text-sm text-gray-400">
        <Loader2 class="mx-auto mb-2 h-6 w-6 animate-spin" />
        {{ t('common.loading') }}
      </p>

      <div v-else-if="activeTab === 'overview'" class="grid gap-4 lg:grid-cols-2">
        <section class="card p-5 lg:col-span-2">
          <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <Activity class="h-5 w-5 text-indigo-500" />
              <div>
                <h2 class="text-sm font-semibold text-gray-900 dark:text-white">{{ t('knowledge.opsDashboard.d1Title') }}</h2>
                <p class="text-xs text-gray-500 dark:text-gray-400">{{ t('knowledge.opsDashboard.d1Hint') }}</p>
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
              <span>{{ t('knowledge.opsDashboard.weekActions', { count: syncWeekTotal }) }}</span>
              <span v-if="syncWeekFails" class="text-rose-600 dark:text-rose-400">
                {{ t('knowledge.opsDashboard.weekFails', { count: syncWeekFails }) }}
              </span>
              <button type="button" class="btn-ghost !px-2 !py-1 text-xs" @click="goLintSync">
                {{ t('knowledge.opsDashboard.openSync') }}
                <ExternalLink class="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <KbOpsSyncTrendChart v-if="syncWeekTotal > 0" :days="syncTrend" />
          <p v-else class="rounded-lg bg-gray-50 px-4 py-8 text-center text-sm text-gray-500 dark:bg-gray-800/50 dark:text-gray-400">
            {{ t('knowledge.opsDashboard.syncEmpty') }}
          </p>
          <p v-if="dashboardSource === 'legacy' && syncLogTotal > 500" class="mt-2 text-xs text-gray-400">
            {{ t('knowledge.opsDashboard.logTruncated', { total: syncLogTotal }) }}
          </p>
        </section>

        <section class="card p-5">
          <div class="mb-4 flex items-center gap-2">
            <Bot class="h-5 w-5 text-violet-500" />
            <div>
              <h2 class="text-sm font-semibold text-gray-900 dark:text-white">{{ t('knowledge.opsDashboard.d3Title') }}</h2>
              <p class="text-xs text-gray-500 dark:text-gray-400">{{ t('knowledge.opsDashboard.d3Hint') }}</p>
            </div>
          </div>
          <div class="flex items-center gap-3">
            <span
              class="inline-flex h-3 w-3 rounded-full"
              :class="{
                'bg-emerald-500 shadow-[0_0_0_4px_rgba(16,185,129,0.2)]': llmStatus === 'ok',
                'bg-amber-500 shadow-[0_0_0_4px_rgba(245,158,11,0.2)]': llmStatus === 'warn',
                'bg-gray-300 dark:bg-gray-600': llmStatus === 'off',
              }"
              :title="t(`knowledge.opsDashboard.llmStatus.${llmStatus}`)"
            />
            <div>
              <p class="text-sm font-medium text-gray-900 dark:text-white">
                {{ t(`knowledge.opsDashboard.llmStatus.${llmStatus}`) }}
              </p>
              <p v-if="llmConfig?.provider" class="text-xs text-gray-500 dark:text-gray-400">
                {{ llmConfig.provider }} · {{ llmConfig.model || '-' }}
              </p>
            </div>
          </div>
          <ul class="mt-4 space-y-1 text-xs text-gray-500 dark:text-gray-400">
            <li>
              {{
                llmConfig?.configEnabled
                  ? t('knowledge.opsDashboard.llmEnabledOn')
                  : t('knowledge.opsDashboard.llmEnabledOff')
              }}
            </li>
            <li>
              {{
                llmConfig?.apiKeyConfigured
                  ? t('knowledge.opsDashboard.llmKeyOn')
                  : t('knowledge.opsDashboard.llmKeyOff')
              }}
            </li>
          </ul>

          <div class="mt-5 border-t border-gray-100 pt-4 dark:border-gray-800">
            <h3 class="text-xs font-semibold text-gray-800 dark:text-gray-200">{{ t('knowledge.opsDashboard.d6Title') }}</h3>
            <p class="mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">{{ t('knowledge.opsDashboard.d6Hint') }}</p>
            <dl class="mt-3 grid grid-cols-3 gap-2 text-center">
              <div class="rounded-lg bg-gray-50 px-2 py-2 dark:bg-gray-800/50">
                <dt class="text-[11px] text-gray-500">{{ t('knowledge.opsDashboard.d6Total') }}</dt>
                <dd class="text-sm font-semibold text-gray-900 dark:text-white">{{ d6Total }}</dd>
              </div>
              <div class="rounded-lg bg-gray-50 px-2 py-2 dark:bg-gray-800/50">
                <dt class="text-[11px] text-gray-500">{{ t('knowledge.opsDashboard.d6Success') }}</dt>
                <dd class="text-sm font-semibold text-emerald-600 dark:text-emerald-400">{{ d6Success }}</dd>
              </div>
              <div class="rounded-lg bg-gray-50 px-2 py-2 dark:bg-gray-800/50">
                <dt class="text-[11px] text-gray-500">{{ t('knowledge.opsDashboard.d6Fail') }}</dt>
                <dd class="text-sm font-semibold text-rose-600 dark:text-rose-400">{{ d6Fail }}</dd>
              </div>
            </dl>
            <p class="mt-2 text-xs text-gray-600 dark:text-gray-400">
              {{ t('knowledge.opsDashboard.d6SuccessRate') }}
              <span class="font-medium text-gray-900 dark:text-white">{{ formatHitPct(llmOps?.successRate) }}</span>
              · {{ t('knowledge.opsDashboard.d6CacheHit') }}
              <span class="font-medium text-gray-900 dark:text-white">{{ formatHitPct(llmOps?.cacheHitRate) }}</span>
            </p>
            <p class="mt-1 text-xs text-gray-600 dark:text-gray-400">
              {{ t('knowledge.opsDashboard.d6Cost') }}
              <span class="font-medium text-gray-900 dark:text-white">{{ formatUsd(llmOps?.estimatedCostUsd) }}</span>
              · {{ t('knowledge.opsDashboard.d6Saved') }}
              <span class="font-medium text-emerald-600 dark:text-emerald-400">{{ formatUsd(llmOps?.estimatedCostSavedUsd) }}</span>
            </p>
            <div v-if="sceneRows.length" class="mt-3 flex flex-wrap gap-1.5">
              <span
                v-for="row in sceneRows"
                :key="row.scene"
                class="rounded-full border border-gray-200 bg-white px-2 py-0.5 text-[11px] text-gray-600 dark:border-white/10 dark:bg-white/5 dark:text-gray-300"
              >
                {{ row.scene }} · {{ row.count }}
              </span>
            </div>
            <KbOpsCostTrendChart
              v-if="llmOps?.costTrend?.length"
              class="mt-3"
              :points="llmOps?.costTrend ?? []"
              :locale-tag="localeTag"
            />
            <p v-if="d6CallLogOff" class="mt-3 text-xs text-amber-700 dark:text-amber-300">
              {{ t('knowledge.opsDashboard.d6Disabled') }}
            </p>
            <p v-else-if="dashboardAggregateLoaded && !llmOps" class="mt-3 text-xs text-gray-500 dark:text-gray-400">
              {{ t('knowledge.opsDashboard.d6NotLoaded') }}
            </p>
            <p v-else-if="d6StatsPending" class="mt-3 text-xs text-gray-500 dark:text-gray-400">
              {{ t('common.loading') }}
            </p>
          </div>

          <button type="button" class="btn-ghost mt-4 !px-2 !py-1 text-xs" @click="goLlmSettings">
            {{ t('knowledge.opsDashboard.openLlm') }}
            <ExternalLink class="h-3.5 w-3.5" />
          </button>
        </section>

        <section class="card p-5">
          <div class="mb-4 flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <AlertTriangle class="h-5 w-5 text-amber-500" />
              <div>
                <h2 class="text-sm font-semibold text-gray-900 dark:text-white">{{ t('knowledge.opsDashboard.d2Title') }}</h2>
                <p class="text-xs text-gray-500 dark:text-gray-400">{{ t('knowledge.opsDashboard.d2Hint') }}</p>
              </div>
            </div>
            <span class="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
              {{ pendingTotal }}
            </span>
          </div>
          <div v-if="pendingBuckets.length" class="max-h-56 overflow-y-auto">
            <table class="w-full text-left text-xs">
              <thead class="sticky top-0 bg-white text-gray-500 dark:bg-gray-900 dark:text-gray-400">
                <tr>
                  <th class="pb-2 pr-2 font-medium">{{ t('knowledge.opsDashboard.colSpace') }}</th>
                  <th class="pb-2 pr-2 font-medium">{{ t('knowledge.opsDashboard.colType') }}</th>
                  <th class="pb-2 text-right font-medium">{{ t('knowledge.opsDashboard.colCount') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in pendingBuckets.slice(0, 12)"
                  :key="`${row.spaceId}-${row.issueType}`"
                  class="border-t border-gray-100 dark:border-gray-800"
                >
                  <td class="py-2 pr-2 text-gray-800 dark:text-gray-200">{{ row.spaceName }}</td>
                  <td class="py-2 pr-2 text-gray-600 dark:text-gray-400">{{ issueTypeLabel(row.issueType) }}</td>
                  <td class="py-2 text-right font-medium text-gray-900 dark:text-white">{{ row.count }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="text-sm text-gray-500 dark:text-gray-400">{{ t('knowledge.opsDashboard.pendingEmpty') }}</p>
          <button type="button" class="btn-ghost mt-4 !px-2 !py-1 text-xs" @click="goLint()">
            {{ t('knowledge.opsDashboard.openLint') }}
            <ExternalLink class="h-3.5 w-3.5" />
          </button>
        </section>

        <section class="card p-5 lg:col-span-2">
          <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <Link2Off class="h-5 w-5 text-rose-500" />
              <div>
                <h2 class="text-sm font-semibold text-gray-900 dark:text-white">{{ t('knowledge.opsDashboard.d4Title') }}</h2>
                <p class="text-xs text-gray-500 dark:text-gray-400">{{ t('knowledge.opsDashboard.d4Hint') }}</p>
              </div>
            </div>
            <button type="button" class="btn-ghost !px-2 !py-1 text-xs" @click="goWikiGovern">
              {{ t('knowledge.opsDashboard.openGovern') }}
              <ExternalLink class="h-3.5 w-3.5" />
            </button>
          </div>
          <div v-if="brokenTop.length" class="overflow-x-auto">
            <table class="w-full min-w-[480px] text-left text-xs">
              <thead class="text-gray-500 dark:text-gray-400">
                <tr>
                  <th class="pb-2 pr-3 font-medium">{{ t('knowledge.opsDashboard.colSpace') }}</th>
                  <th class="pb-2 pr-3 font-medium">{{ t('knowledge.opsDashboard.colDetail') }}</th>
                  <th class="pb-2 text-right font-medium">{{ t('knowledge.opsDashboard.colCount') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in brokenTop"
                  :key="row.key"
                  class="border-t border-gray-100 dark:border-gray-800"
                >
                  <td class="py-2 pr-3 whitespace-nowrap text-gray-700 dark:text-gray-300">{{ row.spaceName }}</td>
                  <td class="py-2 pr-3 text-gray-600 dark:text-gray-400">{{ row.detail }}</td>
                  <td class="py-2 text-right font-medium text-gray-900 dark:text-white">{{ row.count }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="text-sm text-gray-500 dark:text-gray-400">{{ t('knowledge.opsDashboard.brokenEmpty') }}</p>
        </section>
      </div>

      <KbOpsEvalQualityPanel
        v-else-if="activeTab === 'quality'"
        :retrieval-quality="retrievalQuality"
        :locale-tag="localeTag"
      />

      <KbOpsDriftPanel
        v-else-if="activeTab === 'drift'"
        :unresolved-relation-count="unresolvedRelationCount"
        :sync-week-total="syncWeekTotal"
      />
    </template>
  </div>
</template>

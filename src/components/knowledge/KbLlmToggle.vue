<script setup lang="ts">
import { computed, onActivated, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Sparkles } from 'lucide-vue-next'
import { getKbLlmConfigApi, getKbPlatformLlmConfigApi } from '@/api/knowledge'
import { assertAction } from '@/composables/useActionPermissions'
import { PERM } from '@/constants/permissions'
import { API_SUCCESS_CODE } from '@/types/api'
import type { KbLlmConfig } from '@/types/knowledge'
import { KB_PLATFORM_LLM_UPDATED_EVENT, coerceKbLlmEnabled } from '@/utils/kbPlatformLlm'

const model = defineModel<boolean>({ default: false })

const emit = defineEmits<{
  availability: [available: boolean]
  status: [payload: { loading: boolean; label: string; className: string }]
}>()

const { t } = useI18n()

const loading = ref(false)
const backend = ref<KbLlmConfig | null>(null)

const available = computed(() => backend.value?.available ?? false)

const statusLabel = computed(() => {
  if (!model.value) return t('knowledge.ask.llm.statusRetrieval')
  if (available.value) return t('knowledge.ask.llm.statusGenerative')
  return t('knowledge.ask.llm.statusUnavailable')
})

const statusClass = computed(() => {
  if (model.value && available.value) {
    return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
  }
  return 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
})

const modelHint = computed(() => {
  if (loading.value) return t('common.loading')
  if (backend.value?.provider || backend.value?.model) {
    return `${backend.value.provider || '—'} · ${backend.value.model || '—'}`
  }
  if (backend.value?.available) return `${backend.value.provider} · ${backend.value.model}`
  return t('knowledge.ask.llm.backendUnavailable')
})

async function loadBackend() {
  loading.value = true
  try {
    const askRes = await getKbLlmConfigApi()
    let next: KbLlmConfig | null = askRes.code === API_SUCCESS_CODE && askRes.data ? askRes.data : null
    if (assertAction(PERM.KB_PLATFORM_LLM)) {
      const platRes = await getKbPlatformLlmConfigApi()
      if (platRes.code === API_SUCCESS_CODE && platRes.data) {
        next = {
          available: next?.available ?? platRes.data.available,
          configEnabled: platRes.data.enabled != null
            ? coerceKbLlmEnabled(platRes.data.enabled)
            : (next?.configEnabled ?? false),
          apiKeyConfigured: platRes.data.apiKeyConfigured ?? next?.apiKeyConfigured ?? false,
          provider: platRes.data.provider || next?.provider,
          model: platRes.data.model || next?.model,
          callLogEnabled: platRes.data.callLogEnabled ?? next?.callLogEnabled,
        }
      }
    }
    if (next) backend.value = next
  } finally {
    loading.value = false
  }
}

watch(available, (ok) => {
  emit('availability', ok)
  if (!ok && model.value) {
    model.value = false
  }
}, { immediate: true })

function emitStatus() {
  emit('status', {
    loading: loading.value,
    label: statusLabel.value,
    className: statusClass.value,
  })
}

watch([model, available, loading], emitStatus, { immediate: true })

onMounted(() => {
  void loadBackend()
  window.addEventListener(KB_PLATFORM_LLM_UPDATED_EVENT, loadBackend)
})
onActivated(() => {
  void loadBackend()
})
onUnmounted(() => {
  window.removeEventListener(KB_PLATFORM_LLM_UPDATED_EVENT, loadBackend)
})
</script>

<template>
  <div class="kb-ask-llm-bar min-w-0 flex-1">
    <div class="flex min-w-0 items-center gap-2.5">
      <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500 dark:bg-brand-500/15">
        <Sparkles class="h-4 w-4" />
      </div>
      <div class="min-w-0">
        <p class="truncate text-sm font-medium text-gray-800 dark:text-gray-100">{{ t('knowledge.ask.llm.title') }}</p>
        <p class="truncate text-xs text-gray-500 dark:text-gray-400">{{ modelHint }}</p>
      </div>
    </div>
  </div>
</template>

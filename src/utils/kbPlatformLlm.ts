import type { KbLlmConfig, KbPlatformLlmConfig } from '@/types/knowledge'

/** 兼容后端 Boolean / tinyint / 字符串。 */
export function coerceKbLlmEnabled(value: unknown): boolean {
  if (value === true || value === 1 || value === '1' || value === 'true') return true
  return false
}

/** 问答 runtime + 平台配置合并为展示用 LLM 状态（模型名以平台库为准）。 */
export function mergeKbLlmDisplayConfig(
  ask: KbLlmConfig | null | undefined,
  platform: KbPlatformLlmConfig | null | undefined,
): KbLlmConfig | null {
  if (!ask && !platform) return null
  const base: KbLlmConfig = ask ?? {
    available: false,
    configEnabled: false,
    apiKeyConfigured: false,
  }
  if (!platform) return base
  return {
    available: base.available ?? platform.available,
    configEnabled: platform.enabled != null
      ? coerceKbLlmEnabled(platform.enabled)
      : base.configEnabled,
    apiKeyConfigured: platform.apiKeyConfigured ?? base.apiKeyConfigured ?? false,
    provider: platform.provider || base.provider,
    model: platform.model || base.model,
    callLogEnabled: platform.callLogEnabled ?? base.callLogEnabled,
  }
}

/** 平台页保存后通知问答/治理/运维看板重新拉模型名。 */
export const KB_PLATFORM_LLM_UPDATED_EVENT = 'kb-platform-llm-updated'

export function notifyKbPlatformLlmUpdated() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(KB_PLATFORM_LLM_UPDATED_EVENT))
}

/** 平台页状态：enabled 优先于后端 available（关闭后 available 仍可能为 true）。 */
export function resolveKbLlmRuntimeAvailable(
  enabled: unknown,
  apiKeyConfigured?: boolean,
  backendAvailable?: boolean,
): boolean {
  if (!coerceKbLlmEnabled(enabled)) return false
  if (!apiKeyConfigured) return false
  return backendAvailable !== false
}

/** 治理页：govern/options.llmAvailable 未跟 enabled 联动时的前端兜底。 */
export function mergeGovernLlmAvailable(
  governAvailable?: boolean,
  platformEnabled?: unknown,
): boolean {
  return Boolean(governAvailable) && coerceKbLlmEnabled(platformEnabled)
}

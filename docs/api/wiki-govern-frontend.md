# Wiki 治理工作台 · 前端对接说明（meiling-ui）

> **读者**：meiling-ui 前端。后端 **T16a/e/g ✅** 已就绪；**T16f 联调验收 ✅**（2026-07-10）。  
> **总览**：[knowledge-workbench-frontend.md](knowledge-workbench-frontend.md)  
> **HTTP 契约总表**：[KNOWLEDGE_API.md](KNOWLEDGE_API.md) §4.6 + §8.6  
> **产品方案**：[Wiki治理工作台产品方案.md](../../moli-knowledge/kb/wiki/guides/Wiki治理工作台产品方案.md)

---

## 1. 页面与路由

| 项 | 值 |
|----|-----|
| 路由 path | `knowledge/wiki-govern/index` |
| 组件名 | `KnowledgeWikiGovernView`（建议目录 `src/views/knowledge/wiki-govern/`） |
| API 模块 | `src/api/knowledge/kbWikiGovern.ts` |
| 类型 | `src/types/knowledge/kbWikiGovern.ts` |
| 菜单 perms | `kb:wiki:govern:list`（菜单 910，见 `docs/sql/11_kb_wiki_govern_menu.sql`） |
| 网关前缀 | `{VITE_API_BASE_URL}/KnowledgeServer` + 下表路径 |

**与「健康体检」页分工**：

| 页 | 数据源 | 用途 |
|----|--------|------|
| **Wiki 治理**（本页） | 磁盘 `lint.py` | 改 wiki 文件前/后的**文件真值**体检与批量修复 |
| **健康体检** | MySQL `GET /kb/lint` | Sync 后 DB 快照；「扫描并落库」写 `kb_lint_issue` |

治理页修完文件后，若需 DB 可见：勾选 Sync 或跳转健康体检触发同步。

---

## 2. 推荐界面结构

```
KnowledgeWikiGovernView.vue
├─ KbSpaceSelector                    # 复用
├─ GovernLintPanel                    # ① Lint 结果 + 勾选
├─ GovernFixPanel                     # ② 脚本 / AI / 一键 + 模型 + 进度
└─ （可选）Sync 勾选 + 问题数 before→after 摘要
```

**不要**在本页做批量 **enrich**（会 append 章节，不是 metadata 修复）。ingest 仅旁路链接到 Ingest 工作台。

---

## 3. 状态机

```
idle → linted → fixing → (relinted) → (synced)
```

| 状态 | 触发 |
|------|------|
| `idle` | 进入页，已选空间，未 Lint |
| `linted` | `POST /kb/wiki/lint-space` 成功 |
| `fixing` | 调用 script-fix / ai-batch-fix / auto-fix |
| `relinted` | auto-fix 内 `relintAfter` 或用户手动再 Lint |
| `synced` | `syncAfter=true` 或 `POST /kb/sync/trigger` |

---

## 4. 接口一览

经网关完整 URL 示例：`POST /KnowledgeServer/kb/wiki/lint-space`

| # | 方法 | 路径 | 写盘 | LLM | 权限 |
|---|------|------|------|-----|------|
| 1 | POST | `/kb/wiki/lint-space` | 否 | 否 | 空间 **editor** |
| 2 | GET | `/kb/wiki/govern/options` | 否 | 否 | 登录即可 |
| 3 | POST | `/kb/wiki/govern/script-fix` | **是** | 否 | editor |
| 4 | POST | `/kb/wiki/govern/ai-batch-fix` | **是** | 是 | editor + `kb.llm` |
| 5 | POST | `/kb/wiki/govern/auto-fix` | 是 | 部分 | editor |
| 6 | POST | `/kb/wiki/govern/merge-hint` | 否 | 否 | editor |
| 7 | POST | `/kb/sync/trigger?spaceId=` | DB | 否 | `kb:sync:trigger` 或空间 admin |

单页 diff 预览（可选）：`POST /kb/wiki/ai-revise`（不写盘）→ `PUT /kb/wiki/page`。

---

## 5. issue.kind 分类（前端勾选逻辑）

优先读 **`GET /kb/wiki/govern/options`** 的 `scriptFixableKinds` / `aiFixableKinds`；离线兜底用下表。

| 分类 | kind 列表 | 修复方式 |
|------|-----------|----------|
| **脚本** | `missing_dates`, `slug_mismatch`, `missing_source` | `script-fix` |
| **AI** | `broken_link`, `bad_type`, `missing_title`, `orphan`, `missing_concept`, `outdated`, `asym_related`, `near_dup`, `dup_content` | `ai-batch-fix` |
| **仅人工** | `dup_slug` | `merge-hint` 或跳转 `/knowledge/wiki/edit?slug=` |

> `near_dup` / `dup_content` 可走 **AI 修复** 或 **merge-hint**（复制 Cursor 指令手动合并）。

**Lint 完成后默认勾选**：全部「脚本 + AI」可修项；**不勾选** `dup_slug` 与 `level=info` 项（可选：info 默认折叠）。

建议 TypeScript 工具函数：

```typescript
const MANUAL_ONLY = new Set(['dup_slug'])

export function isScriptFixable(kind: string, scriptKinds: string[]) {
  return scriptKinds.includes(kind)
}

export function isAiFixable(kind: string, aiKinds: string[]) {
  return aiKinds.includes(kind)
}

export function isSelectableForBatch(issue: KbWikiLintIssue, scriptKinds: string[], aiKinds: string[]) {
  if (MANUAL_ONLY.has(issue.kind)) return false
  return isScriptFixable(issue.kind, scriptKinds) || isAiFixable(issue.kind, aiKinds)
}

/** 传给修复 API：同一 issue 对象即可，后端按 page+kind 分组 */
export function buildSelectedIssues(
  all: KbWikiLintIssue[],
  selectedKeys: Set<string> // 如 `${page}|${kind}`
) {
  return all.filter(i => selectedKeys.has(`${i.page}|${i.kind}`))
}
```

---

## 6. 请求 / 响应 TypeScript 类型

```typescript
/** §4.6 lint-space */
export interface KbWikiLintIssue {
  level: 'error' | 'warn' | 'info'
  kind: string
  page: string       // = slug，修复目标
  detail?: string
  suggest?: string
}

export interface KbWikiSpaceLintResult {
  spaceCode: string
  wikiDir: string
  stats?: Record<string, number | Record<string, number>>
  issues: KbWikiLintIssue[]
  exitCode: number   // 非 HTTP 失败；0=无阻断
  outputTail?: string
}

/** govern/options */
export interface KbWikiGovernOptions {
  llmAvailable: boolean
  provider?: string
  defaultModel?: string
  models: { id: string; displayName: string }[]
  scriptFixableKinds: string[]
  aiFixableKinds: string[]
  manualOnlyKinds: string[]   // 默认 ['dup_slug']
}

export interface WikiGovernMergeHintItem {
  kind: string
  page: string
  detail?: string
  relatedSlugs?: string[]
  canonicalSlug?: string
  cursorPrompt: string
  manualSteps?: string[]
}

/** script-fix / ai-batch-fix 共用 issue 列表 */
export interface KbWikiGovernFixRequest {
  spaceId: number
  issues: KbWikiLintIssue[]
  dryRun?: boolean   // true=只返回 previewContent，不写盘
}

export interface KbWikiGovernPageResult {
  slug: string
  status: 'ok' | 'skipped' | 'failed'
  kinds?: string[]
  message?: string
  previewContent?: string  // dryRun
}

export interface KbWikiGovernScriptFixResult {
  fixedPages: number
  skippedPages: number
  failedPages: number
  pages: KbWikiGovernPageResult[]
}

export interface KbWikiGovernAiBatchFixResult extends KbWikiGovernScriptFixResult {
  model?: string
}

/** auto-fix */
export interface KbWikiGovernAutoFixRequest {
  spaceId: number
  issues: KbWikiLintIssue[]
  model?: string
  scriptFix?: boolean    // 默认 true
  aiFix?: boolean        // 默认 true
  relintAfter?: boolean  // 默认 true
  strict?: boolean       // relint 时传给 lint-space
  syncAfter?: boolean    // 默认 false
}

export interface KbWikiGovernAutoFixResult {
  issuesBefore: number
  issuesAfter?: number
  scriptFix?: KbWikiGovernScriptFixResult
  aiFix?: KbWikiGovernAiBatchFixResult
  relint?: KbWikiSpaceLintResult
  sync?: { batchNo?: string; success?: boolean; message?: string } // SyncTriggerVo
}
```

---

## 7. API 封装建议（`api/knowledge/kbWikiGovern.ts`）

```typescript
import request from '@/utils/request'

export function lintWikiSpaceApi(data: { spaceId: number; strict?: boolean }) {
  return request.post<MoliResult<KbWikiSpaceLintResult>>('/kb/wiki/lint-space', data)
}

export function getWikiGovernOptionsApi() {
  return request.get<MoliResult<KbWikiGovernOptions>>('/kb/wiki/govern/options')
}

export function wikiGovernScriptFixApi(data: KbWikiGovernFixRequest) {
  return request.post<MoliResult<KbWikiGovernScriptFixResult>>('/kb/wiki/govern/script-fix', data)
}

export function wikiGovernAiBatchFixApi(data: KbWikiGovernFixRequest & { model?: string }) {
  return request.post<MoliResult<KbWikiGovernAiBatchFixResult>>('/kb/wiki/govern/ai-batch-fix', data)
}

export function wikiGovernAutoFixApi(data: KbWikiGovernAutoFixRequest) {
  return request.post<MoliResult<KbWikiGovernAutoFixResult>>('/kb/wiki/govern/auto-fix', data)
}

export function wikiGovernMergeHintApi(data: { spaceId: number; issues: KbWikiLintIssue[] }) {
  return request.post<MoliResult<{ items: WikiGovernMergeHintItem[] }>>('/kb/wiki/govern/merge-hint', data)
}
```

---

## 8. 按钮与调用顺序

### 8.1 主流程（推荐）

1. 用户选空间 → 点 **「开始 Lint」** → `lintWikiSpaceApi({ spaceId })`
2. 挂载时或 Lint 前 → `getWikiGovernOptionsApi()`（模型下拉 + kind 列表）
3. Lint 成功 → **默认勾选**全部可批量修复项
4. 用户操作三选一：

| 按钮 | API | 说明 |
|------|-----|------|
| **脚本修复** | `script-fix` | 仅 metadata；秒级；无需 model |
| **AI 修复** | `ai-batch-fix` | 需 `llmAvailable`；传 `model: defaultModel \|\| 用户选择` |
| **一键修复已选** | `auto-fix` | `scriptFix+aiFix+relintAfter: true`；Sync 用 checkbox |

### 8.2 一键修复默认请求体

```json
{
  "spaceId": 900000000000000001,
  "issues": [ /* 当前勾选 */ ],
  "model": "deepseek-chat",
  "scriptFix": true,
  "aiFix": true,
  "relintAfter": true,
  "strict": false,
  "syncAfter": false
}
```

成功后在 UI 展示：

- `issuesBefore` → `issuesAfter`（来自 `relint.issues.length`）
- `scriptFix.fixedPages` / `aiFix.fixedPages` / 失败明细 `pages[].message`
- 若勾选 Sync：`syncAfter: true` 或单独调 `POST /kb/sync/trigger?spaceId=`

### 8.3 LLM 不可用（REG-llm-off）

> **验收用例 ID**：`REG-llm-off` · 详细步骤见 [§13.1](#131-reg-llm-off-llm-关闭时-②-批量修复)。

**数据源**：进入页时 `GET /kb/wiki/govern/options`（`KnowledgeWikiGovernView` → `loadGovernOptions()`，**仅拉一次**；改平台 LLM 配置后需**刷新治理页**）。

**展示位置**：`GovernFixPanel`（② 批量修复）内容区顶部，在「请在上方 Lint 结果中勾选…」**之上**；**不依赖**是否已 Lint、是否勾选条目。

| 条件 | UI |
|------|-----|
| `canEdit` + `optionsLoading=false` + `llmAvailable=false` | 黄色提示条：`kb.llm 未配置，AI 修复不可用` + 可点链接 **平台 LLM 配置**（`kbLlmSettingsRoute()`） |
| `canEdit=false` | 显示 **只读，无法修复**（`readOnlyHint`），**不显示** LLM 黄条 |
| `optionsLoading=true` | 黄条暂不显示（加载完成后按 `llmAvailable` 决定） |

**按钮**（标签不变，仅 `disabled`）：

| 控件 | LLM 关闭时 |
|------|------------|
| **脚本修复** | ✅ 仍可点（有勾选且 kind 可 script 时） |
| **AI 修复**（✨） | 灰掉，文案仍为「AI 修复」 |
| **一键修复** | 灰掉（无 script 可修且 AI 路径不可用时）；仅有 script 目标时仍可点 |
| **模型下拉** | 灰掉 |

**与顶部运维链接区分**：`KbGovernWorkflowLinks` 里的「平台 LLM 配置」是**常驻跳转**，不是禁用态 AI 按钮，也没有「LLM 已关闭」类文案。

**与单篇 Wiki 编辑页区分**：编辑页 AI 协助在侧边栏展示 `knowledge.wikiEdit.aiDisabled`，AI 按钮用 `title` 提示；**治理页 REG-llm-off 只看 ② 黄条 + 上述按钮变灰**。

### 8.4 dup_slug

列表项显示 **「需手动合并」**，提供链接：

`/knowledge/wiki/edit?slug={encodeURIComponent(page)}&issueType=dup_slug`

不进入批量修复 API。

### 8.5 重复页合并（dup_slug / dup_content）

| 按钮 | API |
|------|-----|
| **复制合并指令** | `POST /kb/wiki/govern/merge-hint` |

请求：`{ spaceId, issues: [ /* dup_slug | dup_content | near_dup */ ] }`

响应 `items[]`：

| 字段 | 用途 |
|------|------|
| `cursorPrompt` | 复制到 Cursor Chat |
| `manualSteps` | UI 步骤列表 |
| `relatedSlugs` / `canonicalSlug` | 展示冲突页 |

---

## 9. GovernLintPanel 要点

- 按 `kind` 分组折叠；组头显示 `stats.by_kind[kind]` 或本地 count
- 行 key：`${issue.page}|${issue.kind}|${index}`（同页多 kind 可多行勾选）
- `level=error` 用醒目样式；`info` 可默认折叠
- 展示 `detail` + `suggest`；`page` 可点击跳编辑页

---

## 10. GovernFixPanel 要点

| 控件 | 行为 |
|------|------|
| **LLM 黄条** | `canEdit && !optionsLoading && !llmAvailable` → `knowledge.wikiGovern.llmUnavailable` + `openLlmSettings` 链接 |
| 模型下拉 | `options.models`；默认 `defaultModel`；`disabled` 当 `!llmReady` |
| Sync 勾选 | 映射 `auto-fix.syncAfter` 或修复后单独 trigger |
| 进度 | auto-fix 为**单次 HTTP**（后端串行）；显示 loading + 完成后汇总 |
| 结果表格 | `pages[]`：slug / status / kinds / message |

**代码**：`src/components/knowledge/govern/GovernFixPanel.vue` · `llmReady = llmOptions?.llmAvailable === true`

**移除**（若旧代码存在）：批量 enrich、Cloud Agent、治理页内单独 relint+sync 多步向导（一键已含 relint）。

---

## 11. 错误与边界

| 场景 | HTTP | 前端处理 |
|------|------|----------|
| Lint 脚本失败 | `code≠200` | toast + 展示 `outputTail` |
| Lint 有问题 | `code=200`, `exitCode≠0` | **正常**；仍展示 issues |
| script-fix 单页失败 | `code=200`, `pages[].status=failed` | 汇总失败数，不阻断其它页 |
| ai-batch-fix LLM 未配置 | `code≠200` | 提示配置 `kb.llm` |
| 乐观锁冲突 | write 409 语义 | 本 API 已写盘；失败页提示「文件已被修改，请再 Lint」 |
| issues 为空 | `code≠200` | 修复前校验至少勾选 1 项 |

---

## 12. i18n 键建议（`knowledge.wikiGovern.*`）

| 键 | 中文示例 |
|----|----------|
| `title` | Wiki 治理 |
| `lint.start` | 开始 Lint |
| `lint.stats` | 共 {pages} 页，{errors} 错误，{warnings} 告警 |
| `fix.script` | 脚本修复 |
| `fix.ai` | AI 修复 |
| `fix.auto` | 一键修复已选 |
| `fix.model` | 模型 |
| `fix.syncAfter` | 修复后同步到库 |
| `fix.result` | 已修 {fixed} 页，跳过 {skipped}，失败 {failed} |
| `fix.relint` | 问题数 {before} → {after} |
| `kind.manual` | 需手动处理 |
| `llmUnavailable` | kb.llm 未配置，AI 修复不可用 |
| `openLlmSettings` | 平台 LLM 配置 |
| `fixNoSelection` | 请在上方 Lint 结果中勾选要修复的条目 |
| `readOnlyHint` | 只读，无法修复 |

---

## 13. 验收清单（前端自测）

| 项 | 状态 | 说明 |
|----|------|------|
| Lint：issues 按 kind 分组可勾选 | ✅ | `GovernLintPanel` |
| Lint 后默认勾选 script+AI，不含 `dup_slug` / info | ✅ | `buildDefaultSelectedKeys` |
| **脚本修复** metadata | ✅ | `npm run kb:e2e:script-fix`：`PUT` 植入三 kind → `fixedPages=1` → relint 0（2026-07-11，`KB_BASE=8090`） |
| **AI 修复** 断链等 | ✅ | `scripts/kb-e2e-extended.mjs`：`ai-batch-fix` 写盘 `fixed=1`（GLM `GLM-5.3-Flash` + DB Key） |
| **一键修复** `issuesBefore` → `issuesAfter` | ✅ | `moli-ops-manual`：1→218；含 `relint` 嵌套结果 |
| `syncAfter=true` 后 DB 与文件一致 | ✅ | `auto-fix` 返回 `sync.success=true`；`POST /kb/sync/trigger` 亦通 |
| `llmAvailable=false` 时 AI disabled，脚本可用 | ✅ | 见 **§13.1 REG-llm-off** |
| `dup_slug` 仅手动，不进批量 API | ✅ | manual badge + 编辑页跳转 |
| `slug_mismatch` 走 script 非 manual | ✅ | `kbWikiGovern.ts` + options 兜底 |
| merge-hint 复制指令 | ✅ | `cursorPrompt` + `manualSteps` 完整 |
| merge-hint 展示 manualSteps / 冲突 slug | ✅ | `GovernMergeHintPanel` |
| Fix 结果 `pages[]` 明细表 | ✅ | Fix 面板表格 |
| script-fix 后自动复检 | ✅ | `runScriptFix` → `runRelint(true)` |
| 旁路跳转 Ingest / 健康体检 | ✅ | `KbGovernWorkflowLinks` + 复检后 CTA |
| exitCode≠0 仍返回 issues（W8） | ✅ | `moli-ops-manual`：`exitCode=1`，218 issues |

**联调记录（2026-07-11）**：`enterprise-kb` `PUT /kb/wiki/page` 植入 `missing_source`+`slug_mismatch`+`missing_dates` → `script-fix` `fixedPages=1`（kinds 全修）→ relint 复检 0（`npm run kb:e2e:script-fix`）。**2026-07-10**：`moli-ops-manual` 218 issues；`merge-hint` / `sync` / `auto-fix+syncAfter` 通过。**AI 写盘**：`ai-batch-fix` `fixedPages=1`（`kb:e2e:extended`）。

### 13.1 REG-llm-off（LLM 关闭时 ② 批量修复）

**目的**：运维关闭 `kb.llm`（或平台 LLM 未配置 Key）后，空间编辑者进入 Wiki 治理页应**立即**知晓 AI 批量修复不可用，且仍可走脚本修复。

#### 前置条件

1. 联调环境 `VITE_USE_MOCK_KNOWLEDGE=false`（mock 固定 `llmAvailable: true`，**看不到黄条**）。
2. 后端 `GET /kb/wiki/govern/options` 返回 `llmAvailable: false`（判定一般为 `enabled && apiKey` 均有；仅关开关但 yml 仍有 key 兜底时可能仍为 `true`）。
3. 当前空间 `canEdit=true`（`KbSpaceSelector` 选可编辑空间）。

#### 操作步骤

1. 平台 LLM 页关闭启用，或清空/不配置 API Key；保存后**刷新** Wiki 治理页。
2. 打开 DevTools → Network → 确认 `GET .../kb/wiki/govern/options` 响应 `data.llmAvailable === false`。
3. **无需**点「开始 Lint」、**无需**勾选 issue，直接看 ② 批量修复区域。

#### 预期 UI（全部满足才算通过）

| # | 检查项 | 预期 |
|---|--------|------|
| R1 | 黄条位置 | ② 标题下方；在 `fixNoSelection`（「请在上方 Lint 结果中勾选…」）**上方** |
| R2 | 黄条文案 | `kb.llm 未配置，AI 修复不可用`（en/ja 见 i18n `llmUnavailable`） |
| R3 | 配置链接 | 黄条内 **平台 LLM 配置** 可点，跳转 `system/kb-llm/index`（或 supplement 等价路由） |
| R4 | AI 修复按钮 | 标签仍为「AI 修复」+ ✨ 图标；`disabled`，**无**额外「LLM 已关闭」类按钮文案 |
| R5 | 一键修复 | 无勾选时本就 disabled；有仅-AI 类勾选时 disabled；有 script 类勾选时仍可点 |
| R6 | 模型下拉 | `disabled` |
| R7 | 脚本修复 | Lint 并勾选 script 类 issue 后**仍可点** |
| R8 | 空状态 | 未 Lint 时也应看到 R1–R3（黄条），其下为勾选提示 |

#### 负例 / 易混淆

| 现象 | 原因 |
|------|------|
| 看不到黄条，AI 可点 | `llmAvailable` 仍为 `true`；查后端 enabled + apiKey / yml 兜底 |
| 看不到黄条，显示只读 | 当前空间无编辑权 → `readOnlyHint`，非 REG-llm-off |
| Mock 开发 | `VITE_USE_MOCK_KNOWLEDGE=true` → 永远 `llmAvailable: true` |
| 改 LLM 后 UI 未变 | 未刷新治理页（options 仅 `onMounted` 拉一次） |
| 顶部「平台 LLM 配置」 | `KbGovernWorkflowLinks` 常驻链接，**不能**替代 R1–R3 黄条验收 |

#### 对比：单篇 Wiki 编辑（非本用例）

| 页面 | LLM 关闭 |
|------|----------|
| `KnowledgeWikiEditView` | 侧边栏 `knowledge.wikiEdit.aiDisabled`；AI 按钮 `title` 提示 |
| **Wiki 治理 REG-llm-off** | 仅验 ② `GovernFixPanel` 黄条 + R4–R7 |

#### 实现落点

```text
KnowledgeWikiGovernView.vue  onMounted → loadGovernOptions() → getKbWikiGovernOptionsApi()
GovernFixPanel.vue           v-else-if="!optionsLoading && !llmReady" → 黄条
                             canAi / canAuto / model select → llmReady
```

---

## 14. 前端实现落点（meiling-ui · 2026-06-28）

| 项 | 实际路径 |
|----|----------|
| 页面 | `src/views/knowledge/KnowledgeWikiGovernView.vue` |
| 子组件 | `GovernLintPanel` / `GovernFixPanel` / `GovernRelintBar` |
| 工具 | `src/utils/kbWikiGovern.ts` |
| API | `src/api/knowledge/kbWiki.ts`（`getKbWikiGovernOptionsApi`、`wikiGovern*Api`）；`knowledge.ts` re-export |
| 未接入 | ~~`GovernSyncPanel.vue`~~ | **已挂载**（④ Sync 入库，复检通过后可用） |

### 14.1 与本文档的差异

1. **§2 结构**：除 ① Lint、② Fix 外，已实现 **③ 复检**（`GovernRelintBar`，Lint 前亦展示占位）。§10 写「移除单独 relint 向导」指不要多步向导；**手动复检按钮仍保留**。
2. **issue 行 key**：实现为 `` `${page}::${kind}::${detail}` ``（非文档 §5 示例的 `` `${page}|${kind}` ``），与后端 issue 列表一致即可。
3. **单独 script/AI 修复**：成功后 **不**自动 relint，toast 提示用户点 ③ 或再 Lint；仅 **一键修复** 带 `relintAfter:true`。
4. **enrich 批量**：已从治理页移除；`enrichKbWikiApi` 仅在 Wiki 编辑页使用。

---

## 15. 需后端确认（Wiki 治理）

> 下列 **P1–P3 已实现**（见总览 [§7.4](knowledge-workbench-frontend.md#74-前端实现优先级后端排期--2026-06-28)）。Swagger 联调：B3/B5/B6。

| # | 问题 | 状态 |
|---|------|------|
| W1 | `govern/options` kind 与 lint.py 一致 | ✅ 前端以 options 为准 + 图例 |
| W2 | merge-hint 字段完整 | ✅ 弹层展示；Swagger 验 B5 |
| W3 | auto-fix `issuesAfter` = relint | ✅ 摘要展示；Swagger 验 B6 |
| W4 | Sync 对象字段 | ✅ `KbSyncTrigger` |
| W5 | 单独 script/ai 后是否 relint | ✅ script 后自动 relint |
| W6 | dryRun UI | ⏸ 不做 |
| W7 | T16f | ✅ 联调验收（2026-07-10） |
| W8 | exitCode≠0 仍返回 issues | ✅ `moli-ops-manual` exitCode=1 + 218 issues |

---

## 16. 相关文件（后端已实现，供联调对照）

| 路径 | 说明 |
|------|------|
| `KbWikiController.java` | `/govern/script-fix`, `/ai-batch-fix`, `/auto-fix` |
| `KbWikiGovernServiceImpl.java` | 编排逻辑 |
| `KbWikiFrontmatterFixUtil.java` | 脚本修复规则 |
| `WikiGovernKindUtil.java` | kind 分类 |
| `kb/tools/lint.py` | issue.kind 定义 |

---

## 17. 变更记录

| 日期 | 说明 |
|------|------|
| 2026-07-12 | 新增 **§13.1 REG-llm-off**；§8.3 / §10 / §12 对齐 `GovernFixPanel` 黄条与按钮 disabled 实现 |
| 2026-07-10 | T16f 后端联调验收：lint/fix/merge-hint/sync/auto-fix+syncAfter |
| 2026-06-28 | 代码审计：§13 验收改状态表；新增 §14 落点、§15 后端确认 |
| 2026-06-28 | 对齐总览；补 manualOnlyKinds、merge-hint 类型、代码落点 |
| 2026-06-27 | T16e：新增 script-fix / ai-batch-fix / auto-fix；治理页不再推荐 enrich 批量 |

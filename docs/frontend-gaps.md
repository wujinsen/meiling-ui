# meiling-ui 前端缺口清单

> 更新：2026-07-15 · 与 **monorepo** `frontend-backend-dependencies` / 走查稿 **互相同步**。  
> **最近交付摘要**：[recent-feature-updates.md](recent-feature-updates.md)（Ingest Tab3 UI · P3 KB · W1–W10 · SSO-MENU-1）。  
> **给后端**：monorepo [frontend-backend-dependencies.md](../../moli-project-distribute/docs/api/frontend-backend-dependencies.md) · 本仓 [api/frontend-backend-dependencies.md](api/frontend-backend-dependencies.md) §7。  
> **运营关联服务器**（列表 + 新增/编辑弹窗）前端已完成，依赖后端 §15.1 契约。  
> **SVR-25 / SVR-28 / SVR-26b** · **S-VO** · **DC-2** 前端已落地（见 §1.1）。

---

## 1. 运营管理（`operation_*`）

### 1.1 已完成（SVR-25 / SVR-28 / SVR-26b）

| 任务 ID | 前端落点 | 说明 |
|---------|----------|------|
| **SVR-25b** | `OperationTopologyGraphView` · `operation/topology/index` | ECharts 力导向全图；环境/角色/标签筛选 |
| **SVR-25c** | 菜单 407 · `docs/sql/28_operation_topology_menu.sql` | supplement 路由已注册；DB 执行 SQL 后重新登录 |
| **SVR-25d** | `RelationDrawer` | `deployRunning` · `PortMatchBadge` · `recentTasks` → `DeployTaskDrawer` |
| **SVR-26b** | `OperationProjectComponentLinksModal` | 项目行「组件依赖」· `GET/PUT .../component-links` |
| **SVR-28c** | `OperationRelationChips` · `RelationDrawer` | 服务器/项目/组件三管理页关联列 + URL 反向过滤 chip |
| **SVR-28d** | `ServerManageView` | 旧拓扑弹窗已移除；`OperationServerRelationLinksModal` 编辑关联 |
| **SVR-28e** | `OperationEntityLink` · `OperationRelationDrawerHost` | 部署中心 · 任务历史 · 端口审计 · 平台同环境抽屉 |
| **SVR-28f** | `OperationTopologyGraphView` | 实体搜索分组下拉 · `?focus=s-{id}` 深链高亮 |
| **S-VO** | 三管理页 · `operationServerLinks.ts` | `toVo()` `*Count`；去掉列表 links 水合（2026-07-13） |
| **DC-2** | `DeployCenterView` · `useDeployBatchTasks` | 项目优先 + 多服务器批量扇出（2026-07-13） |
| **W7–W10** | `operation.ts` · `DeployCenterView` · `DeployTaskDrawer` | server create 返回 id · 多机 deploy batch API · 任务取消（2026-07-13） |
| **W1–W10 走查** | `npm run op:walkthrough` · 部署中心/任务历史 | ✅ **联合走查通过**（2026-07-13） |

契约与验收：[api/operation-frontend.md](api/operation-frontend.md) §10 · §16。  
**给后端**：[api/operation-frontend-handoff.md](api/operation-frontend-handoff.md) · **[test/operation-w1-w10-walkthrough.md](test/operation-w1-w10-walkthrough.md)**（W1–W10 走查稿 · ✅）。

### 1.2 剩余（非新代码）

| 类型 | 项 | 负责方 | 文档 |
|------|-----|--------|------|
| DBA | 菜单 407 SQL（老库未执行时 supplement 路由兜底） | DBA | `docs/sql/28_operation_topology_menu.sql` |

~~**W1–W10** 浏览器走查~~ → ✅ **2026-07-13**（见 [operation-w1-w10-walkthrough.md](test/operation-w1-w10-walkthrough.md) §5 · §5.1）。

~~create serverIds / links 同步~~ → **后端 ✅**（2026-07-13）。详见 [operation-frontend-handoff.md](api/operation-frontend-handoff.md) §4。

### 1.3 可选增强

| 任务 ID | 优先级 | 前端落点 | 说明 | 参考 |
|---------|--------|----------|------|------|
| **DC-3** | P2 | `DeployCenterView.vue` · `OperationServerMultiPickModal.vue` | ✅ 追加台账服务器（2026-07-13） | [deploy-center-project-first.md](design/deploy-center-project-first.md) §5 |
| **DC-4** | P3 | `TaskHistoryView.vue` | ✅ 平铺/按项目分组 · `listTaskGroupsApi` | ✅ 2026-07-13 |
| **S-ERR-1** | P2 | `operationErrors.ts` | ✅ 10101–10109 Toast（2026-07-13） | [operation-frontend.md](api/operation-frontend.md) §3.6 |
| **S-DEPLOY-1** | P2 | `operationPort.ts` | ✅ order/bi 映射（2026-07-13） | handoff §4.2 |
| ~~**DC-BE-1**~~ | — | — | ✅ 由 `POST /deploy/batch/task`（`b4ac176a` + W9）覆盖 | — |

设计文档（镜像 distribute）：[`design/server-topology-visualization.md`](design/server-topology-visualization.md) · [`design/operation-relations-navigation.md`](design/operation-relations-navigation.md)

详见 [api/operation-frontend.md](api/operation-frontend.md) §0 · §15 · §15.1。

---

## 2. 知识库运维（`knowledge` / `kb:*`）

### 2.1 点验（代码已有）

| 任务 ID | 优先级 | 项 | 前端动作 | 阻塞 |
|---------|--------|-----|----------|------|
| **KB-O4** | **P0** | Sync 失败行 UI | ✅ 着色 + 展开 +「仅显示失败」 | ✅ 2026-07-13 `kb:prd` **P0-O4** |
| **KB-BROWSE-1** | **P0** | 浏览体裁/分类多选 facet | ✅ 已接入 | ✅ 2026-07-13 **P0-browse-v3** |
| **KB-GOV-LLM** | **P1** | 治理页 LLM 关闭态 | ✅ `GovernFixPanel` 禁用态 | ✅ 2026-07-13 **REG-llm-off**（merge 探针） |
| **KB-LLM-DB** | **P1** | 平台 LLM Key 入库 / 清 DB | UI 已有 | ✅ 2026-07-13 `encryptionReady=true` |
| **KB-LLM-MODEL** | **P2** | 配置页 vs 问答页模型名 | ✅ 问答页叠加平台 GET；保存后 `kb-platform-llm-updated` | 需 **重启 knowledge-server**（`resolveEffective` 以 DB model 覆盖 yaml） |
| **KB-LINT-SCAN** | **P2** | `GET /kb/lint/scan/status` | ✅ 8090 已部署；404 降级 | ✅ 2026-07-13 **P0-O9** · O5–O8 |

### 2.2 P3 增强（2026-07-13 · 前后端 ✅）

| 任务 ID | 优先级 | 前端落点 | 说明 | 阻塞 |
|---------|--------|----------|------|------|
| **KB-LINT-1/2** | P3 | `kbLint.ts` · `KbLintIssuesPanel.vue` | ✅ 服务端分页信任；裸数组仅 mock/降级路径客户端 slice | ✅ 2026-07-13 |
| **KBOPS-2** | P3 | `KnowledgeOpsDashboardView.vue` | ✅ 进页先露卡片；D6 peek 等 dashboard；D7 后台自动检测 + 15s 倒计时 | ✅ 2026-09-02 |

详见 [api/knowledge-ops-frontend.md](api/knowledge-ops-frontend.md) §8 · [product/knowledge-ops-prd.md](product/knowledge-ops-prd.md) · [api/p3-optional-backend-handoff.md](api/p3-optional-backend-handoff.md) §2–§3。

### 2.3 运维剩余（非前后端代码）

| 项 | 负责方 | 说明 |
|----|--------|------|
| **`kb_llm_call_log`** | DBA | 共享/生产 MySQL 执行 monorepo [`18_kb_llm_call_log.sql`](../../moli-project-distribute/docs/sql/18_kb_llm_call_log.sql)；缺表时 dashboard 500 → 前端 legacy 降级 |
| **共享环境部署** | 运维 | 8888 `b4ac176a` / `755abd43`；8090 `38570430` — install + 重启 jar |

---

## 3. SSO / 系统门户

| 任务 ID | 优先级 | 项 | 前端动作 | 阻塞 |
|---------|--------|-----|----------|------|
| **SSO-REG** | — | 系统注册 `SystemManageView` | ✅ 已完成 | — |
| **SSO-MENU-1** | **P2** | 按系统隔离菜单 | ✅ **已交付 + 走查通过**（2026-07-13） | [走查](test/sso-menu-frontend-walkthrough.md) · distribute [设计](../../moli-project-distribute/docs/design/sso-menu-system-isolation.md) |

见 [sso-frontend-dev-guide.md](sso-frontend-dev-guide.md) · [per-system-menu-isolation.md](per-system-menu-isolation.md) · 走查 [sso-menu-frontend-walkthrough.md](test/sso-menu-frontend-walkthrough.md)。

---

## 4. 其它 / 技术债

| 任务 ID | 项 | 前端动作 | 优先级 |
|---------|-----|----------|--------|
| **DEBT-KB-API** | `knowledge.ts` Sync 等未拆文件 | 可拆 `kbSync.ts`，非功能缺口 | P3 |
| **DEBT-MENU** | 动态菜单 `PlaceholderView` | 新菜单注册 `viewRegistry` 时替换 | 按需 |

---

## 5. 建议执行顺序

### 5.1 点验（优先）

1. ~~**运营** S-VO W1–W10~~ ✅ 2026-07-13
2. ~~**KB** `npm run kb:prd`~~ ✅ 2026-07-13（**17/17** 全通过）
3. ~~**KB** KB-LLM-DB · KB-LINT-SCAN~~ ✅ 2026-07-13（`REG-llm-on` · `P0-O9` · O5–O8）

### 5.2 可选增强（有空再做）

| 顺序 | 任务 ID | 模块 | 状态 |
|------|---------|------|------|
| — | **DC-3** · **S-ERR-1** · **S-DEPLOY-1** | 运营 | ✅ 2026-07-13 |
| — | ~~**DC-4**~~ · ~~**KBOPS-2**~~ · ~~**KB-LINT-1/2**~~ | P3 可选 | ✅ 2026-07-13 |
| — | **SSO-MENU-1** | 按系统隔离菜单 | ✅ **已交付 + 走查通过**（2026-07-13） |

**运营主功能**：SVR-25/28/26b · S-VO · DC-2/3 · **W7–W10** · **W1–W10 走查** ✅（2026-07-13）。

### 5.3 需后端配合（转发清单）

详见 **[frontend-backend-dependencies.md](api/frontend-backend-dependencies.md)** §2 · §7 · **§8.4 后端回复** · 走查 **[operation-w1-w10-walkthrough.md](test/operation-w1-w10-walkthrough.md)**。

| 类型 | 任务 ID |
|------|---------|
| **点验**（无新 API） | ~~全部~~ ✅ 2026-07-13（含 **REG-llm-off** · O4 样本已清理/历史日志可验） |
| **P3 可选** | ~~**DC-4**~~ · ~~**KBOPS-2**~~ · ~~**KB-LINT-1/2**~~ ✅ 2026-07-13 |
| ~~**DC-BE-1**~~ | ✅ 由 `batch/task` 覆盖 |
| **纯前端** | ~~DC-3、S-ERR-1、S-DEPLOY-1~~ ✅ 2026-07-13 |

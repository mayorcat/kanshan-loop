# 技术设计：001-golden-path

> 本文件承载技术选择，规格文件（`openspec/specs/**`）不得出现这些内容。

## 架构

```text
Tauri 单实例
 ├─ Rust 核心（唯一状态所有者）
 │   ├─ 任务状态机 / 授权 / 事件序号
 │   ├─ SQLite（会话、记忆、圆桌缓存、经验卡）
 │   ├─ 模型网关客户端（持有短期凭证）
 │   └─ Blender 连接器宿主（本机 127.0.0.1）
 └─ Webview（角色窗口 / 轻聊气泡 / 深度工作台）
     └─ 只渲染，不持有密钥，不直接调用系统能力
```

- 三个界面是同一实例的视图，关闭任一视图不得创建、取消或重复执行任务。
- 状态持久化后广播到各视图；重启先对账真实进程与文件状态，再恢复 UI。

## 前端能力边界

- `invoke` 按窗口 capability 白名单开放，参数做 Schema 校验，携带 `task_id` / `approval_id`。
- 禁用原始 HTML 渲染；CSP 严格；外链协议白名单。
- 模型输出、模块文本、网页来源统一按不可信文本处理。

## 数据（SQLite）

| 表 | 要点 |
|---|---|
| `sessions` | 会话；轻聊与深度任务共享 `session_id` |
| `tasks` | `task_id`、`attempt_id`、状态、模块版本快照 |
| `operations` | `operation_id`、PREPARED/EXECUTING/DONE/UNDO_DONE，用于写操作幂等 |
| `memory_items` | 作用域（project/module/global）、来源任务、确认时间、修改痕迹 |
| `tables` / `seats` / `cards` | 圆桌、席位、经验卡；席位不得存工具与权限 |
| `consensus` / `disagreements` | 共识需 ≥2 席位；分歧只存立场与条件 |

## 任务状态机

`DRAFT → PREFLIGHT → QUEUED → RUNNING → (WAITING_APPROVAL ↔ RUNNING) → SUCCEEDED | FAILED | CANCELLING → CANCELLED | INTERRUPTED`

`DRAFT` 表示尚未预检的用户意图，`QUEUED` 表示已通过预检、等待执行；两者不得复用为同一状态。完整约束见 `docs/06-开发实施规范.md` 第四节。

- 取消先进 `CANCELLING`，确认子进程与工具停止后才可 `CANCELLED`。
- 副作用未知时进 `INTERRUPTED`，标注“实际状态未知”。
- 事件按 `task_id + attempt_id + sequence` 排序去重；终态忽略迟到事件。

## 首响实现

- 0—300ms：本地状态切换 + 预置短句库（不调用模型）。
- 300ms 后：模型流式返回，首 token 到达即切换表达态。
- 3 秒无 token：显示解释性短句与取消入口。

## Blender 连接器协议

- 仅 `127.0.0.1`；用户在 Blender 界面确认一次性配对码后换取每会话随机令牌。
- 令牌不入模块包、日志与模型上下文；校验 `Origin`，拒绝非本机来源。
- 方法白名单：`get_scene_summary`、`preview_duplicate_linear`、`apply_duplicate_linear`、`apply_undo_duplicate`。
- 参数为结构化 JSON（对象用不透明 ID），插件侧禁止 `exec`/`eval`/通用 `bpy` 转发。
- 写请求绑定 `operation_id` + 预览摘要 + 短有效期；执行前后各取场景指纹。

## 凭证与费用

- 模型 Key、知乎凭证只存在 Rust 侧安全存储或服务端网关，前端不可见。
- 网关仅代理模型与检索，不执行本地工具、不保存项目记忆。
- 演示额度：短期凭证、频率限制、每日预算；耗尽即停止新请求，不静默切换计费模型。

## 失败与降级

| 失败 | 处理 |
|---|---|
| 模型不可用 | 明确报错，允许一次手动重试，不自动换计费模型 |
| 场景指纹变化 | 停止写入，要求重新预览 |
| 恢复条件不满足 | 转手动恢复说明，不显示“一键撤销” |
| 检索来源不足 | 降级为概述并标注，不生成对抗观点 |

## 未决

- 知乎字段（作者/时间/正文）是否可得 → 决定经验卡能否达五要素。
- 300ms 在低配 Windows 的可达性 → 不可达则调到 500ms 并同步改规格。

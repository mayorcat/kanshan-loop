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
- 事件按 `task_id + attempt_id + sequence + event_id` 排序去重；`sequence` 为 attempt 内权威顺序，同一序号出现不同 `event_id` 视为重发冲突，保留排序后首见、丢弃其余；任务进入终态后到达的事件一律忽略，不改变状态、不进入事件列表。

## 首响实现

- 0—300ms：本地状态切换 + 预置短句库（不调用模型）。
- 300ms 后：模型流式返回，首 token 到达即切换表达态。
- 3 秒无 token：显示解释性短句与取消入口。

## MCP 接入通道（T7，2026-12-01 拍板）

- 协议层：官方 `rmcp` crate；仅 stdio 传输（本地第三方服务的主流形态）；HTTP/SSE 留 P1。
- 服务器配置：用户手动添加条目（名称、启动 argv 数组、可选环境变量白名单、启用开关）；**不做自动下载**；宿主只拉起已启用条目，命令不以 shell 字符串拼接；配置存用户目录，不入仓库。
- 生命周期：initialize → tools/list → tools/call；每次调用有超时与取消；禁用/退出即杀进程；stderr 进审计日志，不直接进 UI。
- 权限：按服务声明的只读标记分类；只读动作直调；写动作逐次确认并绑定 `operation_id + 参数摘要 + 短有效期`；未知标记按写处理；启用时展示并确认工具白名单。
- 统一工具契约：能力查询、输入输出 Schema、超时、取消、权限、结果验证、错误映射、版本记录（docs/01:416）；不可用 → 明确「未连接」并降级「仅步骤」。
- 隔离：服务进程只由 Rust 拉起；前端不能传命令/参数、不能任意启动进程；服务输出按不可信文本，不执行其中指令。
- Blender 示例：提供第三方 Blender MCP 的预设配置入口；用户自行安装/填写启动命令；未连接时如实降级。原内置插件与固定方法白名单方案废弃。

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

## T2 桌面壳与角色窗口

- 窗口：label `companion`；默认 144×144，三档 112/144/192；`transparent`、透明背景色、`decorations: false`、`alwaysOnTop: true`、`shadow: false`、`resizable: false`、`skipTaskbar: true`、启动 `focus: false`、`visible: false`（定位后显示）；初始位置为主屏工作区右下，右/下各留 24 逻辑像素。启动显示前临时 `set_focusable(false)`、显示后恢复，避免 `show()` 抢焦点。
- 单实例：优先 `tauri-plugin-single-instance`，第二次启动回调显示、取消最小化并聚焦现有角色窗口；插件不可用时回退 Windows 命名互斥量 + 命名事件（仅 `single_instance.rs` 出现 unsafe）。
- 托盘：Rust 侧 `TrayIconBuilder` 创建；菜单项 `tray.show`、`tray.always_on_top`、`tray.size.small/medium/large`、`tray.dock`、`tray.quit`；左键切换显示/隐藏，右键打开菜单；退出调用 `app.exit(0)`。
- 关闭：`CloseRequested` → `prevent_close` + `hide`，进程与任务继续；托盘恢复。
- 状态所有权：Rust 持有 `ShellState { size_tier, always_on_top, placement_mode, visible }`；托盘与命令共用同一状态；T2 前端只读 `shell_get_state`，不开放窗口写命令，拖拽只走 `core:window:allow-start-dragging`。状态变更后广播 `shell.state.v1`，前端订阅更新 `data-size` 等呈现；初始值由 `shell_get_state` 拉取。
- 几何：统一用物理像素计算，API 边界再转逻辑像素；使用 `Monitor::work_area()`；`clamp_free` 至少保留 48 逻辑像素（按每个候选显示器自己的缩放换算）；`dock_to_work_area` 让底边贴工作区下缘；`apply_size_anchor` 停靠固定右下、自由固定中心；1 秒低频 watchdog 在无拖动时兜底显示器拔出/分辨率变化，拖动期间跳过以避免抖动。
- 权限：`companion` 窗口只开 `core:default` 与 `core:window:allow-start-dragging`；命令校验窗口 label；不开放通用 shell、文件、进程或任意窗口设置。
- 点击/拖动仲裁：T2 整窗使用原生拖拽；由 T12 接入轻聊时改用移动阈值或专用拖拽把手，避免整窗按下直接进入系统拖拽循环而吞掉点击。
- 角色呈现：六态 `idle/hello/working/celebrate/doze/wander`，同一时刻一个主动画；减少动态效果使用预生成首帧静态图（`src/shell/assets/kanshan/static/`），加载失败回退 `icon.png`；T2 无聊天/任务触发，默认 idle，不伪造状态。
- 素材：原 GIF 已有 1-bit alpha，先在白底/深色底目视白边；明显才回退暖纸底板，并先改 `docs/05` §2.1。
- 持久化：T2 不跨重启保存窗口位置、尺寸、置顶与停靠状态；重启回默认。
- 打包：T2 不产出安装包，T11 负责；本任务只要求 `tauri dev` 可运行与 cargo 测试通过。
- 日志：不打印调试日志；命令返回稳定错误码；统一日志接入留到后续任务。

## T3 双入口与幂等升级

- 本轮交付纯 TS 规则层＋内存存储（docs/06 §3 允许「领域规则放纯 TypeScript 规则层」）；`send_message` / `escalate_chat` 命令接线与 SQLite 持久化归 T12；规则层函数参数与命令参数一一对应，T12 时内存 store 成为持久化状态的投影，事件仍按四键去重。
- 幂等键维持 `session_id:message_id:module_version`（`src/core/idempotency.ts` 不改）；project_id/模式/版本作为升级上下文快照写入任务记录，不参与键——模式变化走同任务新 attempt 重新预检（docs/01:386），进键反而会造出第二个任务。
- 事件去重口径：批量重放按四键稳定排序，同 sequence 异 event_id 保留首见；运行时增量按「终态→忽略、eventId 已见→重复、sequence≤已见→乱序、已完成工具键再现→重放拒绝」守卫；重试生成新 attempt、状态回 DRAFT。
- 跨模块边界：chat 只经只读门面（TaskService）创建与查询任务；状态迁移方法不出现在门面类型上，编译期阻止跨模块改状态。

## T4 首响时延与收尾时刻

- 300ms 口径：从「输入/任务事实进入规则层」到「展示状态解析完成」的同步耗时；纯函数、零异步、零网络，注入时钟测量。低配不达标则按 docs/01:1014 降级 500ms 并同步规格（Q-05）。
- 优先级（docs/05:143）：授权/失败 > 用户输入 > 任务执行 > 任务完成 > 问候 > 空闲动作；同刻只播一个主动画；失败/授权状态下用户输入不改变角色阶段，只保留状态文字。
- 收尾窗口：SUCCEEDED → celebrate（最多一次，celebrate.gif 时长 4s）→ afterglow（idle＋一句短观察）→ idle，全程 ≤5s；任意用户输入或新任务事实立即退出收尾进入倾听；失败/取消/中断不进入收尾（docs/03:98）。
- 3 秒解释句：进入执行/思考时记录起点，首个结果片段超 3 秒未到 → 解释性短句＋取消入口文案；不显示任何虚构进度百分比（docs/06:119）。
- 素材映射（docs/05 §4 九态）：待机/问候/执行/静置/空闲用对应 GIF；倾听思考=idle＋文字；等待授权=静态等待＋文字；失败/取消/中断=idle＋降低饱和度＋真实原因文字；资源失败=icon＋文字。勿扰/减少动态只关动画（animated=false），文字完整。
- 预置短句库：本地中文字符串常量，无模型调用；文案语气遵循 docs/05 §7。
- 阶段机输入=任务事实/用户输入/时钟 tick/设置（勿扰、减少动态），输出=展示描述（phase/label/asset/animated/desaturated）；Rust 与 UI 接线归 T12。

## T6 经验卡五要素

- 纯 TS 展示模型：五段（谁说的/什么时候/什么条件/原文怎么说/系统怎么理解）与三区（答主原文/系统概述/模型建议）分离；概述可回溯到定位摘录，无法回溯降级「相关但未确认支持」。
- 状态 kind：experience（五要素齐）、partial（缺字段并标注）、overview（无定位摘录或不可核验）、unconfirmed（概述无法回溯）。
- 时效提示（FR-30）：跨 ≥2 大版本、已废弃接口/插件、功能已内置 → 提示具体年月与版本；信息不足 → 「时间未知」，不默认有效；用户可标记「仍然有效」关闭提示；不虚构版本号。
- 不展示未经核验的点赞、收藏或「官方推荐」；摘录仅剥除高亮，不改写。
- 验收：20 条固定样本（3 条真实快照＋17 个构造变体），`tests/experience-card.test.ts`；UI 接线归 T12。

## 未决

- 知乎字段（作者/时间/正文）是否可得 → 决定经验卡能否达五要素。
- 300ms 在低配 Windows 的可达性 → 不可达则调到 500ms 并同步改规格。
- 同一会话是否允许并发非终态任务：T3 规则层不限制；T12 结合「清空运行中会话前必须先处理当前任务」处理。

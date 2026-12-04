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
- T7 模块：`config.rs`（配置与固定用户文件）、`host.rs`（rmcp 生命周期）、`approval.rs`（写操作预览/一次性确认）、`contract.rs`（DTO/错误码）、`tests/`（Node mock stdio 服务）。前端只能传 server_id/tool_id/工具参数/授权信息，不能传进程命令或 argv。
- 启用流程：默认未启用；显式启用后 initialize/tools/list，展示真实服务身份/版本、工具清单与输入输出声明；用户选择允许的工具白名单，未知工具拒绝。只读直调；写操作预览绑定 operation_id、参数键/类型、影响提示与 60 秒有效期，不写参数值，一次性消费，参数变化/过期/重放均拒绝。
- 动态清单：自定义 rmcp `ClientHandler` 接收 `tools/list_changed` 后只设置失效标记；宿主 fail-closed 断连并要求重新启用，不继续使用旧只读身份，也不自动信任刷新结果。
- 生命周期：启动阶段同样受超时约束；每个服务独立生命周期锁，一个服务启动无响应不阻塞其他服务启停。调用克隆 peer 后释放运行锁；禁用先移除连接并关闭，因而可取消在途调用。每次连接有 generation，写授权绑定 generation，断连/清单变化时清空该服务旧授权；成功结果提交前校验 connection 仍有效。迟到的故障清理不能误删重新启用的新连接。失效或空闲退出的服务可通过 `enable` 重建，不能只返回成功。无调用期间通过连接关闭状态判定空闲退出，状态查询不再显示旧工具数。
- 子进程：`env_clear` 后仅注入 PATH/SystemRoot/PATHEXT 等最小系统变量与配置显式环境；stderr 在审计接入前丢弃，不继承宿主输出。启动命令仍是 argv 数组，不经 shell。
- 调用默认 10 秒超时；禁用、超时、崩溃清理进程；写操作发出后超时/断连返回 `OUTCOME_UNKNOWN`，禁止自动重试。只读结果 DTO 含服务、工具与获取时间；输出按不可信文本/结构化数据展示，不执行其中指令。审计只记录服务/工具/结果/错误码，不记录凭证、完整敏感参数或本机路径。
- 已知未决：工具清单分页、配置原子写入、过期 ticket 主动回收属于后续加固项，不阻塞本次安全修复；`inputSchema` 原样暴露并做顶层 object/required/type/additionalProperties 校验，完整嵌套 JSON Schema 校验需另行获批依赖后再做。成功与失败调用只记录服务/工具/结果码，不记录参数值或原始 payload。
- 新增直接依赖（用户已批准）：`rmcp = 3.12.0`、`tokio`（异步运行时）、`sha2`（参数摘要）、`tracing`（结构化日志）。mock 验收用 Node 标准库，不下载真实第三方 MCP；Blender 预设仅作配置示例，未连接时降级「仅步骤」。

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
- 状态所有权：Rust 持有 `ShellState { size_tier, always_on_top, placement_mode, visible }`；托盘与命令共用同一状态；T2 前端只读 `shell_get_state`，不开放窗口写命令，拖拽只走 `core:window:allow-start-dragging`。状态变更后广播 `shell-state-v1`，前端订阅更新 `data-size` 等呈现；初始值由 `shell_get_state` 拉取。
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

## T5 圆桌数据与详情页

- 本轮交付纯 TS 内存仓库与九区块详情页视图模型（`src/roundtable/`、`src/data/schema.ts`），不接 React 窗口、SQLite 或 Rust；持久化与真实窗口归 T12。
- 清单结构：一位桌主、1—8 个席位、共识、分歧、能力、编辑记录；席位只承载来源、经验卡与适用条件。外部输入按 unknown 校验，错误带稳定错误码与字段路径。
- 席位来源：用户指定回答/文章链接（user-url）、搜索候选（live）或人工核对快照（snapshot）。用户可把来源加入新席位或已有席位；同一答主优先合并，每条席位至少一条可核验来源，整桌至少 3 条，不足先存为提示。
- 个人笔记：允许用户补充自己的理解，标为「我的笔记」；不计入可核验来源数，不冒充答主原文。
- 校验：席位出现工具、权限或能力字段整包拒绝；重复席位 ID/范围、桌主缺失、席位越界同样拒绝。单席支持的共识不进入共识区并产生警告；分歧只保存立场与条件，不保存裁决。
- 详情页固定九区块：头部、数据条、桌主条、讨论范围、共识区、分歧区、席位列表、能力与权限、编辑记录。首屏摘要必须包含「N 位答主，1 张桌子，M 处仍有分歧」；无分歧显示「这桌暂无分歧」。
- 权限：收藏不改变任何权限；启用仅接受正式圆桌且只授予桌主已声明能力的子集，逐项授予，可单独拒绝；提示启用返回 `NOT_ROUNDTABLE`，内容降为提示时清空旧授权。AI 起草圆桌标「AI 起草，未经确认」，确认前不可收藏或启用；覆盖写入不能直接完成确认，进入草稿时清除收藏与授权。
- 来源计数按 `answer_ref` 去重，多卡同一回答不重复凑数；席位子树内任何位置出现工具、权限或能力字段均整包拒绝；授权结果与内部存储不得共享可变数组。
- AI 文案：答主原文、AI 整理、模型建议分区显示并明确标注；个人笔记独立标注。无下载量、评分或虚构参与人数；实践只用本地结构化记录，少于 5 条只显示条数、不显示比例。
- 单篇文章：只生成可收藏、可反馈的「提示」，不硬凑圆桌；后续补足至少 3 条可核验来源后，再由用户确认是否建桌。「我试过 / 写经验 / 回答草稿编辑与导出」由 T13 承接。
- 验收：`tests/roundtable.test.ts` 覆盖合法读写、席位越权、单席共识、分歧数、收藏/启用、草稿限制、席位独立更新、快照日期、实践样本不足与禁止伪造数据；`pnpm test -- roundtable` 后全量 `pnpm gate`。

## T6 经验卡五要素

- 纯 TS 展示模型：五段（谁说的/什么时候/什么条件/原文怎么说/系统怎么理解）与三区（答主原文/系统概述/模型建议）分离；概述可回溯到定位摘录，无法回溯降级「相关但未确认支持」。
- 状态 kind：experience（五要素齐）、partial（缺字段并标注）、overview（无定位摘录或不可核验）、unconfirmed（概述无法回溯）。
- 时效提示（FR-30）：跨 ≥2 大版本、已废弃接口/插件、功能已内置 → 提示具体年月与版本；信息不足 → 「时间未知」，不默认有效；用户可标记「仍然有效」关闭提示；不虚构版本号。
- 不展示未经核验的点赞、收藏或「官方推荐」；摘录仅剥除高亮，不改写。
- 验收：20 条固定样本（3 条真实快照＋17 个构造变体），`tests/experience-card.test.ts`；UI 接线归 T12。

## T8 记忆

- 纯 TS 规则层：`src/memory/types.ts` 定义候选、已确认记忆、引用、修改痕迹和快照；`extract.ts` 只从上游结构化事实生成候选并做敏感/长度/作用域校验；`store.ts` 维护 pending、已确认项、拒绝指纹与会话忽略集合，注入 `clock`。
- 作用域：`global/project/module`；项目记忆必须带 `projectId`，方法记忆必须带 `ownerModule`，召回只返回当前上下文可见项。结果按关键词命中与文本子串计分，最多 5 条，每条带来源会话与确认时间。
- 确认前不覆盖旧记忆；同 key 新事实生成 update 候选，确认后写入旧版本历史。拒绝保存指纹，避免重复询问。会话忽略只影响当前会话。
- 快照只含已确认项与拒绝指纹，不含 pending 与敏感原文；`createMemoryStore({ snapshot })` 用于规则层测试和 T12 落库投影。真实两进程重启、SQLite、导出、90 天遗忘建议归 T12。
- 明确不做：模型提炼、向量检索、聊天全文挖掘、跨设备同步。

## T9 首启

- 纯 TS 状态机：`copy.ts` 只放本地中文文案与四个兴趣选项；`flow.ts` 管理 `greet → interest → recommend → example → done`，任一步 `skip` 推进或完成，注入 `clock` 记录开始时间。
- 推荐只读真实 `RoundtableStore`，并只接受 `contentKind === "roundtable"` 的正式桌；匹配标题、议题、席位范围与卡片主张，无匹配返回 `null`，不造桌。推荐展示首屏摘要、前两位席作者与桌主声明的能力。
- 示例问题锚定推荐桌标题，只返回 `{ question, tableId, action: "ask" }`，不返回答案；真实问答接线归 T12/T10。
- 快照保存当前步骤、跳过标记、轻提示与开始时间；已完成快照再次启动直接 `done`。预算观察用注入时钟计算 90 秒，不发起网络请求。
- 明确不做：软件安装检测、动画、设置页、自由文本语义解析；文案不得出现技术配置术语。

## T13 实践反馈与回答草稿

- 纯 TS 规则层：`src/experience/feedback.ts` 定义本地实践记录与反馈仓库；提交必须带成功任务与已使用卡证据，缺一拒绝。结果只接受 `useful/partial/not_useful`；环境与成本可选，缺失不代填。
- 去重口径：同一 `userId + cardId` 只保留最新一条，计数为 1；本轮无跨用户聚合，不展示参与人数。汇总按环境/版本分组，少于 5 条仅返回 total 与原始分组，不计算百分比；失败集中版本只统计失败票数最高者，平票不臆断。
- 反馈文本含做法、结果、条件、作者与规范原文链接，附「看山整理，请核对后发布」；默认不包含用户项目笔记。单篇提示可由既有圆桌仓库收藏，但收藏不授权。
- `src/experience/draft.ts` 固定六段 `question/background/attempted/approach/result/citations`，引用必须有作者显示名与 https 原文；编辑只改段落文本并保留免责声明；删除引用使依赖结论的段落标 `pending` 与「待补充」。
- 草稿 `status: "local"`，只提供 `toMarkdown()` 导出，不提供 publish/comment/message 方法。真实发布、持久化与链接解析归 T12，用户自行完成发布。

## T12 工作台（冲刺重排）

- 窗口模型：保留 `companion` 角色窗，新增单 `workbench` 窗口（1180×760，min 960×640，`visible:false`，关闭只隐藏）。角色窗去掉整窗原生拖拽：pointerdown 记录起点，位移 ≥6px 才 `startDragging`；未移动且 ≤400ms 的 pointerup 视为单击，调用 `open_workbench`；键盘 Enter/Space 同样打开。托盘新增「打开工作台」，且在处理菜单时优先于 companion 存在性守卫。
- 工作台布局按原始设定稿 `prototype/v2.html`：224px 左导航轨、64px 顶栏、内容最大 1300px；页面为今天/对话/发现/话题/圆桌/我的收藏/设置。此布局替代 docs/05 §2.2 的 56px 图标轨，作为独立工作台窗口的 MVP 裁决；色彩、字体、间距、圆角与焦点仍严格使用 docs/05 §3 令牌。
- 数据：`demo-snapshot.ts` 读取项目内 3 条人工核对快照，经 `toZhihuAnswerRef` → `createZhihuSource(snapshot)` → `buildTable` → `createRoundtableStore`，生成草稿桌。来源统一标「快照」与获取日期；草稿确认前收藏/启用禁用，确认后收藏不授权，启用只列桌主声明能力（本样本为空，明示「未声明工具或权限」）。
- UI：单窗口左侧角色/对话状态，右侧圆桌九区块与经验卡；实时问答未接入时显示「实时问答未连接，先看已核对的经验」，示例问题只发起本地提问占位，不伪造回答。Blender 能力卡固定「未连接／仅步骤」，不出现执行按钮。
- 动作：确认桌子、收藏、启用、我试过三段式反馈、写经验六段草稿与 Markdown 复制都在前端完成；收藏/启用继续调用既有 `RoundtableStore`，反馈与草稿调用 T13 规则层。
- 持久化：`workspaceStorage.ts` 使用版本化 `localStorage` 快照保存 `confirmed/favorite/feedback/draft`；严格校验 version 与反馈字段，解析失败按默认快照启动。保存失败（配额/隐私模式）只提示本次未持久化，不伪造成功。启用授权不回填为已授予，恢复收藏不授权；不保存任何凭证、完整聊天或屏幕图像。整机重启可恢复桌面工作台状态，跨设备不同步。
- 权限：workbench 仅 `core:default`，不开放 shell/fs/process；Rust 只新增 `open_workbench` 与窗口生命周期，不新增持久化或模型命令。完整 T12b（命令接线、数据库、任务事件）为 P0 后置。

## T14 轻聊气泡与自定义模型通道（2026-12-03）

- 目标：点击角色进入轻聊气泡；用户自备 OpenAI 兼容服务（Base URL/模型/Key），Rust 侧流式请求并广播；气泡与工作台共享 `main` 会话；未配置/失败如实降级。本轮不创建深度任务，T12b 的 Rust 任务持久化仍后置。
- 窗口：新增 `bubble` 窗（360×480、frameless、transparent、alwaysOnTop、skipTaskbar、visible:false）；`open_bubble` 相对 companion 定位并切换显示，`hide_bubble` 只隐藏不取消请求；companion/bubble 都可 `open_workbench`，可选 page 通过 `workbench-navigate-v1` 落到 chat/settings。
- Rust 模块：`chat/{state,protocol,commands}.rs` 持有单 `main` 会话、消息、seq、活动流与 `generation`；`model/{config,keyring_store,sse,client}.rs` 负责配置、Key、SSE 与 reqwest。流任务每 50ms 或 24 字 upsert 整条 assistant 消息并 emit `chat-message-v1`；完成/失败/取消 emit `chat-status-v1`；取消 `abort()`，迟到 delta 按 generation 丢弃。
- 命令：`get_chat_snapshot`、`send_message`（幂等 `sessionId:clientMessageId`，未配置/忙拒绝）、`cancel_chat`、`get_model_config`、`save_model_config`、`clear_model_api_key`、`test_model_connection`、`open_bubble`、`hide_bubble`、`open_workbench(page?)`。所有命令按窗口 label 白名单校验。
- Key：`KeyStore` trait；真实 keyring（service `KanshanCompanion`，user `model-api-key`），测试 fake；`model.json` 仅 baseUrl/model/updatedAt，临时文件+rename；URL 规则：HTTPS 任意域、HTTP 仅 localhost/127.0.0.1/[::1]，拒 userinfo/query/fragment；`get_model_config` 永不回传 Key；错误/日志不含 Key。
- 前端：`src/chat/live.ts` 纯 controller + `useLiveChat`；发送先乐观消息+thinking（300ms 本地），3s 无首 token 显示解释，done 后 5s afterglow，失败恢复草稿，取消保留半截；`chatPhase.ts` 复用 `phases.ts` 导出的 3s/5s 常量与 `presentation.ts` 的 `present`。气泡只显示最近两条，工作台显示完整会话；模型回答标「模型回答 · 非社区来源」。
- 依赖（用户批准）：`reqwest 0.13.5`（json/stream/native-tls）、`futures-util 0.3`、`keyring 3.6.3`（windows-native）、tokio 增加 `net`（测试）。不新增前端依赖。
- 测试：Rust 几何 8 例、URL/Key、SSE 跨块、chat 幂等/忙/取消/seq、TcpListener mock HTTP；前端 chat-live/chat-phase/chat-protocol；手工安装版配置→流式→取消→错误→重开。
- 已知边界：聊天历史仅内存，重启清空；不调用工具、不执行 Blender、不检索实时知乎、不生成经验卡；FR-04 的深度任务升级不在本轮。

## 记忆与首启接线（2026-12-04）

- 范围：把已完成的 T8 记忆规则层与 T9 首启状态机接入单页工具界面；本轮不重新打包，0.1.5 安装包不含这两项。实时知乎、MCP/Blender、深度任务、语义召回、记忆导出与跨设备同步仍不做。
- 记忆事实来源（只取用户已产生的结构化事实，不挖掘对话文本、不调用模型）：
  | 来源 | 结构化字段 | 约定 |
  |---|---|---|
  | 首启兴趣 | `OnboardingFlow.chooseInterest(interest)` 入参 | `layer: "user"`，`factKey: "interest.primary"`，来源动作 `onboarding:interest` |
  | 实践记录 | `PracticeFeedback{cardId,result,environment,cost}`（`submitPractice` 成功后取 `listPractice(cardId)[0]`） | `layer: "method"`，`factKey: "practice.<cardId>"`，来源动作 `practice:<cardId>` |
  | 采纳状态 / 对话消息 / 圆桌内容 / 模型输出 | — | 不生成候选（避免反复询问与不可信文本入库） |
- 作用域只写 `global`：界面没有项目与模块上下文，写 `project`/`module` 永远召不回（`visibleInContext` 需要 `projectId`/`ownerModule`）。
- `sourceSessionId` 用 `MAIN_SESSION`；`sourceTaskId` 填**来源动作标识**（上表），本轮没有深度任务，该标识不是任务 ID。
- 文本生成规则：兴趣 → `平时折腾：<兴趣>`；实践 → `「<经验标题>」试过：<结果中文>（<环境>）`。总长 >120 或命中敏感词时**不生成候选**（返回 `null`，绝不截断）；`propose`/`edit`/`confirm` 抛出的 `MemoryError` 在界面层捕获为稳定提示，不回显原文。
- 关键词复用 `src/app/toolState.ts` 的分词正则，每项 ≤24、至多 8 项；召回仍按 `store.ts` 的关键词/子串计分（非语义），至多 5 条。
- 持久化：沿用 `src/app/workspaceStorage.ts` 的版本化 `localStorage`，`version` 由 2 升到 3，新增 `memory` 与 `onboarding` 两个字段；解析对两个新字段做**字段级**回退（记忆损坏时采纳/实践/草稿仍保留）。快照只含已确认记忆与拒绝指纹，不含 pending；`ignoreForSession` 只在内存，重启后「仅本次忽略」失效。
- 上下文拼装：`onProcess` 先按当前提问召回，再 `mergeContext(buildContext(selected), buildMemoryContext(hits))` 作为 `send_message` 的 `context`；`buildContext` 保持不变，记忆段追加在后。空命中不拼入、界面不显示依据条。
- 首启面板：挂在工作台左栏顶部（`ws.loaded` 之后挂载，`useState` 惰性初始化，不使用 effect 同步状态）；推荐为空时（当前仓库只有草稿桌，`contentKind` 为 `draft`）如实不推荐并给轻提示，示例问题改用 `sampleQuestion(workspace)` 且点击只填入提问框、不发送；兴趣生成至多一条待确认候选。
- 与 T12b 的边界：本轮记忆读写在前端规则层 + 本地版本化存储完成，**不是落库**；`docs/06` §5.1 的 `save_memory` 命令仍属 T12b，本轮不实现，需在文档标注该偏差。
- 实践记录口径：`useWorkspaceState.submitPractice` 把 `taskStatus` 固定为成功，本轮无任务状态机；其依据是详情表单的「我已按步骤实际试过」勾选（未勾选不提交）。不改规则层，只在文档写清映射。

## 实践反馈回流文本（2026-12-04）

- 目标：把已完成的实践记录整理成一段可回应的反馈文本，由用户自行决定是否回到原回答之下；系统不自动发布、不自动评论、不自动私信。
- 复用 `src/experience/feedback.ts` 的 `renderFeedbackText`（此前只有规则层与单测，无界面入口）；新增纯函数 `src/app/feedbackText.ts` 把 `ToolItem` 映射为 `FeedbackCard`（`claim` 取经验卡主张、`conditions` 取来源声明的条件、`authorDisplay` 取署名、`sourceUrl` 取原文链接），缺原文链接时返回空，界面据此不生成并说明原因。
- 界面：详情面板动作条新增「生成反馈文本」（无实践记录或无原文链接时禁用），生成后显示可编辑文本框与「复制反馈文本」；文本框下方如实说明「由你决定是否回到原回答下」与「文本不保存」。
- 边界：文本只存在当前界面内存，不写入本地快照（避免为一次性文本升存储版本）；重启后由实践记录重新生成。不得显示已发布或已回应状态。

## 未决

- 知乎字段（作者/时间/正文）是否可得 → 决定经验卡能否达五要素。
- 300ms 在低配 Windows 的可达性 → 不可达则调到 500ms 并同步改规格。
- 同一会话是否允许并发非终态任务：T3 规则层不限制；T12 结合「清空运行中会话前必须先处理当前任务」处理。

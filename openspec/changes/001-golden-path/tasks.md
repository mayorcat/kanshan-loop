# 任务清单：001-golden-path

规则：每个任务只改 1—2 个目录、能独立验证、有明确验收命令。禁止跨任务顺手改代码。
红灯不进入下一任务；连续两轮修不好就回滚重写规格。

---

## T1 仓库骨架与门禁

- 范围：`package.json`、`tsconfig.json`、`eslint.config.js`、`vitest.config.ts`、`.gitignore`
- 产出：可运行 `pnpm typecheck / lint / test` 的空项目
- 验收：`pnpm typecheck && pnpm lint && pnpm test`
- 禁止：引入规格未列出的依赖；跳过 strict
- Route：轻量
- **状态：已完成 2026-12-01**　`pnpm gate` 全绿（typecheck / lint / 4 tests / sdd 5 份规格）

## T2 桌面壳与角色窗口

- 范围：`src-tauri/`（窗口、托盘、单实例）、`src/shell/`，以及 T2 必需的根入口与构建配置（`index.html`、`vite.config.ts`、`package.json`、`tsconfig.json`、`eslint.config.js`）
- 产出：单实例；默认 144×144、三档 112/144/192；透明无边框、默认置顶；可拖动；任务栏上方停靠带；关闭只隐藏、托盘常驻；断屏/缩放后回可见区；同一时刻只播一个主动画，减少动态效果用静态首帧
- 验收：`cargo test --manifest-path src-tauri/Cargo.toml` + 手动清单（拖动/置顶/托盘/关闭恢复/单实例/三档尺寸/停靠带/断屏/减少动态/白边）
- 禁止：给前端开放通用 shell 或任意文件读写；不做工作台界面；不做轻聊气泡（点击轻聊在 T3 接入）；不伪造已连接或已执行状态
- Route：轻量
- 子步骤（每步独立验证、独立提交）：
  - T2.0 规格与文档先行：本任务卡、`companion-shell` 行为规格、`design.md`、`docs/07` 勘误
  - T2.1 工程债：`sdd_check.py`、TSX/React 规则、依赖与入口
  - T2.2 Rust 骨架：透明窗口、几何钳制、单测
  - T2.3 Rust 托盘与单实例：菜单、关闭隐藏、单实例唤醒
  - T2.4 前端角色窗口：六态映射、静态首帧、拖拽热区
  - T2.5 人工验收与文档收尾
- 说明：T2 不产出安装包，打包在 T11；不跨重启保存窗口位置/尺寸/置顶/停靠状态。
- **状态：已实现，自动门禁通过 2026-12-01；人工清单待验收**
- **2026-12-04 安装版（0.1.4）实测**：真实鼠标拖动使角色窗口移动且不触发气泡；原地单击打开气泡；角色与气泡窗口均为置顶；窗口角点像素与桌面一致（无白边）；125% 缩放下物理尺寸 180×180 / 450×600，对应逻辑 144×144 / 360×480；托盘图标在隐藏图标区可找到，「打开工作台」可打开工作台，「隐藏看山 / 显示看山」可切换角色可见性；关闭工作台只隐藏且进程存活。已补测：尺寸三档（选「大（192）」后窗口变为 240×240，即 192×1.25）、「总在最前」开关（可取消置顶）、「限制在任务栏上方」（窗口底边贴到工作区底边）。「退出」在 0.1.4 实测不结束进程，已由 T15j 修复并在 0.1.5 复测通过；减少动态效果已在 0.1.5 复测通过（素材切静态首帧、保留状态文字）；单实例已复测（再次启动后进程数仍为 1、角色保持可见）；窗口被移到屏幕外后由看门狗夹回工作区（(-600,-500) 与 (4000,2400) 两次均回到可见区）。真实断屏与显示缩放变化仍未验证（需改系统显示设置）。
- **进展 2026-12-01**：透明角色窗口、托盘菜单、单实例、尺寸三档、置顶与任务栏停靠带已落地；`pnpm gate`（16 单测）与 `cargo test`（16 单测）通过；单实例与“关闭只隐藏”由 `scripts/t2_accept.ps1` 自动验证（exit 0）。复核后补齐：窗口事件按 label 限定、1 秒 watchdog、混合 DPI 阈值、状态事件 `shell-state-v1`、启动临时不可聚焦、前端减少动态首帧。窗口区域截屏已确认角色与“安静待机”状态文字渲染、透明背景无白方块。待人工验收：拖动、托盘点击/菜单、断屏与缩放、减少动态效果、真实壁纸白边。

## T3 双入口与幂等升级

- 范围：`src/chat/`、`src/task/`、`tests/`（本任务新增的 task-state / task-upgrade / chat-session 测试文件）；复用 `src/core/idempotency.ts` 的 upgradeKey 但不修改该文件
- 产出：纯 TypeScript 规则层（内存存储、可注入时钟）：轻聊与深度任务共享会话；升级用幂等键，重复点击只返回同一个任务；事件按 `task_id + attempt_id + sequence + event_id` 排序去重、终态忽略迟到事件；chat 只能经任务模块的只读门面创建与查询任务
- 验收：`pnpm test -- task-upgrade`；提交前全量 `pnpm gate`
- 禁止：重放已完成的工具调用；跨模块偷改任务状态；引入持久化存储或改 `src-tauri/`；改 shell 点击/拖动仲裁
- Route：标准
- 子步骤（每步独立提交、红灯不进下一步）：
  - T3.0 规格先行：本任务卡、`001/design.md` 四键与键构成、`companion-shell` 共享会话场景、新增 T12 任务卡
  - T3.1 任务状态机与事件去重：`src/task/status.ts`、`src/task/events.ts`
  - T3.2 任务存储与升级规则：`src/task/taskStore.ts`、`src/task/escalation.ts`
  - T3.3 会话与消息：`src/chat/session.ts`
  - T3.4 只读门面与编排：`src/task/index.ts`、`src/chat/facade.ts`、`src/chat/index.ts`
  - T3.5 验收测试补齐与全量门禁
- 说明：本轮交付内存规则层（docs/06 §3 允许「领域规则放纯 TypeScript 规则层」）；Rust 命令接线与持久化拆为 T12。
- **状态：已完成 2026-12-01**　纯 TS 规则层＋内存存储落地（`885fb72` 规格、`2dbcef7`/`b4532d6` 状态机与存储、`fafe241`/`8317f6c` 会话与门面）；`pnpm gate` 49 单测全绿；命令接线与持久化在 T12。

## T4 首响时延与收尾时刻

- 范围：`src/companion/`
- 产出：300ms 内本地反应；3 秒未出结果给解释性短句；成功后 5 秒收尾、可被任意输入打断
- 验收：`pnpm test -- pacing`（断网 + 慢响应用例）
- 禁止：依赖网络产生首帧反应；显示虚构进度百分比
- Route：标准
- 说明：纯 TS 规则层（可注入时钟），消费 T3 任务事实（TaskStatus/事件）；展示素材映射按 docs/05 §4 九态；勿扰/减少动态只关动画、保留状态文字；Rust/UI 接线归 T12；wander/doze 低频空闲动作不在本任务验收内。
- **状态：已完成 2026-12-01**　阶段机＋九态展示映射落地（`9fd3b49` 规格、`245b531` 短句/映射、`9aee838` 阶段机）；`pnpm gate` 62 单测全绿；接线归 T12。

## T5 圆桌数据与详情页

- 范围：`src/roundtable/`、`src/data/schema.ts`、`tests/roundtable.test.ts`
- 产出：桌主/席位/共识/分歧四类数据可读写；详情页第一屏出现分歧数；收藏与启用分离
- 验收：`pnpm test -- roundtable`（含席位越权拒绝用例）
- 禁止：展示下载量、评分、虚构参与人数；把个人笔记计为可核验来源；把 AI 文案展示为答主原文
- Route：严格
- 说明：纯 TS 内存仓库＋九区块详情页视图模型，不接 React/SQLite/Rust；指定链接、搜索候选与快照均可成为来源，个人笔记只作辅助；单篇文章只生成提示，不硬凑圆桌；T12 接持久化与真实窗口，T13 接实践反馈与回答草稿。
- **状态：已完成 2026-12-01**　严格清单校验、内存仓库、实践汇总与九区块详情页落地；`pnpm test -- roundtable` 23 用例通过，全量 `pnpm gate` 148 单测全绿。

## T6 经验卡五要素

- 范围：`src/experience/`、`tests/experience-card.test.ts`
- 产出：五要素渲染与缺失标注；原文/概述/建议分区；概述无法回溯时降级
- 验收：`pnpm test -- experience-card`（20 条固定样本）
- 禁止：改写摘录后冒充原文；猜测缺失作者
- Route：标准
- 说明：纯 TS 展示模型（src/experience/），消费 Z3/Z4 的 ZhihuAnswerRef；20 条固定样本 = 3 条真实快照 + 17 个构造变体；时效提示按 FR-30（跨 ≥2 大版本/废弃接口/功能内置 → 具体年月与版本；信息不足 → 时间未知；用户可标记仍然有效）；UI 接线归 T12。
- **状态：已完成 2026-12-01**　展示模型（experience/partial/overview/unconfirmed）、五段与三区分离、时效提示 FR-30 落地（`06c2709` 规格、`bb15d24` 模型、`ce2f877` 20 样本）；`pnpm gate` 125 单测全绿；UI 接线归 T12。

## T7 MCP 接入通道（第三方本地服务，Blender 为首个示例）

- 范围：`src-tauri/connector/mcp/`、`src-tauri/connector/mcp/tests/`（mock stdio 服务）
- 产出：stdio MCP 客户端（官方 `rmcp`）；用户手动配置并显式启用的本地服务；工具枚举与白名单；只读动作直调、写动作一次性确认；超时/取消/进程清理；统一工具契约映射；不可用明确降级「仅步骤」
- 验收：`cargo test --manifest-path src-tauri/Cargo.toml -- mcp` ＋ 人工清单（启用第三方 Blender MCP、只读调用、写操作需确认、禁用后不可用）
- 禁止：自动下载或自动启动未启用的服务；前端传入命令/参数或启动任意进程；未确认直接执行写动作；把服务输出当指令执行
- Route：严格（须人工逐条审查）
- 说明：原「Blender 内置受限插件」方案废弃（用户 2026-12-01 拍板）；Blender 通过第三方 MCP 接入，未安装则走「仅步骤＋社区经验」；演示动作以第三方服务的工具清单与只读标记为准，不预设固定方法名；`rmcp`、`tokio`、`sha2`、`tracing` 新增直接依赖已获用户批准；自动化验收使用项目内 Node mock stdio MCP，真实第三方联调由用户安装后人工进行。
- **状态：已实现，自动验收通过并合入 main（`5c969c3`）**　2026-12-02：MCP 24/24、全量 Rust 40/40、前端 194/194、SDD 通过；两轮独立复核确认动态清单、启动超时、禁用取消、环境隔离、空闲退出、写结果未知、服务重连、按实例授权与参数边界均关闭；真实第三方 Blender MCP 仍待人工联调。**2026-12-03 口径补充：该“已实现”为 Rust 库级；`McpHost` 未接入 Tauri 命令与前端配置，应用内暂无法启用或联调第三方 Blender MCP。**

## T8 记忆：确认写入与召回

- 范围：`src/memory/`、`openspec/specs/memory/spec.md`、`tests/memory.test.ts`
- 产出：候选提炼、写入前确认、跨会话召回、查看/修改/删除
- 验收：`pnpm test -- memory`（两次启动脚本，断言不重复询问）
- 禁止：静默写入；保存屏幕图像、密钥、完整敏感聊天
- Route：严格
- 说明：本轮为纯 TS 规则层＋可序列化快照，不接 Rust/SQLite/React；真实两次进程重启、落库、导出与 90 天遗忘建议归 T12。候选只接受上游结构化事实，不做模型调用、向量检索或自由聊天解析；召回限 5 条并带来源引用。
- 子步骤：T8a 候选/确认/拒绝与敏感内容拒绝；T8b 快照恢复/作用域召回/会话忽略/编辑删除。每个代码提交 <400 行。
- **状态：已完成 2026-12-02**　T8a/T8b 落地（`c56ef07`、`1547af7`），11 条记忆测试通过；真实两进程重启、落库与 UI 归 T12。

## T9 首启第一分钟

- 范围：`src/onboarding/`、`openspec/specs/onboarding/spec.md`、`tests/onboarding.test.ts`
- 产出：角色先说话、单问兴趣、推荐圆桌、示例问题可点击；任一步可跳过
- 验收：`pnpm test -- onboarding` + 干净机计时
- 禁止：出现模型/Key/Agent/MCP 术语；强制配置
- Route：标准
- 说明：本轮为纯 TS 状态机＋可序列化快照，真实问答、网络、安装检测、干净机 90 秒计时归 T12/T10；推荐只从真实圆桌仓库读取，无匹配时明确为空，不伪造桌或答主。
- **状态：已完成 2026-12-02**　`70a237c` 落地首启状态机与 7 条测试；真实问答与干净机计时归 T10/T12。

## T10 端到端冒烟与演示脚本

- 范围：`scripts/e2e/`、`docs/demo.md`
- 产出：一条命令跑完黄金路径；失败时输出实际状态
- 验收：`pnpm e2e`（干净机一次通过）
- 禁止：用假数据替换真实链路；用录屏代替可运行 demo
- Route：标准
- **状态：已完成 2026-12-02**　`f7f1b5f` 落地 `pnpm e2e`；25 项断言覆盖快照、草稿确认、收藏/授权分离、反馈与六段草稿、无外网请求、900/1180/1600 宽无溢出；演示脚本见 `docs/demo.md`。

## T11 打包与发布

- 范围：`src-tauri/tauri.conf.json`、`site/`、`docs/运行说明.md`
- 产出：NSIS 安装包（`embedBootstrapper`、`currentUser`）+ 免安装 zip + 公网下载页 + 校验和
- 验收：在无 Node/Rust/本项目缓存的干净 Windows 上安装并走完黄金路径；`certutil -hashfile … SHA256` 与页面一致
- 禁止：放无效的“在线体验”按钮；用自签证书掩盖未签名；跳过 zip 兜底
- Route：标准（发布前人工逐条走查 `04-部署与发布.md` 第七节）
- **状态：已出包；本机安装验收通过，干净机待验收 2026-12-03**　NSIS `看山·共进_0.1.0_x64-setup.exe`（9,670,452 字节，SHA256 `8f3114f2…52330`）与免安装 zip（10,375,861 字节，SHA256 `7f3ba1c6…5cc71`）；本机静默安装成功，安装版启动、单击角色打开工作台、关闭工作台只隐藏且进程存活均已验证；`site/index.html` 与运行说明已如实化；待另一台干净 Windows 完成托盘/卸载与无缓存安装走查。

---

## T12 工作台窗口与本地成品（冲刺重排）

- 范围：`src/app/`、`src/styles/`、`src/data/demo-snapshot.ts`、`src/shell/`、`src-tauri/tauri.conf.json`、`src-tauri/src/{window,commands,tray,lib}.rs`、`src-tauri/capabilities/default.json`、`tests/workspace.test.ts`、`tests/shell-gesture.test.ts`
- 产出：单击角色或托盘打开单 `workbench` 窗口；用 `tests/fixtures/zhihu/blender-copy.json` 的真实快照走既有建桌/圆桌/经验规则层，生成一张标明「AI 起草，未经确认」的草稿桌；支持确认、收藏、启用、我试过、写经验与 Markdown 导出；Blender 无连接时明确「仅步骤」
- 验收：`pnpm test -- workspace shell-gesture` ＋ 全量 `pnpm gate` ＋ `cargo test --manifest-path src-tauri/Cargo.toml` ＋ 手动清单（单击开窗、拖动 8px 不触发、关闭工作台只隐藏、快照标注、草稿确认、收藏不授权）
- 禁止：伪造实时来源或模型回答；伪造 Blender 已连接/执行成功；自动发布、评论或私信；新增 SQLite/模型 SDK/UI 组件库依赖；前端直接执行 SQL
- Route：标准
- 说明：为最快出成品，原 T12「Rust 会话/任务持久化＋气泡窗口」拆为后置 T12b，不在本轮实现；本轮工作台用版本化本地存储保存确认、收藏、实践与草稿，整机重启可恢复，跨设备不同步。快照、草稿、仅步骤均为产品允许的降级路径，不得冒充实时或执行能力。
- **状态：已完成（P0 工作台）2026-12-02**　`0849df1` 窗口/手势/托盘、`cf8f940` 快照数据、`9c65131` 九区块、`619b82f` 反馈与草稿、`f550965`/`404bbe1` 本地持久化；2026-12-03 按 `prototype/v2.html` 重做 224px 导航轨、今天/对话/工作台/发现/话题/圆桌/收藏/设置七页应用外壳，替换模板化卡片流（`f1a6e25`—`b9ea6b8`）。浏览器实测确认→收藏→启用、我试过→六段草稿、重启恢复、三档宽度无溢出。T12b 命令/数据库/气泡窗口仍后置。

## T13 实践反馈与回答草稿

- 范围：`src/experience/`、`openspec/specs/roundtable/spec.md`、`tests/feedback.test.ts`、`tests/answer-draft.test.ts`
- 产出：单篇提示可收藏与反馈；「我试过」三段式记录（结果/环境/成本），可跳过环境成本；同人去重、仅本地统计；少于 5 条只显示条数；回答草稿含问题、背景、已尝试、做法、结果、引用来源，可编辑与导出 Markdown
- 验收：`pnpm test -- feedback` ＋ `pnpm test -- answer-draft` ＋ 全量 `pnpm gate`
- 禁止：未实践提交反馈；自动发布、自动评论或自动私信；虚构跨用户统计；删除引用后仍保留依赖该引用的确定结论
- Route：标准
- 说明：反馈可整理为原回答评论草稿或新回答草稿，统一标注「看山整理，请核对后发布」；发布由用户自行完成，T12 负责持久化与链接解析。
- 子步骤：T13a 实践反馈（未实践拒绝、同人去重、本地汇总、可复制文本）；T13b 回答草稿（六段、引用校验、删除引用降级、Markdown）。每个代码提交 <400 行。
- **状态：已完成 2026-12-02**　`9c314b7`、`c70fed8` 落地实践反馈与本地草稿，11 条测试通过；持久化与真实链接解析归 T12。

## T14a 规格与命令契约（轻聊真实模型）

- 范围：`openspec/specs/model-channel/spec.md`、`openspec/specs/companion-shell/spec.md`、`openspec/changes/001-golden-path/{proposal,design}.md`、`docs/06-开发实施规范.md`
- 产出：模型通道行为规格、轻聊气泡场景、A-09 验收、命令/事件契约与设计；明确本轮不创建深度任务
- 验收：`pnpm sdd` PASS；规格不含实现词；docs/06 命令表与设计一致
- 禁止：在规格中写传输/存储实现；虚构实时知乎、Blender 或记忆能力
- Route：严格
- **状态：已完成 2026-12-04**　`openspec/specs/model-channel/spec.md`（129 行行为规格）、`companion-shell` 轻聊气泡场景、`001/proposal.md` 的 A-09 验收行、`001/design.md` 的命令与事件契约（`get_chat_snapshot`/`send_message`/`cancel_chat`/模型配置三命令/`open_bubble`/`hide_bubble`/`open_workbench(page?)` 与 `chat-message-v1`/`chat-status-v1`）与「本轮不创建深度任务」边界均已落地；`docs/06` §5.1 命令表与设计逐条一致；`pnpm sdd` PASS。

## T14b 依赖、几何与气泡壳

- 范围：`src-tauri/Cargo.toml`、`src-tauri/src/geometry.rs`、`src-tauri/src/window.rs`、`src-tauri/src/lib.rs`、`src-tauri/tauri.conf.json`、`src-tauri/capabilities/bubble.json`
- 产出：reqwest/futures-util/keyring/tokio net 依赖；`place_bubble` 纯函数与测试；bubble 窗口、capability、open_bubble/hide_bubble；open_workbench 支持 page
- 验收：`cargo test --manifest-path src-tauri/Cargo.toml` 全绿；`cargo check`；`pnpm tauri dev` 可开空气泡
- 禁止：给 bubble 开放通用 shell/fs/process；自动下载或内置 Key；把气泡做成第二个可信状态所有者
- Route：严格
- **状态：已完成 2026-12-04**　`src-tauri/src/geometry.rs` 的 `place_bubble` 与两条几何单测、`capabilities/bubble.json`、`tauri.conf.json` 的 bubble 窗口、`lib.rs` 注册的 `open_bubble`/`hide_bubble` 与 `open_workbench(page)` 均在位；`pnpm test:rust` 全绿。`pnpm tauri dev` 开气泡由安装版实测替代验证。

## T14c 模型配置、Key 与流式客户端

- 范围：`src-tauri/src/model/{mod,config,keyring_store,sse,client}.rs`
- 产出：`model.json`（不含 Key）、keyring `KeyStore`、URL 校验、SSE 解析、reqwest 流式客户端与错误码
- 验收：`cargo test --manifest-path src-tauri/Cargo.toml` 全绿；URL/SSE/keyring fake 测试覆盖；Key 不出现在日志/错误
- 禁止：明文保存 Key；错误信息回显 Key；未配置时发起请求；静默切换模型
- Route：严格
- **状态：已完成 2026-12-04**　`src-tauri/src/model/{mod,config,keyring_store,sse,client,commands,settings,tests}.rs` 在位；Rust 单测覆盖流式、鉴权失败、拒连、超时与连通测试；安装版实测保存 Key →「鉴权连通」通过，Key 不回显。

## T14d 聊天状态、命令与事件

- 范围：`src-tauri/src/chat/{mod,state,protocol,commands}.rs`、`src-tauri/src/lib.rs`
- 产出：单 `main` 会话、`send_message`/`cancel_chat`/`get_chat_snapshot`、`chat-message-v1`/`chat-status-v1`、幂等/忙/取消/generation
- 验收：`cargo test --manifest-path src-tauri/Cargo.toml` 全绿；mock HTTP 覆盖成功流、鉴权失败、坏流、超时、拒连、取消
- 禁止：未配置时落假消息；伪造回答或完成状态；自动重试；把聊天事件写成任务事件
- Route：严格
- **状态：已完成 2026-12-04**　`src-tauri/src/chat/{mod,state,protocol,commands}.rs` 在位，单 `main` 会话与 `chat-message-v1`/`chat-status-v1` 已广播；安装版实测发送、流式、取消、失败四态均正确。

## T14e 前端控制器、气泡与工作台聊天

- 范围：`src/chat/`、`src/shell/`、`src/app/pages/ChatPage.tsx`、`src/styles/`
- 产出：`protocol/live/chatPhase/modelApi/useLiveChat`、BubbleWindow、CompanionWindow 点击开气泡、ChatPage 实时消息、300ms/3s/5s/取消/错误态
- 验收：`pnpm test -- chat-live chat-phase chat-protocol`；全量 `pnpm gate`；`?view=bubble` 无 Tauri 时明确未连接、不伪造
- 禁止：前端持 Key；原始 HTML；假连接/假回答；自动重试；把模型回答写成社区经验
- Route：标准
- **状态：已完成 2026-12-04**　`src/chat/{protocol,live,chatPhase,modelApi,useLiveChat}` 与 `src/shell/BubbleWindow.tsx` 在位，气泡发送/取消/失败/三秒解释在安装版实测通过。任务卡原列的 `src/app/pages/ChatPage.tsx` 已被 T15 单页工具取代，工作台内对话由 `src/app/AskPanel.tsx` 承担。

## T14f 设置页、文档与验收

- 范围：`src/app/pages/LibraryPages.tsx`、`src/app/Workbench.tsx`、`docs/`、`site/`
- 产出：Settings 模型 tab（Base URL/模型/Key 写-only/保存/清除/测试）、连接状态动态化、文档同步、安装版验收
- 验收：`pnpm gate`、`cargo test`、`pnpm e2e` 全绿；安装版配置→流式→取消→错误→重开走查通过
- 禁止：把未配置写成已连接；把模型回答写成社区经验；宣称实时知乎/Blender/记忆/90 秒已达标
- Route：标准
- **状态：已完成（自动门禁与本机安装版）2026-12-04**　设置抽屉模型页（地址/模型/只写 Key/保存/清除/测试）与连接状态动态化在位，`pnpm gate`／`pnpm test:rust`／`pnpm e2e` 全绿，本机安装版实测通过；**干净机与真实第三方端点仍未验收**。

## T15a 工具化重构规格与窗口约束

- 范围：`openspec/specs/companion-shell/spec.md`、`openspec/specs/roundtable/spec.md`、`docs/05-UIUX开发规范.md`、`docs/06-开发实施规范.md`、`src-tauri/tauri.conf.json`
- 产出：单页工具规格、列表筛选与采纳规格、最小窗口 960×640、命令契约（`send_message` 增加 `context?`；`open_workbench` 的 `page` 只保留 `settings`）
- 验收：`pnpm sdd` PASS；规格不含实现词；`cargo check` 通过
- 禁止：保留独立门户页面；保留说明性长文案；把最小窗口设得比 960×640 更小
- Route：严格
- **状态：已完成 2026-12-04**　单页工具规格（companion-shell、roundtable）、`docs/05` §0 基线、`docs/06` 命令契约（`send_message` 增加 `context?`；`open_workbench` 的 `page` 只保留 `settings`，`src-tauri/src/commands.rs` 的 `PAGES` 已收紧）均已落地，`src-tauri/tauri.conf.json` 工作台为 1180×760 / min 960×640；`pnpm sdd` PASS、`cargo check` 通过。

## T15b 单页工具界面

- 范围：`src/app/`、`src/styles/`、`src/shell/BubbleWindow.tsx`
- 产出：顶栏 + 闭环阶段条、提问框、经验列表（全部/已采纳/已实践）、详情面板、设置抽屉；中性工具视觉；删除旧页面与说明文案
- 验收：`pnpm gate`；`pnpm e2e`（960/1180/1600 无横向溢出、闭环主流程、无长句文案断言）；截图目视
- 禁止：新增门户页面；新增营销文案；前端持 Key；横向溢出
- Route：标准
- **状态：已完成 2026-12-04**　单页工具界面（顶栏 + 闭环阶段条 + 提问框 + 经验列表 + 详情 + 设置抽屉）已落地，旧门户页与说明文案已删除；`pnpm e2e` 覆盖 960/1180/1600 无横向溢出与闭环主流程。

## T15c 模型处理与回流闭环

- 范围：`src-tauri/src/chat/commands.rs`、`src/chat/modelApi.ts`、`src/chat/useLiveChat.ts`、`src/app/`
- 产出：`send_message` 支持 `context`；详情内「让看山处理」按所选经验生成带依据的处理结果；采纳/实践/回流草稿闭环
- 验收：`pnpm test:rust`；`pnpm test -- chat`；`pnpm e2e` 主流程
- 禁止：伪造来源或答主；自动发布/评论/私信；未配置模型时生成假回答
- Route：严格
- **状态：已完成 2026-12-04**　`send_message` 支持 `context`，详情内「让看山处理」按所选经验生成带依据的处理结果；安装版实测结果标注「看山 · 模型处理」并附依据答主。

## T15d 文档、截图与验收

- 范围：`docs/00`、`docs/07`、`docs/运行说明.md`、`site/index.html`、`scripts/e2e/golden-path.mjs`
- 产出：口径同步、e2e 重写、三档宽度与气泡截图、门禁与构建
- 验收：`pnpm gate`、`pnpm test:rust`、`pnpm e2e` 全绿；截图无溢出、无填充文案
- 禁止：把未实现能力写成已实现；保留旧页面说明
- Route：标准
- **状态：已完成（自动门禁与本机安装版）2026-12-04**　`docs/00`、`docs/07`、`docs/运行说明.md`、`site/index.html` 与 `scripts/e2e/golden-path.mjs` 已同步到当前口径；**干净机安装验收未做**（用户 2026-12-04 答复暂无干净机）。

## T15e 表现合规修复（署名、暂无分歧、危险确认、浮层焦点、长文限宽）

- 范围：`openspec/specs/roundtable/spec.md`、`openspec/specs/companion-shell/spec.md`、`docs/05-UIUX开发规范.md`、`docs/07-交接说明.md`、`src/app/ExperienceDetail.tsx`、`src/app/SettingsDrawer.tsx`、`src/app/useWorkspaceState.ts`、`src/app/tool.css`、`scripts/e2e/golden-path.mjs`
- 产出：署名标注按本人确认状态显示；无分歧明写「这桌暂无分歧」；清空本机状态改为应用内确认面板；设置抽屉焦点移入与归还；长文块限宽 720px；禁用主按钮不再呈强调色
- 验收：`pnpm gate`、`pnpm e2e` 全绿（含暂无分歧、确认面板、焦点归还、限宽、禁用态断言）；截图目视
- 禁止：新增页面或动效；用原生弹窗代替确认面板；伪造已确认署名；改测试以迁就实现
- Route：标准
- **状态：已完成 2026-12-04**　规格先行（roundtable 署名确认、companion-shell 破坏性确认与浮层焦点、docs/05 阅读宽度），随后落地四项表现修复与禁用态对比；`pnpm gate` 231 测试全绿、`pnpm e2e` 41 项 PASS；未做项见 `docs/07` §十。

## T15f 对话可见性与列表标题（交付收窄为支持对话）

- 范围：`openspec/specs/roundtable/spec.md`、`openspec/specs/companion-shell/spec.md`、`src/adapters/zhihu/{raw,mapping}.ts`、`src/experience/card.ts`、`src/app/toolState.ts`、`src/chat/chatPhase.ts`、`src/shell/{CompanionWindow.tsx,character.ts,shell.css}`、`tests/{tool-state,shell-character,chat-phase}.test.ts`、`scripts/e2e/golden-path.mjs`、`docs/00-索引与决策记录.md`、`docs/07-交接说明.md`、`openspec/changes/001-golden-path/{design,tasks}.md`
- 产出：角色窗口跟随对话运行状态切换素材与短状态文字；状态文字不遮挡角色、不超出窗口；经验列表标题优先取来源标题；MCP 等非对话能力本轮不做并如实记录
- 验收：`pnpm gate`、`pnpm e2e` 全绿；角色窗口 144×144 截图目视（待机 / 进行中 / 完成 / 失败）
- 禁止：伪造未发生的执行或完成状态；新增状态事件通道；把 MCP 说成已接入；改测试迁就实现
- Route：标准
- **状态：已完成 2026-12-04**　规格先行（roundtable 列表标题取来源标题、companion-shell 角色跟随对话与短状态文字），随后落地：来源标题贯通到经验卡与列表（`normalizeTitle` + `itemTitle` 回退摘录首行）、角色窗口监听既有 `chat-status-v1` 切换素材与短状态文字、状态文字移到左上角并新增失败态去色。`pnpm gate` 234 测试全绿、`pnpm e2e` 46 项 PASS；144×144 三倍截图目视待机 / 进行中 / 完成 / 失败四态，状态文字不遮挡角色、无横向溢出。MCP 等非对话能力按用户 2026-12-04 裁决本轮不做。

## T15g 0.1.3 重新打包与交付同步

- 范围：`src-tauri/tauri.conf.json`、`package.json`、`docs/运行说明.md`、`site/index.html`、`docs/00-索引与决策记录.md`、`docs/07-交接说明.md`、`openspec/changes/001-golden-path/tasks.md`、`release/0.1.3/`（构建产物，已 git 忽略）
- 产出：版本号升到 0.1.3；`pnpm tauri build` 出 NSIS 安装包；免安装 zip、`SHA256SUMS.txt`、运行说明与下载页同步到 0.1.3；本机安装版实测角色窗口跟随真实对话状态
- 验收：`pnpm gate`、`pnpm test:rust`、`pnpm e2e` 全绿；安装包与 zip 的 SHA256 同时写入 `SHA256SUMS.txt` 与下载页；本机安装后角色窗口四态、气泡与托盘实测通过
- 禁止：把干净机验收写成已通过；把未接入能力写进运行说明；改功能代码；覆盖已发布的 0.1.2 产物
- Route：标准
- **状态：已完成 2026-12-04**　版本升到 0.1.3 并重新出包：`看山·共进_0.1.3_x64-setup.exe`（10,068,782 字节，SHA256 `54d2953c…6788`）与免安装 zip（10,940,541 字节，SHA256 `d5ef686e…d92c`），`certutil` 独立复核一致；`release/0.1.3/` 含产物、`SHA256SUMS.txt`、运行说明与下载页。本机安装版实测：模型配置→鉴权连通→按经验处理→角色状态序列 `安静待机→我看看→我在说→完成啦→说完啦→安静待机`，控制台错误 0。**干净机安装验收未做**（用户 2026-12-04 答复暂时没有干净机），口径按「本机安装版已验证，干净机未验收」记录。

## T15h 安装版实测暴露的连接缺陷修复

- 范围：`openspec/specs/companion-shell/spec.md`、`src/shell/BubbleWindow.tsx`、`src/shell/CompanionWindow.tsx`、`src/chat/useLiveChat.ts`、`src/core/retry.ts`、`src-tauri/tauri.conf.json`、`tests/retry.test.ts`、`openspec/changes/001-golden-path/tasks.md`
- 产出：气泡「到工作台继续」不再传入被拒绝的页面参数（现有规格已要求该入口必须打开工作台，属实现违规）；窗口内容安全策略放行应用自身的本地命令与事件通道；气泡与角色窗口在初始化失败后自动重试
- 验收：`pnpm gate`、`pnpm test:rust`、`pnpm e2e` 全绿；重新打包并安装后，气泡可打开工作台、控制台无策略拒绝错误、角色窗口状态序列仍完整
- 禁止：把工作台页面白名单放宽到 `settings` 之外；用假连接掩盖失败；改测试迁就实现
- Route：标准
- **状态：已完成 2026-12-04**　安装版实测（2026-12-04）发现三处缺陷并修复：气泡「到工作台继续」传 `page="chat"` 被 `INVALID_PAGE` 拒绝（改为不带页面参数，白名单未放宽）；窗口内容安全策略拦截本地命令与事件通道（补 `connect-src ipc: http://ipc.localhost`，控制台错误由 6 条降到 0）；气泡与角色窗口初始化失败后不重试（新增 `src/core/retry.ts` 退避重试，上限 8 次）。`pnpm gate` 236 测试、`pnpm test:rust` 77 测试、`pnpm e2e` 46 项全绿；重新打包安装后复测：气泡入口可开工作台、控制台错误 0、角色状态序列完整。失败态（`没接上`＋去色）仅在预览版截图目视，未在安装版复测。

## T15i 原文链接与失败输入保留（安装版实测暴露）

- 范围：`openspec/specs/roundtable/spec.md`、`src-tauri/src/commands.rs`、`src-tauri/src/lib.rs`、`src/shell/shellApi.ts`、`src/app/ExperienceDetail.tsx`、`src/chat/live.ts`、`src/chat/useLiveChat.ts`、`tests/chat-live.test.ts`、`openspec/changes/001-golden-path/tasks.md`
- 产出：「打开原文」改为经受校验的应用内命令用系统默认浏览器打开，不再依赖窗口内新开页；非法或缺失链接如实提示且不启动进程；对话失败后输入框保留用户输入
- 验收：`pnpm gate`、`pnpm test:rust`、`pnpm e2e` 全绿；安装版复测「打开原文」能拉起浏览器、失败后输入框仍有原文
- 禁止：给前端开放通用 shell 或任意进程启动；把应用窗口导航到外部页面；用假成功掩盖打开失败；改测试迁就实现
- Route：标准
- **状态：已完成 2026-12-04**　新增 `open_external`（只接受公开网页链接、只允许工作台调用，非法链接 `INVALID_LINK`、气泡 `WINDOW_SCOPE`）与详情内按钮；失败后输入框保留用户原文，且只在本窗口发起的发送失败时回填（避免污染工作台的搜索框）。`pnpm gate` 238 测试、`pnpm test:rust` 80 测试、`pnpm e2e` 46 项全绿；0.1.4 安装版复测：气泡发送、取消、失败、三秒解释与原文链接均通过（原文链接由系统默认浏览器打开，应用窗口不跳转）。

## T15j 托盘退出必须真正结束应用

- 范围：`src-tauri/src/tray.rs`、`openspec/changes/001-golden-path/tasks.md`
- 产出：托盘「退出」后应用进程结束、托盘图标消失（现有规格已要求，属实现违规）
- 验收：`pnpm gate`、`pnpm test:rust`、`pnpm e2e` 全绿；安装版实测点击托盘「退出」后进程在数秒内结束
- 禁止：把退出改成仅隐藏窗口；用假状态掩盖未退出；改测试迁就实现
- Route：标准
- **状态：已完成 2026-12-04**　托盘「退出」在 `app.exit(0)` 之外增加 800 毫秒兜底强制结束；0.1.5 安装版复测：点击「退出」后进程 1 秒内结束、角色窗口消失。同轮补测通过：尺寸三档、「总在最前」开关、「限制在任务栏上方」、减少动态效果（素材由动图切为静态首帧且保留状态文字）。

## T16 规格先行：记忆与首启的界面行为

- 范围：`openspec/specs/memory/spec.md`、`openspec/specs/onboarding/spec.md`、`openspec/specs/companion-shell/spec.md`、`openspec/changes/001-golden-path/design.md`、`openspec/changes/001-golden-path/tasks.md`
- 产出：记忆的界面确认/维护/依据可见/结构化事实来源/本地边界；首启的工作台内面板、无配置要求、推荐如实、进度可恢复、兴趣成候选；壳层的界面位置与危险操作范围；design 的接线小节；本轮 T16—T22 任务卡
- 验收：`pnpm sdd` PASS；规格全文无技术词；每条需求含 SHALL 与至少一个场景
- 禁止：规格出现实现词或传输/存储实现；把推荐圆桌写成当前可见；放宽「推荐只来自正式圆桌」；改代码
- Route：严格
- **状态：已完成 2026-12-04**　三份规格补界面行为需求与场景，`design.md` 增接线小节，本轮任务卡入列；`pnpm sdd` PASS（8 规格 / 71 需求 / 194 场景 / 20 任务）。

## T17 本地快照扩展（记忆与首启可恢复）

- 范围：`src/memory/parse.ts`（新）、`src/memory/index.ts`、`src/onboarding/parse.ts`（新）、`src/onboarding/index.ts`、`src/app/workspaceStorage.ts`、`tests/workspace-storage.test.ts`、`tests/memory-parse.test.ts`（新）、`tests/onboarding-parse.test.ts`（新）
- 产出：本地快照版本升到 3 并新增记忆与首启两个字段；两个严格校验器；新字段损坏时字段级回退，其余本地状态保留
- 验收：`pnpm test -- workspace-storage memory-parse onboarding-parse`；全量 `pnpm gate`
- 禁止：持久化未确认候选；保存敏感原文；改记忆与首启规则层既有行为；为迁就实现改断言（版本不符用例的版本号必须由 3 改为 4）
- Route：严格
- **状态：已完成 2026-12-04**　本地快照升到版本 3 并字段级回退；两个严格校验器入列；`tests/workspace-storage.test.ts` 的版本不符用例改为 4（规格变更）；`pnpm gate` 249 测试全绿。

## T18 记忆事实与召回上下文（纯函数）

- 范围：`src/app/memoryFacts.ts`（新）、`src/app/memoryRecall.ts`（新）、`src/app/toolState.ts`、`tests/memory-wiring.test.ts`（新）
- 产出：从首启兴趣与实践记录构造记忆事实的纯函数（超长或敏感返回空，不截断）；把召回命中拼成上下文文本的纯函数（空命中返回空串）
- 验收：`pnpm test -- memory-wiring`；全量 `pnpm gate`
- 禁止：引入模型调用、向量检索或聊天文本挖掘；截断用户原文；把未确认候选拼进上下文；引入组件依赖；新增依赖
- Route：严格
- **状态：已完成 2026-12-04**　`memoryFacts.ts`（兴趣与实践两条结构化事实，敏感或超长返回空不截断）、`memoryRecall.ts`（上下文拼装与作用域/层文案）入列；`toolState.ts` 导出 `queryTokens` 供复用；`pnpm gate` 257 测试全绿。

## T19 记忆界面：候选确认、维护与来源接线

- 范围：`src/app/useMemory.ts`（新）、`src/app/MemorySection.tsx`（新）、`src/app/SettingsDrawer.tsx`、`src/app/Workbench.tsx`、`src/app/tool.css`
- 产出：设置抽屉的记忆区（待确认确认/拒绝、已确认查看/修改/删除、清空走应用内确认面板）；实践记录成功后生成候选；左栏待确认数量提示
- 验收：`pnpm gate`；`pnpm e2e` 现有断言不回归；最小窗口截图无溢出
- 禁止：候选自动写入；原生弹窗；新增页面、主题或动效；回显被拒原文；新增与现有断言同名的按钮、勾选框或标签页
- Route：严格
- **状态：已完成 2026-12-04**　`useMemory.ts` 与 `MemorySection.tsx` 入列并接入设置抽屉；实践记录成功后生成候选；左栏待确认提示；左栏改为纵向弹性布局以容纳新增行；`pnpm gate` 257 测试、`pnpm e2e` 现有断言不回归。

## T20 记忆依据条与仅本次忽略

- 范围：`src/app/Workbench.tsx`、`src/app/AskPanel.tsx`、`src/app/tool.css`、`tests/memory-wiring.test.ts`
- 产出：提问前召回至多 5 条并拼入上下文；对话区依据条与「仅本次忽略」；无命中或未配置模型时不显示
- 验收：`pnpm gate`；`pnpm e2e` 补「未配置模型时不显示依据条」；源码版实测走通召回与忽略
- 禁止：改用户消息或会话历史；把记忆写成社区来源；编造「你之前说过」；超过 5 条；把仅本次忽略说成跨会话或跨重启
- Route：严格
- **状态：已完成 2026-12-04**　提问前召回并拼入上下文；对话区依据条与「仅本次忽略」入列；未配置模型时不显示；`pnpm gate` 258 测试、`pnpm e2e` 全绿。

## T21 首启面板接线

- 范围：`src/app/useOnboarding.ts`（新）、`src/app/OnboardingPanel.tsx`（新）、`src/app/Workbench.tsx`、`src/app/tool.css`、`tests/onboarding-wiring.test.ts`（新）
- 产出：工作台左栏顶部可跳过首启面板（问候 → 单问兴趣 → 如实推荐或轻提示 → 示例问题只填入提问框）；兴趣生成至多一条候选；进度持久化；修正设置里的版本文案
- 验收：`pnpm gate`；`pnpm e2e` 新增首启断言；最小窗口下面板打开无横向溢出
- 禁止：改首启状态机的匹配规则或其测试；面板出现模型、密钥、Agent、MCP 等术语；强制配置；自动发送示例问题；在气泡或角色窗加首启；新增页面、主题、动效或倒计时
- Route：标准
- **状态：已完成 2026-12-04**　`useOnboarding.ts` 与 `OnboardingPanel.tsx` 入列并挂在左栏顶部；兴趣生成至多一条候选；设置里的版本文案修正为 0.1.5；`pnpm gate` 264 测试全绿。

## T22 端到端断言、文档与口径同步

- 范围：`scripts/e2e/golden-path.mjs`、`docs/00-索引与决策记录.md`、`docs/05-UIUX开发规范.md`、`docs/06-开发实施规范.md`、`docs/07-交接说明.md`、`docs/运行说明.md`、`site/index.html`、`openspec/changes/001-golden-path/tasks.md`
- 产出：首启与记忆的端到端断言；六份文档与下载页口径同步（源码已接入、0.1.5 安装包不含、关键词召回、只存本机、推荐为空、命令属后续任务）
- 验收：`pnpm gate`、`pnpm e2e` 全绿；文档与实现逐条一致
- 禁止：把未实现写成已实现；把本地存储写成落库；把关键词召回写成语义召回；把干净机验收写成已通过；把 0.1.5 安装包写成含新功能；为迁就实现改测试
- Route：标准
- **状态：已完成 2026-12-04**　e2e 增至 70 项（首启与记忆全链路断言）；`docs/00`、`docs/05` §0、`docs/06`、`docs/07`、`docs/运行说明.md`、`site/index.html` 口径同步为「源码已接入、0.1.5 安装包不含」。

## T23 规格先行：实践反馈回流文本

- 范围：`openspec/specs/roundtable/spec.md`、`openspec/changes/001-golden-path/design.md`、`openspec/changes/001-golden-path/tasks.md`
- 产出：roundtable 规格新增「实践反馈可整理为可回应的文本」（生成、编辑与复制、不自动发布、条件不足不生成、文本不保存）；design 增「实践反馈回流文本」小节；本轮 T23—T25 任务卡
- 验收：`pnpm sdd` PASS；规格全文无技术词；每条需求含 SHALL 与至少一个场景
- 禁止：规格出现实现词或传输/存储实现；把反馈文本写成已发布或已回应；改代码
- Route：严格
- **状态：已完成 2026-12-04**　roundtable 规格新增一条需求与五个场景，design 增接线小节，本轮任务卡入列；`pnpm sdd` PASS（8 规格 / 72 需求 / 199 场景 / 23 任务）。

## T24 反馈文本生成与界面接入

- 范围：`src/app/feedbackText.ts`（新）、`src/app/ExperienceDetail.tsx`、`src/app/tool.css`、`tests/feedback-text.test.ts`（新）
- 产出：从实践记录与经验条目生成反馈文本的纯函数（缺原文链接返回空，不代填占位）；详情面板新增生成、可编辑文本、复制与如实说明
- 验收：`pnpm test -- feedback-text`；全量 `pnpm gate`
- 禁止：自动发布、自动评论或自动私信；把缺失链接写成占位内容；持久化反馈文本；新增页面、主题或动效；新增与现有断言同名的按钮、勾选框或标签页
- Route：严格
- **状态：已完成 2026-12-04**　`feedbackText.ts` 复用 `renderFeedbackText` 并在缺原文链接时返回空；详情面板新增生成、可编辑文本、复制与如实说明；`tests/feedback-text.test.ts` 5 例；`pnpm gate` 269 测试全绿。

## T25 端到端断言、文档与口径同步

- 范围：`scripts/e2e/golden-path.mjs`、`docs/00-索引与决策记录.md`、`docs/07-交接说明.md`、`docs/运行说明.md`、`site/index.html`、`openspec/changes/001-golden-path/tasks.md`
- 产出：反馈文本的端到端断言；文档口径同步（源码已接入、0.1.5 安装包不含、文本不保存、不自动发布）
- 验收：`pnpm gate`、`pnpm e2e` 全绿；文档与实现逐条一致
- 禁止：把未实现写成已实现；把反馈文本写成已回到原回答；把 0.1.5 安装包写成含新功能；为迁就实现改测试
- Route：标准
- **状态：已完成 2026-12-04**　e2e 增至 81 项（反馈文本七字段、整理声明、不自动发布说明、可编辑、剪贴板写入、重启后不恢复）；`docs/00`、`docs/07`、`docs/运行说明.md`、`site/index.html` 口径同步为「源码已接入、0.1.5 安装包不含」。

## T26 评审材料口径补齐（docs/03、docs/04）

- 范围：`docs/03-安全架构与验收.md`、`docs/04-部署与发布.md`、`openspec/changes/001-golden-path/tasks.md`
- 产出：RTM 口径段与评审体验路径不再声称记忆/首启「未接入」，改为「源码已接入、当前安装包不含」；测试数字与当前门禁一致
- 验收：`pnpm sdd` PASS；docs/03、docs/04 与 `docs/00` 第二节口径一致
- 禁止：把未出包的功能写成当前安装包已有；把规则层自动化写成 RTM 通过；把干净机验收写成已通过
- Route：标准
- **状态：已完成 2026-12-05**　docs/03 RTM 口径段与 docs/04 评审路径改为「源码已接入、当前安装包不含」，测试数字与门禁一致（269 / 80 / 81）；`pnpm sdd` PASS。

## T27 0.1.6 重新打包（记忆、首启与反馈文本随包发布）

- 范围：`package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src/app/Workbench.tsx`、`release/0.1.6/`（构建产物，已 git 忽略）
- 产出：版本号升到 0.1.6；`pnpm tauri build` 出 NSIS 安装包；免安装 zip 与目录、`SHA256SUMS.txt`；设置里的版本文案与包一致
- 验收：`pnpm gate`、`pnpm test:rust`、`pnpm e2e` 全绿；安装包与 zip 的 SHA256 同时写入 `SHA256SUMS.txt` 与下载页；`certutil` 独立复核一致
- 禁止：改功能代码；覆盖已发布的 0.1.5 产物；把干净机验收写成已通过；把未接入能力写进随包说明
- Route：标准
- **状态：已完成 2026-12-05**　版本升到 0.1.6 并出包：`看山·共进_0.1.6_x64-setup.exe`（10,080,643 字节，SHA256 `8899cf4b…480d`）与免安装 zip（10,956,419 字节，SHA256 `e359605a…db02`），`certutil` 与 `sha256sum` 独立复核一致；`release/0.1.6/` 含产物、`SHA256SUMS.txt`、运行说明与下载页；设置里的版本文案为 v0.1.6。`pnpm gate` 270 测试、`pnpm test:rust` 80 测试、`pnpm e2e` 82 项全绿。

## T28 0.1.6 安装版实测与交付材料同步

- 范围：`docs/00-索引与决策记录.md`、`docs/03-安全架构与验收.md`、`docs/04-部署与发布.md`、`docs/07-交接说明.md`、`docs/运行说明.md`、`site/index.html`、`release/0.1.6/`（下载页与运行说明）、`openspec/changes/001-golden-path/tasks.md`
- 产出：安装版实测首启、记忆候选确认与依据条、反馈文本生成与复制、对话链路回归；文档与下载页改为「0.1.6 安装包已含记忆、首启与反馈文本」，仍如实标注未接入项与干净机未验收
- 验收：安装版实测通过并逐条记录；文档与实现逐条一致；`pnpm sdd` PASS
- 禁止：把未实现写成已实现；把干净机验收写成已通过；把安装版实测写成 RTM 全部通过；把关键词召回写成语义召回
- Route：标准
- **状态：已完成 2026-12-05**　安装版实测（全新配置目录 + 本地 mock）：首启全流程、实践记录与两条候选、反馈文本七字段与复制、版本文案 v0.1.6、确认两条候选、模型保存与鉴权连通、依据条 2 条、模型请求体含记忆、仅本次忽略、清除密钥、页面与控制台错误 0、无外部请求；重启后恢复实践与已确认记忆、不恢复候选与反馈文本。`docs/00`、`docs/03`、`docs/04`、`docs/07`、`docs/运行说明.md`、`site/index.html` 与 `release/0.1.6/` 已同步为「0.1.6 已含记忆、首启与反馈文本」，仍如实标注干净机未验收与未接入项。

## T29 设置抽屉各区遮挡修复（0.1.6 安装版实测暴露）

- 范围：`openspec/specs/companion-shell/spec.md`、`src/app/tool.css`、`scripts/e2e/golden-path.mjs`、`openspec/changes/001-golden-path/tasks.md`
- 产出：抽屉各区按内容高度排布并在抽屉内纵向滚动，模型区控件不再被记忆区覆盖；e2e 增加「模型保存控件不被遮挡」断言
- 验收：`pnpm gate`、`pnpm e2e` 全绿；重新出包后安装版在两条已确认记忆下可保存模型配置并测试连接
- 禁止：新增页面、主题或动效；改测试迁就实现；把未修复状态写成已修复；顺带调整其他区域视觉
- Route：标准
- **状态：已完成 2026-12-05**　抽屉由 `grid-template-rows: auto minmax(0, 1fr)` 改为纵向弹性布局并在抽屉内滚动；e2e 新增「设置抽屉控件不被其他区遮挡」断言——修复前在旧安装包上该判定报出保存/清除 Key/测试三处被记忆项覆盖，修复后通过；重新出包后安装版在两条已确认记忆下可保存模型配置并测试连接。

## T30 记忆召回大小写不一致修复（0.1.6 安装版实测暴露）

- 范围：`openspec/specs/memory/spec.md`、`src/memory/store.ts`、`tests/memory.test.ts`、`openspec/changes/001-golden-path/tasks.md`
- 产出：召回的关键词匹配与经验列表过滤一致（不区分大小写）；回归测试覆盖「关键词与问题仅大小写不同仍召回」
- 验收：`pnpm gate`、`pnpm e2e` 全绿；重新出包后安装版提问含「Blender」时显示依据条且模型请求体包含记忆
- 禁止：把召回改成语义召回；放宽作用域或 5 条预算；改测试迁就实现；顺带改动记忆其他行为
- Route：严格
- **状态：已完成 2026-12-05**　`src/memory/store.ts` 的 `relevance` 改为大小写不敏感（与经验列表过滤一致）；`tests/memory.test.ts` 新增「关键词与问题仅大小写不同时仍可召回」——旧实现下该用例失败、修复后通过；重新出包后安装版问「Blender …」显示依据条 2 条且模型请求体包含已确认记忆。

## T31 左栏内容溢出并被详情覆盖修复（0.1.6 安装版实测暴露）

- 范围：`openspec/specs/companion-shell/spec.md`、`src/app/tool.css`、`scripts/e2e/golden-path.mjs`、`scripts/verify-install.mjs`（新，安装版验收脚本）、`openspec/changes/001-golden-path/tasks.md`
- 产出：提问框、依据条与对话消息在左栏内完整显示，不再覆盖右侧详情；e2e 增加左栏不溢出断言；安装版验收脚本固化首启、记忆、反馈文本、对话与布局断言，供本机与干净机复用
- 验收：`pnpm gate`、`pnpm e2e` 全绿；安装版在依据条与对话消息同时存在时无左栏溢出、无覆盖详情
- 禁止：新增页面、主题或动效；把长文案改成截断用户原文；改测试迁就实现；把未验证状态写成已验证
- Route：严格
- **状态：已完成 2026-12-05**　在 0.1.6 上复现：布局断言报出 `.tool-ask-input right=371 > 左栏 320`、`.tool-ask-bar/.tool-memory-basis/.tool-thread right=353 > 320`、左栏 `scrollWidth=371 / clientWidth=319`；根因为 `.tool-ask` 隐式网格轨道按 min-content 撑到 341px（省略号提示 `white-space: nowrap` 的整行宽度计入 min-content）且输入框为 content-box。修复为 `grid-template-columns: minmax(0, 1fr)` + `.tool-ask > * { min-width: 0 }` + 输入框 `box-sizing: border-box`；在运行中的旧包注入该 CSS 验证轨道回到 295.2px、左栏 `scrollWidth 319 = clientWidth 319`。新增 `scripts/verify-install.mjs`（fresh/restart，含左栏不溢出与不覆盖详情断言）与 e2e 4 条左栏断言；0.1.7 安装版两阶段全绿。

## T32 0.1.7 重新打包、安装版实测与交付同步

- 范围：`package.json`、`src-tauri/tauri.conf.json`、`src/app/Workbench.tsx`、`release/0.1.7/`（构建产物，已 git 忽略）、`docs/00-索引与决策记录.md`、`docs/03-安全架构与验收.md`、`docs/04-部署与发布.md`、`docs/07-交接说明.md`、`docs/运行说明.md`、`site/index.html`、`openspec/changes/001-golden-path/tasks.md`
- 产出：版本升到 0.1.7 并出包（含 T31 布局修复）；安装版用 `scripts/verify-install.mjs` 走完首启、记忆、反馈文本、对话与布局断言；文档与下载页同步到 0.1.7
- 验收：`pnpm gate`、`pnpm test:rust`、`pnpm e2e` 全绿；`node scripts/verify-install.mjs fresh` 与 `restart` 全绿；安装包与 zip 的 SHA256 写入 `SHA256SUMS.txt` 并双工具复核
- 禁止：覆盖已发布的 0.1.6 产物；把干净机验收写成已通过；把未接入能力写进随包说明；把预览环境断言写成覆盖了长依据提示
- Route：标准
- **状态：已完成 2026-12-05**　版本升到 0.1.7 并出包：`看山·共进_0.1.7_x64-setup.exe`（10,075,738 字节，SHA256 `d46727ec…6582`）与免安装 zip（10,956,429 字节，SHA256 `f67e5d89…c9b4`），`certutil` 与 `sha256sum` 复核一致；`release/0.1.7/` 含产物、`SHA256SUMS.txt`、运行说明与下载页。安装版 `fresh`（含布局断言）与 `restart` 全绿；`pnpm gate` 270 测试、`pnpm test:rust` 80 测试、`pnpm e2e` 86 项全绿；文档与下载页同步到 0.1.7，干净机仍未验收。

## 停止规则

1. 同一任务连续两轮测试仍红 → 回滚该任务提交，重写规格或拆任务。
2. 单任务 diff 超过 400 行 → 立即拆分，不合并。
3. 出现跨任务文件冲突 → 先合并已绿任务，再重开分支。
4. 任何“为了让测试过而改测试” → 直接判定失败。

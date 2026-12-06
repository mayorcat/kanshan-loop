# 任务清单：004-ui-polish

规则：任务范围彼此独立；不得改动任务卡范围外文件。每张卡完成后必须重新出包，并运行 `verify-install fresh` 与 `verify-install restart`。

## T33 首启面板 960 宽排布（体验-01）

- 范围：`src/app/tool.css`、`src/app/Workbench.tsx` 或首启相关组件；若补断言，加 `scripts/e2e/golden-path.mjs`
- 产出：960 宽下示例问题尽量单行截断或换更短文案；「完成 / 跳过」与示例问题之间增加一档间距
- 验收：`pnpm.cmd gate`、`pnpm.cmd e2e` 全绿；960 宽下目视/截图示例问题不压迫控制按钮；改完必须重出包并跑 `verify-install fresh` 与 `restart`
- 禁止：改首启业务逻辑；新增页面、主题或动效；改测试迁就实现
- Route：标准
- 状态：暂缓 2026-12-05 —— 本轮不改，观感收益不足；示例问题文案不得改动（verify-install 依赖定位）。

## T35 依据条与处理按钮分行（体验-03）

- 范围：`src/app/tool.css`，可能含 `src/app/Workbench.tsx` DOM 结构；若补回归，加 `scripts/e2e/golden-path.mjs`
- 产出：依据条独占一行并允许换行；「让看山处理」按钮另起一行或右对齐，不再与依据条争同一行宽度
- 验收：`pnpm.cmd gate`、`pnpm.cmd e2e` 全绿；960 宽下依据条可读、按钮完整可点；改完必须重出包并跑 `verify-install fresh` 与 `restart`
- 禁止：连续多次点击增加缓存或被忽略；改依据条调用逻辑；新增页面或动效
- Route：标准
- 状态：待开始

## T36 依据条文案区分「记忆」与「来源」（体验-06）

- 范围：工作台依据条组件、`src/app/Workbench.tsx`、`scripts/e2e/golden-path.mjs`；相关测试如有必要则补 `tests/`（不改记忆规则与召回）
- 产出：依据条明确标示记忆，例如「本次依据 · 你的记忆（N 条）」，让用户能区分记忆依据与来源标题/作者
- 验收：`pnpm.cmd gate`、`pnpm.cmd e2e` 全绿；确认候选后提问，依据条不再被误读为右侧经验作者引用；受影响的 e2e 断言只允许把旧文案替换成新文案，不得删除断言或放宽条件；改完必须重出包并跑 `verify-install fresh` 与 `restart`
- 禁止：改变召回逻辑；把关键词召回写成语义召回；去掉或改弱「仅本次忽略」；改测试迁就实现
- Route：严格
- 状态：待开始

## T39 首启尾步三行闭环指引

- 范围：`openspec/specs/onboarding/spec.md`、`openspec/changes/004-ui-polish/tasks.md`、`src/app/OnboardingPanel.tsx`、`scripts/e2e/golden-path.mjs`
- 产出：首启尾步固定渲染三行闭环指引（挑经验 → 我试过 → 生成反馈文本），不新增页面、不加按钮
- 验收：`pnpm.cmd gate`、`pnpm.cmd e2e` 全绿；e2e 断言首启尾步显示三行动作且文案不含「模型|密钥|Key|Agent|MCP」
- 禁止：改 `src/onboarding/flow.ts`；改首启流程、推荐逻辑、记忆或召回；新增按钮、动效或页面；把说明做成阻断跳过的引导层
- Route：标准
- 状态：待开始

## T40 验收入口自包含：新增 `scripts/mock-openai.mjs`

- 范围：`scripts/mock-openai.mjs`（新）、`scripts/verify-install.mjs`（仅补说明时）、`docs/运行说明.md`（如需同步）
- 产出：仓库内提供 verify-install 依赖的 OpenAI 兼容 mock 服务——监听 `127.0.0.1:47821`；支持 `GET /v1/models` 与 `POST /v1/chat/completions`（SSE 分块，末行 `data: [DONE]`）；文件头写明启动命令、端口、关闭方式，并注明「仅用于本地验收，不代表真实第三方端点」
- 验收：`pnpm.cmd gate` 全绿；启动后 `GET /v1/models` 返回 `mock-model`；`node scripts/verify-install.mjs fresh` 与 `restart` 可用该 mock 跑通
- 禁止：写入任何真实 Key、令牌或环境变量；监听非本机地址；改变 verify-install 的断言语义；在文档里把 mock 说成真实第三方端点
- Route：标准
- 状态：待开始

## T41 出 0.1.8：版本、出包与交付同步

- 范围：`package.json`、`src-tauri/tauri.conf.json`、`src/app/Workbench.tsx`（关于文案）、`release/0.1.8/`（构建产物，git 忽略）、`site/index.html`、`docs/运行说明.md`、`docs/00-索引与决策记录.md`（版本行）
- 产出：版本四处升到 0.1.8；NSIS 安装包、免安装 zip 与 `SHA256SUMS.txt`（certutil 与 sha256sum 双工具复核）；下载页与运行说明同步到 0.1.8；安装版跑 verify-install 两阶段
- 验收：`pnpm.cmd gate`、`pnpm.cmd test:rust`、`pnpm.cmd e2e` 全绿；`pnpm.cmd build` 与 `pnpm.cmd tauri build` 成功；安装版 `verify-install fresh` 与 `restart` 全 PASS；设置 → 关于显示 v0.1.8；改完必须重出包并跑 `verify-install fresh` 与 `restart`
- 禁止：覆盖 0.1.6/0.1.7 产物；把干净机验收写成已通过；只出包不跑安装版验收；改功能代码
- Route：标准
- 状态：待开始

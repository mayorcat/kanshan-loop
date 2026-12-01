# 项目约定（openspec/project.md）

## 是什么

「看山·共进」：知乎黑客松 S3 参赛作品，赛道 02「AI × 陪伴与交互 / 社区 × 数字伙伴」。
Windows 桌面数字伙伴，安装即用，任务默认本地完成，不依赖第三方 Agent。

产品文档：`docs/00` 索引、`docs/01` 产品 PRD、`docs/02` 知乎化与圆桌、`docs/03` 安全与验收。
开发基线：`docs/05` UI/UX 规范、`docs/06` 开发实施规范；当前视觉冻结为「01 书桌陪伴 × 02 助手工作台」。

## 技术基线

| 层 | 选型 |
|---|---|
| 桌面壳 | Tauri 2 + Rust（单实例，唯一状态所有者） |
| 前端 | React 19 + TypeScript + Vite + pnpm |
| 状态/存储 | SQLite（本地记忆、会话、圆桌缓存） |
| 模型 | 小模型负责闲聊，强模型负责任务；Key 只在 Rust 侧或网关 |
| 工具 | 内置 MCP/连接器宿主；第三方本地 MCP 经受控通道接入（Blender 为首个示例，不自动下载） |

## 确定性命令

```bash
pnpm install
pnpm typecheck      # tsc --noEmit
pnpm lint           # eslint
pnpm test           # vitest run
cargo test --manifest-path src-tauri/Cargo.toml
```

## 风险路由（按影响范围选择流程深度）

| 场景 | Route | 要求 |
|---|---|---|
| 文案、样式、动画参数 | 轻量 | 基本测试 + 速审 |
| 单个模块内的行为变更 | 标准 | 完整 spec + 测试先行 + 门禁 |
| 权限、Blender 写操作、记忆读写、网关凭证 | 严格 | 全套 + 审计日志 + 可回滚 + 人工逐条审查 |

## 规格写作约定

- `specs/` 只写**行为**，不写技术实现（不出现 Tauri、SQLite、React 等）。
- 每条需求用 `SHALL`，每个场景用 `- **WHEN** … - **THEN** …`，必须可被测试复现。
- 技术选择写在 `changes/<id>/design.md`，不写进 spec。
- 范围外的事写进 `Out of Scope`，不留在正文。

## 三条不可让渡的判断

1. 视觉可游戏化，事实不可游戏化：任何展示为事实的内容必须能回到原文。
2. 权限不分布式：圆桌席位只能贡献内容，工具与权限只由桌主声明。
3. 没有来源就不生成事实性对抗：素材不足时降级，不补造双方观点。

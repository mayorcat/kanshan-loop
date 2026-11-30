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

- 范围：`src-tauri/`（窗口、托盘、单实例）、`src/shell/`
- 产出：单实例、可拖动、可置顶、可限制任务栏区域；关闭窗口不退出进程
- 验收：`cargo test --manifest-path src-tauri/Cargo.toml` + 手动清单（拖动/置顶/托盘）
- 禁止：给前端开放通用 shell 或任意文件读写
- Route：轻量

## T3 双入口与幂等升级

- 范围：`src/chat/`、`src/task/`
- 产出：轻聊与深度任务共享会话；升级用幂等键，重复点击不产生第二个任务
- 验收：`pnpm test -- task-upgrade`
- 禁止：重放已完成的工具调用；跨模块偷改任务状态
- Route：标准

## T4 首响时延与收尾时刻

- 范围：`src/companion/`
- 产出：300ms 内本地反应；3 秒未出结果给解释性短句；成功后 5 秒收尾、可被任意输入打断
- 验收：`pnpm test -- pacing`（断网 + 慢响应用例）
- 禁止：依赖网络产生首帧反应；显示虚构进度百分比
- Route：标准

## T5 圆桌数据与详情页

- 范围：`src/roundtable/`、`src/data/schema.ts`
- 产出：桌主/席位/共识/分歧四类数据可读写；详情页第一屏出现分歧数；收藏与启用分离
- 验收：`pnpm test -- roundtable`（含席位越权拒绝用例）
- 禁止：展示下载量、评分、虚构参与人数
- Route：严格

## T6 经验卡五要素

- 范围：`src/experience/`
- 产出：五要素渲染与缺失标注；原文/概述/建议分区；概述无法回溯时降级
- 验收：`pnpm test -- experience-card`（20 条固定样本）
- 禁止：改写摘录后冒充原文；猜测缺失作者
- Route：标准

## T7 Blender 连接器：只读与复制

- 范围：`src-tauri/connector/blender/`
- 产出：配对、只读预检、复制预览、确认执行、前后差异校验
- 验收：`cargo test --manifest-path src-tauri/Cargo.toml -- blender`
- 禁止：任意脚本、通用接口转发、未预览直接写；参数拼接
- Route：严格（须人工逐条审查）

## T8 记忆：确认写入与召回

- 范围：`src/memory/`
- 产出：候选提炼、写入前确认、跨会话召回、查看/修改/删除
- 验收：`pnpm test -- memory`（两次启动脚本，断言不重复询问）
- 禁止：静默写入；保存屏幕图像、密钥、完整敏感聊天
- Route：严格

## T9 首启第一分钟

- 范围：`src/onboarding/`
- 产出：角色先说话、单问兴趣、推荐圆桌、示例问题可点击；任一步可跳过
- 验收：`pnpm test -- onboarding` + 干净机计时
- 禁止：出现模型/Key/Agent/MCP 术语；强制配置
- Route：标准

## T10 端到端冒烟与演示脚本

- 范围：`scripts/e2e/`、`docs/demo.md`
- 产出：一条命令跑完黄金路径；失败时输出实际状态
- 验收：`pnpm e2e`（干净机一次通过）
- 禁止：用假数据替换真实链路；用录屏代替可运行 demo
- Route：标准

## T11 打包与发布

- 范围：`src-tauri/tauri.conf.json`、`site/`、`docs/运行说明.md`
- 产出：NSIS 安装包（`embedBootstrapper`、`currentUser`）+ 免安装 zip + 公网下载页 + 校验和
- 验收：在无 Node/Rust/本项目缓存的干净 Windows 上安装并走完黄金路径；`certutil -hashfile … SHA256` 与页面一致
- 禁止：放无效的“在线体验”按钮；用自签证书掩盖未签名；跳过 zip 兜底
- Route：标准（发布前人工逐条走查 `04-部署与发布.md` 第七节）

---

## 停止规则

1. 同一任务连续两轮测试仍红 → 回滚该任务提交，重写规格或拆任务。
2. 单任务 diff 超过 400 行 → 立即拆分，不合并。
3. 出现跨任务文件冲突 → 先合并已绿任务，再重开分支。
4. 任何“为了让测试过而改测试” → 直接判定失败。

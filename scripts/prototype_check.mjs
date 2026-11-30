import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const edgePath = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const executablePath = process.env.EDGE_PATH || (existsSync(edgePath) ? edgePath : undefined);
const prototypeUrl = new URL("../prototype/v2.html", import.meta.url).href;
const screenshots = resolve(projectRoot, ".workbuddy/tmp");
await mkdir(screenshots, { recursive: true });

const browser = await chromium.launch({ executablePath, headless: true });
const errors = [];
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
page.on("pageerror", error => errors.push(error.message));

try {
  const active = name => expect(page.locator(`[data-page="${name}"]`)).toBeVisible();
  const go = name => page.locator(`.nav [data-go="${name}"]`).click();

  await page.goto(`${prototypeUrl}#today`);
  await active("today");
  await page.screenshot({ path: resolve(screenshots, "v2-final-today.png") });

  // 黄金路径：继续任务 → 对话 → 执行 → 实践 → 本地草稿。
  await page.getByRole("button", { name: "回到执行单" }).click();
  await active("workbench");
  await expect(page.locator("#taskStatus")).toHaveText("等待你确认");
  await go("chat");
  await page.locator("#chatInput").fill("改成复制 3 个，间距 1.5 米");
  await page.locator('[data-action="send-chat"]').click();
  await expect(page.locator("#thread .message.user").last()).toContainText("改成复制 3 个");
  await page.locator('#thread [data-action="to-workbench"]').last().click();
  await page.locator('[data-action="execute-task"]').click();
  await expect(page.locator("#taskResult")).toBeVisible();
  await page.locator('[data-action="feedback"]').click();
  await expect(page.locator("#draftDialog")).toBeVisible();
  await page.locator('[data-result="部分有用"]').click();
  await expect(page.locator("#draftText")).toHaveValue(/结果：部分有用/);
  await page.locator('[data-action="save-draft"]').click();
  await go("library");
  await expect(page.locator("#draftLibrary")).toBeVisible();
  await expect(page.locator("#draftLibraryTitle")).toHaveText("一次 Blender 等距复制实践");

  // 收藏、订阅与启用独立，4.3 不可核验时不推荐执行。
  await go("roundtable");
  await page.locator('[data-action="save-table"]').click();
  await expect(page.locator("#saveTable")).toContainText("已收藏");
  await page.locator('[data-action="subscribe-table"]').click();
  await expect(page.locator("#subscribeTable")).toHaveText("已订阅");
  await page.locator(".round-aside [data-action=\"enable-table\"]").click();
  await expect(page.locator("#permissionDialog")).toBeVisible();
  await page.locator('[data-action="confirm-enable"]').click();
  await expect(page.locator(".round-aside [data-action=\"enable-table\"]")).toContainText("已启用");
  await page.locator("#versionSelect").selectOption("4.3");
  await expect(page.locator("#versionNote")).toContainText("不替你选择执行路径");
  await page.screenshot({ path: resolve(screenshots, "v2-final-table.png") });

  // 小话题不硬造圆桌；收回权限后执行被阻止。
  await go("topics");
  await page.locator('[data-topic="small"]').click();
  await expect(page.locator('[data-topic-panel="small"]')).toContainText("这里暂时没有圆桌");
  await go("settings");
  await page.locator('[data-setting="apps"]').click();
  await page.locator("#blenderPermission").selectOption("只读");
  await go("workbench");
  await page.locator('[data-action="undo-task"]').click();
  await page.locator('[data-action="execute-task"]').click();
  await expect(page.locator("#taskResult")).toBeHidden();
  await expect(page.locator("#toast")).toContainText("不是可读可改");

  // 工坊、合集与全局命令面板。
  await go("workshop");
  await active("workshop");
  await page.locator('[data-page="workshop"] [data-go="collection"]').first().click();
  await active("collection");
  await page.locator('[data-action="subscribe-collection"]').click();
  await expect(page.locator("#subscribeCollection")).toHaveText("已订阅");
  await page.keyboard.press("Control+k");
  await expect(page.locator("#commandDialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#commandDialog")).toBeHidden();
  const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);

  // 发现搜索、无经验转提问、移动端主要导航与横向溢出。
  await go("discover");
  await page.locator("#discoverSearch").fill("没有匹配的内容");
  await page.locator('[data-action="discover-search"]').click();
  await expect(page.locator(".feed-item.on")).toHaveCount(0);
  await page.locator('[data-action="question-draft"]').first().evaluate(button => button.click());
  await expect(page.locator("#questionDialog")).toBeVisible();
  await page.locator('[data-action="save-question"]').click();
  await go("library");
  await expect(page.locator("#draftLibraryTitle")).toHaveText("Blender 4.3 实例旋转：提问草稿");

  const responsive = [];
  for (const width of [360, 768, 1280, 1600]) {
    const other = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    other.on("pageerror", error => errors.push(error.message));
    await other.goto(`${prototypeUrl}#today`);
    if (width === 360) {
      await other.locator('.mobile-bar [data-go="discover"]').click();
      await expect(other.locator('[data-page="discover"]')).toBeVisible();
      await other.screenshot({ path: resolve(screenshots, "v2-final-mobile.png") });
    }
    responsive.push({ width, horizontalOverflow: await other.evaluate(() => document.documentElement.scrollWidth > innerWidth) });
    await other.close();
  }

  const result = {
    goldenPath: "PASS",
    permissionGuard: "PASS",
    navigationAndDialogs: "PASS",
    feedbackAndQuestionDrafts: "PASS",
    desktopOverflow,
    responsive,
    consoleErrors: errors
  };
  console.log(JSON.stringify(result, null, 2));
  if (errors.length || desktopOverflow || responsive.some(item => item.horizontalOverflow)) process.exitCode = 1;
} finally {
  await browser.close();
}

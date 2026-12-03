import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { chromium } from "@playwright/test";

process.noDeprecation = true;
const PORT = 4174;
const BASE = `http://localhost:${PORT}/?view=workbench`;
const PNPM = "pnpm";
const WINDOWS_SHELL = process.platform === "win32";

function log(message) {
  process.stdout.write(`${message}\n`);
}

function assert(condition, label) {
  if (!condition) {
    throw new Error(`E2E assertion failed: ${label}`);
  }
  log(`PASS ${label}`);
}

function chromiumCandidates() {
  const roots = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    path.join(os.homedir(), "AppData", "Local", "ms-playwright"),
    path.join(os.homedir(), ".cache", "ms-playwright")
  ].filter((value) => typeof value === "string" && value.length > 0);
  const candidates = [];
  for (const root of roots) {
    if (root.endsWith(".exe") && fs.existsSync(root)) {
      candidates.push(root);
      continue;
    }
    if (!fs.existsSync(root)) continue;
    for (const entry of fs.readdirSync(root).sort().reverse()) {
      if (!entry.startsWith("chromium-")) continue;
      for (const relative of [
        ["chrome-win64", "chrome.exe"],
        ["chrome-win", "chrome.exe"],
        ["chrome-linux", "chrome"],
        ["chrome-mac", "Chromium.app/Contents/MacOS/Chromium"]
      ]) {
        const candidate = path.join(root, entry, ...relative);
        if (fs.existsSync(candidate)) candidates.push(candidate);
      }
    }
  }
  return candidates;
}

async function launchBrowser() {
  try {
    return await chromium.launch({ headless: true });
  } catch {
    const executablePath = chromiumCandidates()[0];
    if (!executablePath) {
      throw new Error("找不到 Playwright Chromium，请设置 PLAYWRIGHT_CHROMIUM_EXECUTABLE");
    }
    return chromium.launch({ headless: true, executablePath });
  }
}

async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`http://localhost:${PORT}`);
      if (response.ok) return;
    } catch {
      // 服务尚未就绪，继续轮询。
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("vite preview 在 15 秒内未就绪");
}

function stopServer(server) {
  if (!server.pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    server.kill("SIGTERM");
  }
}

async function noOverflow(page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth
  );
}

async function activeLabel(page) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const label = await page.evaluate(
      () => document.activeElement?.getAttribute("aria-label") ?? null
    );
    if (label) return label;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return null;
}

let server;
let browser;
try {
  execFileSync(PNPM, ["build"], { stdio: "inherit", shell: WINDOWS_SHELL });
  server = spawn(
    PNPM,
    ["exec", "vite", "preview", "--port", String(PORT), "--strictPort"],
    { stdio: "ignore", detached: false, shell: WINDOWS_SHELL }
  );
  await waitForServer();
  browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 1180, height: 760 } });
  const pageErrors = [];
  const externalRequests = [];
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  page.on("request", (request) => {
    const host = new URL(request.url()).hostname;
    if (!["localhost", "127.0.0.1"].includes(host)) externalRequests.push(request.url());
  });
  page.on("dialog", (dialog) => {
    void dialog.accept();
  });

  await page.goto(BASE);
  await page.waitForSelector(".tool-shell");
  await page.waitForSelector(".tool-items li");

  const initial = await page.locator("body").innerText();
  assert((await page.locator(".tool-stages li").count()) === 4, "闭环阶段条四项");
  assert((await page.locator(".tool-items li").count()) === 3, "三条快照经验");
  const titles = await page.locator(".tool-item-title").allInnerTexts();
  assert(
    titles.includes("Blender快捷键") && !titles.includes("常用键："),
    "列表标题取来源标题"
  );
  assert(!initial.includes("本地、可删"), "无旧版说明文案");
  assert(!initial.includes("只呈现与你确认过的项目"), "无门户文案");
  assert((await page.locator(".page-desc").count()) === 0, "无说明块");
  assert(initial.includes("未配置模型"), "模型状态可见");
  assert(
    (await page.locator(".tool-detail").innerText()).includes("这桌暂无分歧"),
    "无分歧时明写暂无分歧"
  );

  await page.getByRole("button", { name: "采纳", exact: true }).click();
  assert(
    (await page.locator(".tool-detail").innerText()).includes("取消采纳"),
    "采纳后按钮可取消"
  );
  await page.getByRole("tab", { name: "已采纳" }).click();
  assert((await page.locator(".tool-items li").count()) === 1, "已采纳筛选一条");
  await page.getByRole("tab", { name: "全部" }).click();

  await page.getByRole("button", { name: "我试过", exact: true }).click();
  await page.getByLabel("环境").fill("Blender 4.3");
  await page.getByLabel("成本").fill("约 2 分钟");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "保存实践", exact: true }).click();
  assert(
    (await page.locator(".tool-detail").innerText()).includes("1 条本地实践"),
    "实践记录已保存"
  );
  await page.getByRole("tab", { name: "已实践" }).click();
  assert((await page.locator(".tool-items li").count()) === 1, "已实践筛选一条");
  await page.getByRole("tab", { name: "全部" }).click();

  await page.getByRole("button", { name: "写经验", exact: true }).click();
  const draft = await page.getByLabel("回答草稿").inputValue();
  for (const heading of ["问题", "背景", "已尝试", "做法", "结果", "引用来源"]) {
    assert(draft.includes(`## ${heading}`), `草稿包含 ${heading}`);
  }
  assert(draft.includes("看山整理，请核对后发布"), "草稿含免责声明");
  assert(
    (await page.locator(".tool-stages li.on").innerText()) === "回流",
    "阶段推进到回流"
  );

  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.waitForSelector(".tool-drawer");
  const drawerText = await page.locator(".tool-drawer").innerText();
  assert(
    drawerText.includes("模型") && drawerText.includes("数据") && drawerText.includes("关于"),
    "设置抽屉三段"
  );
  assert(
    (await page.locator('.tool-drawer input[type="password"]').count()) === 1,
    "Key 为只写密码框"
  );
  assert(!drawerText.includes("鉴权连通"), "未验证时不显示鉴权连通");
  assert((await activeLabel(page)) === "关闭设置", "抽屉打开时焦点落在关闭按钮");

  const disabledPrimary = await page
    .locator(".tool-drawer .tool-btn.primary:disabled")
    .evaluate((node) => {
      const style = getComputedStyle(node);
      return { background: style.backgroundColor, opacity: style.opacity };
    });
  assert(
    disabledPrimary.opacity === "1" && disabledPrimary.background !== "rgb(31, 111, 235)",
    "禁用主按钮不再呈强调色"
  );

  await page.getByRole("button", { name: "清空本机状态", exact: true }).click();
  const confirmText = await page.locator(".tool-confirm").innerText();
  assert(
    confirmText.includes("无法恢复") && confirmText.includes("确认清空"),
    "危险操作先出现确认面板"
  );
  assert(
    (await page.getByRole("button", { name: "清空本机状态", exact: true }).count()) === 0,
    "确认面板出现后不再并列危险入口"
  );
  await page.getByRole("button", { name: "取消", exact: true }).click();
  assert((await page.locator(".tool-confirm").count()) === 0, "取消后回到普通入口");

  await page.keyboard.press("Escape");
  assert((await page.locator(".tool-drawer").count()) === 0, "Esc 关闭抽屉");
  assert((await activeLabel(page)) === "设置", "关闭抽屉后焦点回到设置按钮");

  await page.reload();
  await page.waitForSelector(".tool-items li");
  assert(
    (await page.locator(".tool-detail").innerText()).includes("取消采纳"),
    "重启后恢复采纳"
  );
  assert(
    (await page.locator(".tool-detail").innerText()).includes("1 条本地实践"),
    "重启后恢复实践"
  );
  assert(
    (await page.getByLabel("回答草稿").inputValue()) === draft,
    "重启后恢复草稿"
  );

  for (const width of [960, 1180, 1600]) {
    await page.setViewportSize({ width, height: 700 });
    assert(!(await noOverflow(page)), `${width} 宽无横向溢出`);
  }
  const quoteWidth = await page
    .locator(".tool-quote")
    .evaluate((node) => node.getBoundingClientRect().width);
  assert(quoteWidth <= 721, "长文块限宽 720");

  await page.setViewportSize({ width: 360, height: 480 });
  await page.goto(BASE.replace("view=workbench", "view=bubble"));
  await page.waitForSelector(".bubble-card");
  const bubbleText = await page.locator("body").innerText();
  assert(bubbleText.includes("桌面壳未连接"), "气泡无桌面壳时如实提示");
  assert(!bubbleText.includes("已连接"), "气泡不声称已连接");
  assert(!(await noOverflow(page)), "气泡 360 宽无横向溢出");

  await page.setViewportSize({ width: 144, height: 144 });
  await page.goto(BASE.replace("?view=workbench", ""));
  await page.waitForSelector(".companion");
  const statusBox = await page.locator(".status").evaluate((node) => {
    const box = node.getBoundingClientRect();
    return {
      text: node.textContent ?? "",
      top: box.top,
      right: box.right,
      bottom: box.bottom,
      height: box.height
    };
  });
  assert(statusBox.text === "安静待机", "角色窗口待机显示短状态文字");
  assert(
    statusBox.top >= 0 && statusBox.right <= 144 && statusBox.bottom <= 24,
    "状态文字完整落在窗口左上角"
  );
  assert(statusBox.height <= 24, "状态文字保持单行");
  assert(!(await noOverflow(page)), "角色窗口 144 宽无横向溢出");

  assert(externalRequests.length === 0, "无外部网络请求");
  assert(pageErrors.length === 0, "无页面运行错误");

  log("E2E golden path PASS");
} catch (error) {
  log(`E2E golden path FAIL: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) stopServer(server);
}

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
        ["chrome-linux", "chrome"]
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

  await page.goto(BASE);
  await page.getByRole("button", { name: "确认这张桌" }).waitFor();
  const initial = await page.locator("body").innerText();
  assert(initial.includes("快照 · 人工核对"), "显示快照核对与获取日期");
  assert(initial.includes("实时问答未连接"), "明确实时问答未连接");
  assert(initial.includes("AI 起草，未经桌主确认"), "草稿桌显著标注");
  assert(initial.includes("3 位答主"), "首屏显示席位摘要");
  assert(initial.includes("未连接 · 仅步骤"), "Blender 未连接降级");
  assert((await page.locator(".source-live").count()) === 0, "没有伪装实时来源");

  await page.getByRole("button", { name: "确认这张桌" }).click();
  await page.locator(".nav button").filter({ hasText: "圆桌" }).click();
  await page.getByRole("button", { name: "收藏", exact: true }).click();
  assert((await page.locator("body").innerText()).includes("收藏已更新"), "收藏与授权分离提示");
  await page.getByRole("button", { name: "启用（仅步骤）" }).click();
  const afterActions = await page.locator("body").innerText();
  assert(afterActions.includes("仅提供步骤"), "空能力启用不授予权限");
  assert(afterActions.includes("已授予：无"), "未授予工具或权限");

  const firstCard = page.locator(".experience-card").first();
  assert((await firstCard.innerText()).includes("条件未说明"), "五要素缺失显式标注");
  await firstCard.getByRole("button", { name: "我试过" }).click();
  await firstCard.getByLabel("环境（可留空）").fill("Blender 4.3");
  await firstCard.getByLabel("成本（可留空）").fill("约 2 分钟");
  await firstCard.getByRole("checkbox").check();
  await firstCard.getByRole("button", { name: "保存实践记录" }).click();
  await firstCard.getByRole("button", { name: "写经验" }).click();
  const draft = await page.getByLabel("回答草稿").inputValue();
  for (const heading of ["问题", "背景", "已尝试", "做法", "结果", "引用来源"]) {
    assert(draft.includes(`## ${heading}`), `草稿包含 ${heading}`);
  }
  assert(draft.includes("看山整理，请核对后发布"), "草稿含免责声明");

  await page.reload();
  await page.locator(".nav button").filter({ hasText: "圆桌" }).click();
  await page.getByRole("button", { name: "取消收藏" }).waitFor();
  assert((await page.getByRole("button", { name: "确认这张桌" }).count()) === 0, "重启后恢复已确认状态");
  assert((await page.locator("body").innerText()).includes("Blender 4.3"), "重启后恢复实践记录");
  assert((await page.getByLabel("回答草稿").inputValue()) === draft, "重启后恢复草稿内容");

  const fullText = await page.locator("body").innerText();
  assert(!fullText.includes("已连接"), "不声称 Blender 已连接");
  assert(!fullText.includes("执行成功"), "不声称本机执行成功");
  assert(externalRequests.length === 0, "无外部网络请求");
  assert(pageErrors.length === 0, "无页面运行错误");

  for (const width of [900, 1180, 1600]) {
    await page.setViewportSize({ width, height: 760 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    assert(!overflow, `${width} 宽无横向溢出`);
  }

  log("E2E golden path PASS");
} catch (error) {
  log(`E2E golden path FAIL: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) stopServer(server);
}

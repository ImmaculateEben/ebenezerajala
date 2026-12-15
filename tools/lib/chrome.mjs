// Starts a headless Chrome and drives it over the DevTools protocol (Node 22+ has WebSocket built in).
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CANDIDATES = {
  win32: [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  ],
  darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"],
  linux: ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"],
};

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const found = (CANDIDATES[process.platform] || []).find((path) => path && existsSync(path));
  if (!found) throw new Error("Chrome was not found. Set CHROME_PATH to the browser's executable.");
  return found;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function launchChrome() {
  const profile = mkdtempSync(join(tmpdir(), "ea-prerender-"));
  const port = 9400 + Math.floor(Math.random() * 400);
  const args = [
    "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--disable-gpu",
    "--disable-dev-shm-usage", "--disable-extensions", "--mute-audio",
  ];
  if (process.env.CI) args.push("--no-sandbox");
  const proc = spawn(findChrome(), [...args, "about:blank"], { stdio: "ignore" });

  let version;
  for (let i = 0; i < 75 && !version; i++) {
    try { version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); }
    catch { await sleep(200); }
  }
  if (!version) { proc.kill(); throw new Error("Chrome did not start."); }

  return {
    async newPage() {
      const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
      return openPage(target.webSocketDebuggerUrl);
    },
    close() {
      proc.kill();
      // Chrome may hold the profile for a moment after exit; a leftover temp folder is harmless.
      setTimeout(() => { try { rmSync(profile, { recursive: true, force: true }); } catch {} }, 500);
    },
  };
}

async function openPage(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.addEventListener("message", (msg) => {
    const data = JSON.parse(msg.data);
    if (data.id && pending.has(data.id)) {
      const { resolve, reject } = pending.get(data.id);
      pending.delete(data.id);
      data.error ? reject(new Error(data.error.message)) : resolve(data.result);
    } else if (data.method) {
      listeners.forEach((fn) => fn(data));
    }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id;
    pending.set(n, { resolve, reject });
    ws.send(JSON.stringify({ id: n, method, params }));
  });

  const page = {
    send,
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async eval(expression) {
      const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    },
    async goto(url) {
      const loaded = new Promise((resolve) => {
        const off = page.on((e) => { if (e.method === "Page.loadEventFired") { off(); resolve(); } });
      });
      await send("Page.navigate", { url });
      await loaded;
    },
    // Polls a page expression until it is truthy.
    async waitFor(expression, timeout = 30000) {
      const end = Date.now() + timeout;
      while (Date.now() < end) {
        if (await page.eval(`!!(${expression})`).catch(() => false)) return;
        await sleep(150);
      }
      throw new Error(`Timed out waiting for: ${expression}`);
    },
    close: () => ws.close(),
  };
  await send("Page.enable");
  await send("Runtime.enable");
  return page;
}

export { sleep };

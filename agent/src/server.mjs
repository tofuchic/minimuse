#!/usr/bin/env node
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import readline from "node:readline";
import { createAuth } from "./auth.mjs";
import { HELP_TEXT, loadConfig } from "./config.mjs";
import { HttpError, openSse, readJson, sendJson } from "./http.mjs";
import { OllamaError, createOllama } from "./ollama.mjs";
import { createRunManager } from "./runs.mjs";

process.umask(0o077);

const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const VERSION = pkg.version;

const [nodeMajor, nodeMinor] = process.versions.node.split(".").map(Number);
if (nodeMajor < 22 || (nodeMajor === 22 && nodeMinor < 13)) {
  console.error(`Node.js 22.13 以降が必要です (現在: ${process.versions.node})`);
  process.exit(1);
}

let config;
try {
  config = loadConfig();
} catch (error) {
  console.error(`エラー: ${error.message}\n`);
  console.error(HELP_TEXT);
  process.exit(1);
}
if (config.help) {
  console.log(HELP_TEXT);
  process.exit(0);
}

const { openStore, DEFAULT_TITLE } = await import("./store.mjs");

const log = (message) => {
  const time = new Date().toLocaleTimeString("ja-JP", { hour12: false });
  console.log(`[${time}] ${message}`);
};

const store = openStore(config.dataDir);
store.settleStreamingMessages();
const ollama = createOllama(config.ollamaUrl);
const auth = createAuth({ store, log });
const runs = createRunManager({ store, ollama, log });

const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/;

function requireString(value, label, { max = 200, allowEmpty = false } = {}) {
  if (typeof value !== "string") {
    throw new HttpError(400, "invalid_request", `${label}は文字列で指定してください。`);
  }
  if (!allowEmpty && !value.trim()) {
    throw new HttpError(400, "invalid_request", `${label}を入力してください。`);
  }
  if (value.length > max) {
    throw new HttpError(400, "invalid_request", `${label}は${max}文字以内にしてください。`);
  }
  return value;
}

function requireModel(value) {
  if (typeof value !== "string" || !MODEL_NAME.test(value)) {
    throw new HttpError(400, "invalid_request", "モデル名が正しくありません。");
  }
  return value;
}

function mustConversation(id) {
  const conversation = store.getConversation(id);
  if (!conversation) throw new HttpError(404, "not_found", "チャットが見つかりません。");
  return conversation;
}

function makeTitle(text) {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 40 ? `${line.slice(0, 40)}…` : line;
}

function describeError(error) {
  return error instanceof Error && error.message ? error.message : "不明なエラーが発生しました。";
}

const routes = [];

function route(method, pattern, handler, { auth: needsAuth = true, bodyLimit = 1_000_000 } = {}) {
  const keys = [];
  const source = pattern.replace(/:(\w+)/g, (_, key) => {
    keys.push(key);
    return "([^/]+)";
  });
  routes.push({
    method,
    regex: new RegExp(`^${source}/?$`),
    keys,
    handler,
    needsAuth,
    bodyLimit,
  });
}

const ok = (res, body, status = 200) => sendJson(res, status, body);

// --- 公開エンドポイント -------------------------------------------------

route(
  "GET",
  "/v1/health",
  ({ res }) =>
    ok(res, {
      app: "minimuse-agent",
      version: VERSION,
      paired: store.countDevices() > 0,
      pairingOpen: auth.isPairingOpen(),
    }),
  { auth: false },
);

route(
  "POST",
  "/v1/pair",
  ({ req, res, body }) => {
    const { token, device } = auth.pair(req, {
      code: requireString(body.code, "ペアリングコード", { max: 50 }),
      deviceName: body.deviceName,
    });
    ok(res, { token, device, agent: { version: VERSION, hostname: os.hostname() } }, 201);
  },
  { auth: false },
);

// --- ステータス・設定 ---------------------------------------------------

route("GET", "/v1/status", async ({ res, device }) => {
  let ollamaStatus;
  try {
    const { version } = await ollama.version();
    ollamaStatus = { reachable: true, version };
  } catch (error) {
    ollamaStatus = { reachable: false, error: describeError(error) };
  }
  ok(res, {
    agent: { version: VERSION, hostname: os.hostname(), platform: os.platform() },
    ollama: ollamaStatus,
    device: { id: device.id, name: device.name },
  });
});

route("GET", "/v1/settings", ({ res }) =>
  ok(res, { defaultModel: store.getSetting("defaultModel") ?? "" }),
);

route("PUT", "/v1/settings", ({ res, body }) => {
  if (body.defaultModel !== undefined) {
    const value = requireString(body.defaultModel, "既定のモデル", { allowEmpty: true });
    store.setSetting("defaultModel", value);
  }
  ok(res, { defaultModel: store.getSetting("defaultModel") ?? "" });
});

// --- モデル管理 ---------------------------------------------------------

route("GET", "/v1/models", async ({ res }) => {
  const { models } = await ollama.tags();
  ok(res, { models: models ?? [] });
});

route("GET", "/v1/models/running", async ({ res }) => {
  const { models } = await ollama.ps();
  ok(res, { models: models ?? [] });
});

route("POST", "/v1/models/show", async ({ res, body }) => {
  ok(res, await ollama.show(requireModel(body.name)));
});

route("POST", "/v1/models/delete", async ({ res, body }) => {
  const name = requireModel(body.name);
  await ollama.remove(name);
  log(`モデルを削除しました: ${name}`);
  ok(res, { deleted: name });
});

route("POST", "/v1/models/pull", async ({ res, body }) => {
  const name = requireModel(body.name);
  const sse = openSse(res);
  const controller = new AbortController();
  res.on("close", () => controller.abort());
  log(`モデルの取得を開始しました: ${name}`);
  try {
    for await (const progress of ollama.pull(name, controller.signal)) {
      sse.send("progress", progress);
    }
    sse.send("done", {});
    log(`モデルの取得が完了しました: ${name}`);
  } catch (error) {
    if (!controller.signal.aborted) {
      try {
        sse.send("error", { message: describeError(error) });
      } catch {
        // クライアントが切断済みの場合は何もしない
      }
    }
  } finally {
    sse.close();
  }
});

// --- チャット -----------------------------------------------------------

route("GET", "/v1/conversations", ({ res }) =>
  ok(res, { conversations: store.listConversations() }),
);

route("POST", "/v1/conversations", ({ res, body }) => {
  const conversation = store.createConversation({
    model: body.model === undefined ? "" : requireModel(body.model),
    title:
      body.title === undefined ? undefined : requireString(body.title, "タイトル", { max: 200 }),
    systemPrompt:
      body.systemPrompt === undefined
        ? undefined
        : requireString(body.systemPrompt, "システムプロンプト", { max: 20_000, allowEmpty: true }),
  });
  ok(res, { conversation }, 201);
});

route("GET", "/v1/conversations/:id", ({ res, params }) => {
  const conversation = mustConversation(params.id);
  ok(res, {
    conversation,
    messages: store.listMessages(conversation.id),
    generating: runs.isRunning(conversation.id),
  });
});

route("PATCH", "/v1/conversations/:id", ({ res, params, body }) => {
  mustConversation(params.id);
  const conversation = store.updateConversation(params.id, {
    title: body.title === undefined ? undefined : requireString(body.title, "タイトル", { max: 200 }),
    model: body.model === undefined ? undefined : requireModel(body.model),
    systemPrompt:
      body.systemPrompt === undefined
        ? undefined
        : requireString(body.systemPrompt, "システムプロンプト", { max: 20_000, allowEmpty: true }),
  });
  ok(res, { conversation });
});

route("DELETE", "/v1/conversations/:id", async ({ res, params }) => {
  mustConversation(params.id);
  if (runs.stop(params.id)) await new Promise((resolve) => setTimeout(resolve, 100));
  store.deleteConversation(params.id);
  ok(res, { deleted: params.id });
});

route("POST", "/v1/conversations/:id/messages", ({ res, params, body }) => {
  const conversation = mustConversation(params.id);
  if (runs.isRunning(params.id)) {
    throw new HttpError(409, "already_generating", "このチャットは応答を生成中です。");
  }
  if (!conversation.model) {
    throw new HttpError(400, "model_required", "モデルを選択してください。");
  }
  const text = requireString(body.text, "メッセージ", { max: 100_000 });

  const user = store.addMessage({
    conversationId: params.id,
    role: "user",
    content: text,
    status: "done",
  });
  if (conversation.title === DEFAULT_TITLE) {
    store.updateConversation(params.id, { title: makeTitle(text) });
  }
  store.touchConversation(params.id);
  const assistant = runs.start(params.id);
  ok(res, { user, assistant }, 201);
});

route("POST", "/v1/conversations/:id/regenerate", ({ res, params }) => {
  mustConversation(params.id);
  if (runs.isRunning(params.id)) {
    throw new HttpError(409, "already_generating", "このチャットは応答を生成中です。");
  }
  const last = store.listMessages(params.id).at(-1);
  if (last?.role === "assistant") store.deleteMessage(last.id);

  const next = store.listMessages(params.id).at(-1);
  if (next?.role !== "user") {
    throw new HttpError(400, "nothing_to_regenerate", "再生成できるメッセージがありません。");
  }
  ok(res, { assistant: runs.start(params.id) }, 201);
});

route("POST", "/v1/conversations/:id/stop", ({ res, params }) => {
  mustConversation(params.id);
  ok(res, { stopped: runs.stop(params.id) });
});

route("GET", "/v1/conversations/:id/events", ({ res, params }) => {
  mustConversation(params.id);
  const sse = openSse(res);
  const unsubscribe = runs.subscribe(params.id, sse);
  if (!unsubscribe) {
    sse.send("idle", {});
    sse.close();
    return;
  }
  res.on("close", unsubscribe);
});

// --- 端末・データ管理 ---------------------------------------------------

route("GET", "/v1/devices", ({ res, device }) =>
  ok(res, { devices: store.listDevices(), currentDeviceId: device.id }),
);

route("DELETE", "/v1/devices/:id", ({ res, params }) => {
  if (!store.deleteDevice(params.id)) throw new HttpError(404, "not_found", "端末が見つかりません。");
  log("端末の登録を解除しました。");
  ok(res, { deleted: params.id });
});

route("GET", "/v1/export", ({ res }) => ok(res, store.exportAll()));

route(
  "POST",
  "/v1/import",
  ({ res, body }) => {
    const result = store.importAll(body);
    if (!result) {
      throw new HttpError(400, "invalid_import", "インポートするファイルの形式が正しくありません。");
    }
    log(`インポートしました: チャット${result.conversations}件 / メッセージ${result.messages}件`);
    ok(res, result);
  },
  { bodyLimit: 100_000_000 },
);

route("POST", "/v1/data/delete", ({ res, body }) => {
  if (body.confirm !== true) {
    throw new HttpError(400, "confirmation_required", "削除の確認が必要です。");
  }
  for (const conversation of store.listConversations()) runs.stop(conversation.id);
  store.deleteAllChats();
  log("すべてのチャットを削除しました。");
  ok(res, { deleted: true });
});

// --- HTTPサーバー -------------------------------------------------------

function applyHeaders(req, res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Origin");

  const origin = req.headers.origin;
  if (!origin) return;
  if (!config.origins.has(origin)) {
    throw new HttpError(
      403,
      "origin_not_allowed",
      `このオリジンは許可されていません: ${origin}。エージェントを --origin ${origin} 付きで起動してください。`,
    );
  }
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Allow-Private-Network", "true");
  res.setHeader("Access-Control-Max-Age", "600");
}

async function handle(req, res) {
  applyHeaders(req, res);

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const { pathname } = new URL(req.url ?? "/", "http://localhost");
  let pathMatched = false;

  for (const candidate of routes) {
    const match = candidate.regex.exec(pathname);
    if (!match) continue;
    pathMatched = true;
    if (candidate.method !== req.method) continue;

    const device = candidate.needsAuth ? auth.authenticate(req) : undefined;
    const params = {};
    candidate.keys.forEach((key, index) => {
      params[key] = decodeURIComponent(match[index + 1]);
    });
    const hasBody = req.method !== "GET" && req.method !== "HEAD";
    const body = hasBody ? await readJson(req, candidate.bodyLimit) : {};
    await candidate.handler({ req, res, params, body, device });
    return;
  }

  if (pathMatched) throw new HttpError(405, "method_not_allowed", "このメソッドは使用できません。");
  throw new HttpError(404, "not_found", "存在しないエンドポイントです。");
}

function fail(res, error) {
  if (res.headersSent) {
    res.end();
    return;
  }
  if (error instanceof HttpError) {
    sendJson(res, error.status, { error: { code: error.code, message: error.message } });
    return;
  }
  if (error instanceof OllamaError) {
    sendJson(res, error.unreachable ? 502 : error.status === 404 ? 404 : 502, {
      error: { code: error.unreachable ? "ollama_unreachable" : "ollama_error", message: error.message },
    });
    return;
  }
  log(`内部エラー: ${describeError(error)}`);
  sendJson(res, 500, { error: { code: "internal_error", message: "エージェントで内部エラーが発生しました。" } });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((error) => fail(res, error));
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`ポート ${config.port} はすでに使用されています。--port で別のポートを指定してください。`);
  } else {
    console.error(`サーバーを起動できませんでした: ${error.message}`);
  }
  process.exit(1);
});

function printPairingCode() {
  const { code, expiresAt } = auth.openPairing();
  const minutes = Math.round((expiresAt - Date.now()) / 60_000);
  console.log(`\n  ペアリングコード: ${code}  (${minutes}分間有効)\n`);
}

server.listen(config.port, config.host, async () => {
  let ollamaLine;
  try {
    const { version } = await ollama.version();
    ollamaLine = `${config.ollamaUrl} (v${version})`;
  } catch {
    ollamaLine = `${config.ollamaUrl} (未接続。Ollamaを起動してください)`;
  }

  console.log(`Minimuse エージェント v${VERSION}`);
  console.log(`  待ち受け   http://${config.host}:${config.port}`);
  console.log(`  Ollama     ${ollamaLine}`);
  console.log(`  許可元     ${[...config.origins].join(", ")}`);
  console.log(`  データ     ${config.dataDir}`);

  if (!config.hostIsLoopback) {
    console.log(
      "\n  注意: ループバック以外で待ち受けています。ネットワーク上の他の端末から到達できる可能性があります。",
    );
  }
  if (config.usingDevOriginOnly) {
    console.log(
      "\n  注意: 許可元が開発用(localhost:3000)のみです。公開したMinimuseから使うには --origin <URL> を指定してください。",
    );
  }

  if (config.pairOnStart || store.countDevices() === 0) {
    printPairingCode();
  } else {
    console.log("\n  新しい端末を追加するには 'pair' と入力してください。");
  }

  if (process.stdin.isTTY) {
    console.log("  コマンド: pair / devices / help / quit");
    const rl = readline.createInterface({ input: process.stdin });
    rl.on("line", (line) => {
      const command = line.trim().toLowerCase();
      if (command === "pair") printPairingCode();
      else if (command === "devices") {
        const devices = store.listDevices();
        if (devices.length === 0) console.log("  登録済みの端末はありません。");
        for (const device of devices) {
          console.log(`  - ${device.name} (最終接続: ${new Date(device.lastSeenAt).toLocaleString("ja-JP")})`);
        }
      } else if (command === "quit" || command === "exit") shutdown();
      else if (command) console.log("  コマンド: pair / devices / help / quit");
    });
  }
});

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log("\n終了しています...");
  server.close();
  server.closeAllConnections?.();
  await runs.shutdown();
  store.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

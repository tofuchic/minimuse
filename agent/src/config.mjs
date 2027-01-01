import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

export const HELP_TEXT = `Minimuse エージェント

使い方: node src/server.mjs [オプション]

  --origin <URL>      接続を許可するMinimuse(Vercel)のオリジン。複数指定可
                      環境変数 MINIMUSE_ALLOWED_ORIGINS(カンマ区切り)でも指定できます
  --port <番号>       待ち受けポート (既定: 8787)
  --host <アドレス>   待ち受けアドレス (既定: 127.0.0.1)。変更は推奨しません
  --ollama <URL>      OllamaのURL (既定: 環境変数 OLLAMA_HOST、なければ http://127.0.0.1:11434)
  --data-dir <パス>   データの保存先 (既定: ~/.minimuse)
  --pair              起動時にペアリングコードを表示する
  --help              このヘルプを表示
`;

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);
const DEV_ORIGIN = "http://localhost:3000";

function parseOrigin(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error();
    return url.origin;
  } catch {
    throw new Error(`許可オリジンが正しくありません: ${raw}`);
  }
}

function normalizeOllamaUrl(raw) {
  let value = (raw ?? "").trim() || "http://127.0.0.1:11434";
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`OllamaのURLが正しくありません: ${raw}`);
  }
  if (url.hostname === "0.0.0.0") url.hostname = "127.0.0.1";
  if (!url.port) url.port = "11434";
  return url.origin;
}

export function loadConfig(argv = process.argv.slice(2), env = process.env) {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: false,
    options: {
      origin: { type: "string", multiple: true },
      port: { type: "string" },
      host: { type: "string" },
      ollama: { type: "string" },
      "data-dir": { type: "string" },
      pair: { type: "boolean" },
      help: { type: "boolean" },
    },
  });

  if (values.help) return { help: true };

  const port = Number(values.port ?? env.MINIMUSE_PORT ?? 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("ポート番号が正しくありません。");
  }

  const host = values.host ?? "127.0.0.1";
  const originInputs = [
    ...(values.origin ?? []),
    ...(env.MINIMUSE_ALLOWED_ORIGINS ?? "").split(","),
  ]
    .map((value) => value.trim())
    .filter(Boolean);

  const origins = new Set(originInputs.map(parseOrigin));
  const usingDevOriginOnly = origins.size === 0;
  if (usingDevOriginOnly) origins.add(DEV_ORIGIN);

  return {
    help: false,
    port,
    host,
    hostIsLoopback: LOOPBACK_HOSTS.has(host),
    ollamaUrl: normalizeOllamaUrl(values.ollama ?? env.OLLAMA_HOST),
    dataDir: path.resolve(
      values["data-dir"] ?? env.MINIMUSE_DATA_DIR ?? path.join(os.homedir(), ".minimuse"),
    ),
    origins,
    usingDevOriginOnly,
    pairOnStart: Boolean(values.pair),
  };
}

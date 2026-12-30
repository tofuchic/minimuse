import crypto from "node:crypto";
import { HttpError, clientIp } from "./http.mjs";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PAIRING_TTL_MS = 10 * 60_000;
const MAX_PAIRING_FAILURES = 5;
const AUTH_FAILURE_LIMIT = 30;
const AUTH_FAILURE_WINDOW_MS = 10 * 60_000;
const PAIR_ATTEMPT_LIMIT = 10;
const PAIR_ATTEMPT_WINDOW_MS = 10 * 60_000;

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function normalizeCode(input) {
  return String(input ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function sanitizeName(input) {
  const name = typeof input === "string" ? input.replace(/\s+/g, " ").trim().slice(0, 60) : "";
  return name || "名称未設定の端末";
}

export function createAuth({ store, log }) {
  let pairing = null;
  const buckets = new Map();

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= now) buckets.delete(key);
    }
  }, 10 * 60_000);
  cleanup.unref();

  function bump(key, windowMs) {
    const now = Date.now();
    const entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return 1;
    }
    entry.count += 1;
    return entry.count;
  }

  function peek(key) {
    const entry = buckets.get(key);
    return entry && entry.resetAt > Date.now() ? entry.count : 0;
  }

  function tooManyRequests() {
    return new HttpError(
      429,
      "too_many_requests",
      "試行回数が多すぎます。しばらく待ってからもう一度お試しください。",
    );
  }

  return {
    openPairing() {
      const raw = Array.from(
        { length: 8 },
        () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)],
      ).join("");
      pairing = {
        code: `${raw.slice(0, 4)}-${raw.slice(4)}`,
        expiresAt: Date.now() + PAIRING_TTL_MS,
        failures: 0,
      };
      return { code: pairing.code, expiresAt: pairing.expiresAt };
    },

    isPairingOpen() {
      return Boolean(pairing && pairing.expiresAt > Date.now());
    },

    pair(req, { code, deviceName }) {
      const ip = clientIp(req);
      if (bump(`pair:${ip}`, PAIR_ATTEMPT_WINDOW_MS) > PAIR_ATTEMPT_LIMIT) throw tooManyRequests();

      if (!pairing || pairing.expiresAt <= Date.now()) {
        pairing = null;
        throw new HttpError(
          403,
          "pairing_closed",
          "ペアリングが開始されていません。Mac mini側のターミナルで pair と入力してコードを表示してください。",
        );
      }

      const expected = Buffer.from(normalizeCode(pairing.code));
      const given = Buffer.from(normalizeCode(code));
      const matches = given.length === expected.length && crypto.timingSafeEqual(given, expected);

      if (!matches) {
        pairing.failures += 1;
        if (pairing.failures >= MAX_PAIRING_FAILURES) {
          pairing = null;
          log("ペアリングコードを無効化しました (入力の失敗が続いたため)。必要なら pair で再発行してください。");
          throw new HttpError(
            403,
            "pairing_closed",
            "失敗が続いたためコードを無効化しました。Mac miniで pair と入力して再発行してください。",
          );
        }
        throw new HttpError(403, "invalid_code", "ペアリングコードが正しくありません。");
      }

      pairing = null;
      const token = `mm_${crypto.randomBytes(32).toString("base64url")}`;
      const device = store.createDevice({
        name: sanitizeName(deviceName),
        tokenHash: hashToken(token),
        userAgent: String(req.headers["user-agent"] ?? "").slice(0, 300),
      });
      log(`端末を登録しました: ${device.name}`);
      return { token, device };
    },

    authenticate(req) {
      const ip = clientIp(req);
      const failureKey = `auth:${ip}`;
      if (peek(failureKey) >= AUTH_FAILURE_LIMIT) throw tooManyRequests();

      const match = /^Bearer (\S+)$/.exec(String(req.headers.authorization ?? ""));
      const device = match ? store.findDeviceByTokenHash(hashToken(match[1])) : undefined;
      if (!device) {
        bump(failureKey, AUTH_FAILURE_WINDOW_MS);
        throw new HttpError(
          401,
          "unauthorized",
          "この端末は認証されていません。もう一度ペアリングしてください。",
        );
      }
      store.touchDevice(device.id);
      return device;
    },
  };
}

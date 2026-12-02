// Server-only FOTOYU authentication and session helpers.
//
// Credentials and FOTOYU tokens never reach the browser: the login route
// exchanges identifier/password for tokens, stores them in Redis, and hands
// the client only an opaque HttpOnly session id + a CSRF cookie.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { abuseStore, AbuseError } from "./abuse.ts";

const API_BASE = "https://api.fotoyu.com";
const LOGIN_URL = `${API_BASE}/gs/v2/auth/login`;
const TOKEN_URL = `${API_BASE}/oauth/v1/token`;

export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const SESSION_PREFIX = "fotoyu:session:";
const MAX_UPSTREAM_BYTES = 64 * 1024;

const UPSTREAM_HEADERS: HeadersInit = {
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9,id;q=0.8",
  "User-Agent":
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36",
  Referer: "https://www.fotoyu.com/",
  Origin: "https://www.fotoyu.com",
};

export interface FotoyuTokens {
  accessToken: string;
  refreshToken: string | null;
}

export interface FotoyuSession {
  accessToken: string;
  refreshToken: string | null;
  identifier: string;
  csrfHash: string;
  createdAt: number;
}

export interface LoadedSession {
  id: string;
  data: FotoyuSession;
}

const digest = (value: string) => createHash("sha256").update(value).digest("hex");

function isSecure(req: Request): boolean {
  return (
    new URL(req.url).protocol === "https:" ||
    req.headers.get("x-forwarded-proto") === "https"
  );
}

export function cookieNames(req: Request) {
  const secure = isSecure(req);
  return {
    secure,
    session: secure ? "__Host-fotoyu_session" : "fotoyu_session",
    csrf: secure ? "__Host-fotoyu_csrf" : "fotoyu_csrf",
  };
}

export function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.get("cookie");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

function cookie(req: Request, name: string, value: string, maxAge: number, httpOnly: boolean) {
  const { secure } = cookieNames(req);
  return (
    `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; ` +
    `SameSite=Strict${httpOnly ? "; HttpOnly" : ""}${secure ? "; Secure" : ""}`
  );
}

export function clearSessionCookies(req: Request): string[] {
  const names = cookieNames(req);
  return [
    cookie(req, names.session, "", 0, true),
    cookie(req, names.csrf, "", 0, false),
  ];
}

/** Mask PII before returning it to the browser. */
export function maskIdentifier(identifier: string): string {
  const value = identifier.trim();
  if (!value) return "";
  const at = value.indexOf("@");
  if (at > 0) {
    const local = value.slice(0, at);
    const domain = value.slice(at);
    return `${local.slice(0, 1)}***${domain}`;
  }
  return `${value.slice(0, 2)}***`;
}

export function normalizeCredentials(body: Record<string, unknown>): {
  identifier: string;
  password: string;
} {
  const identifier = typeof body.identifier === "string" ? body.identifier.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (
    !identifier ||
    identifier.length > 254 ||
    /[\u0000-\u001f\u007f]/.test(identifier) ||
    !password ||
    password.length > 512
  ) {
    throw new AbuseError("Email/username dan password wajib diisi dengan benar.", 400, 0, "INVALID_CREDENTIALS_INPUT");
  }
  return { identifier, password };
}

function findValue(obj: unknown, key: string): string | null {
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const found = findValue(item, key);
      if (found) return found;
    }
    return null;
  }
  if (!obj || typeof obj !== "object") return null;
  const record = obj as Record<string, unknown>;
  const direct = record[key];
  if (typeof direct === "string" && direct) return direct;
  for (const value of Object.values(record)) {
    const found = findValue(value, key);
    if (found) return found;
  }
  return null;
}

async function postUpstream(url: string, payload: Record<string, string>, form = false) {
  const headers = new Headers(UPSTREAM_HEADERS);
  let body: string;
  if (form) {
    headers.set("Content-Type", "application/x-www-form-urlencoded");
    body = new URLSearchParams(payload).toString();
  } else {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(payload);
  }

  let upstream: Response;
  try {
    upstream = await fetch(url, {
      method: "POST",
      headers,
      body,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new AbuseError("Gagal menghubungi Fotoyu. Coba lagi nanti.", 502, 0, "UPSTREAM_UNREACHABLE");
  }

  if (Number(upstream.headers.get("content-length")) > MAX_UPSTREAM_BYTES) {
    await upstream.body?.cancel();
    throw new AbuseError("Respons Fotoyu terlalu besar.", 502, 0, "UPSTREAM_INVALID");
  }
  const text = await upstream.text();
  if (text.length > MAX_UPSTREAM_BYTES) {
    throw new AbuseError("Respons Fotoyu terlalu besar.", 502, 0, "UPSTREAM_INVALID");
  }
  let data: unknown = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  return { status: upstream.status, data };
}

function tokensFrom(data: unknown): FotoyuTokens | null {
  const accessToken = findValue(data, "access_token");
  const refreshToken = findValue(data, "refresh_token");
  if (!accessToken) return null;
  return { accessToken, refreshToken };
}

export async function loginUpstream(identifier: string, password: string): Promise<FotoyuTokens> {
  const { status, data } = await postUpstream(LOGIN_URL, { identifier, password });
  if (status === 429) {
    throw new AbuseError("Terlalu banyak percobaan login. Coba lagi nanti.", 429, 60, "UPSTREAM_RATE_LIMITED");
  }
  if (status !== 200) {
    throw new AbuseError("Email/username atau password salah.", 401, 0, "INVALID_CREDENTIALS");
  }
  const tokens = tokensFrom(data);
  if (!tokens) {
    throw new AbuseError("Respons login Fotoyu tidak dikenal.", 502, 0, "UPSTREAM_INVALID");
  }
  return tokens;
}

export async function refreshUpstream(refreshToken: string): Promise<FotoyuTokens | null> {
  const payload = { grant_type: "refresh_token", refresh_token: refreshToken };
  let result = await postUpstream(TOKEN_URL, payload);
  if ([400, 401, 415].includes(result.status)) {
    result = await postUpstream(TOKEN_URL, payload, true);
  }
  if (result.status !== 200) return null;
  const tokens = tokensFrom(result.data);
  if (!tokens) return null;
  return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken ?? refreshToken };
}

const sessionKey = (id: string) => `${SESSION_PREFIX}${digest(id)}`;

export async function createFotoyuSession(
  req: Request,
  identifier: string,
  tokens: FotoyuTokens,
): Promise<{ cookies: string[]; maskedIdentifier: string }> {
  const id = randomBytes(32).toString("hex");
  const csrf = randomBytes(32).toString("hex");
  const data: FotoyuSession = {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    identifier,
    csrfHash: digest(csrf),
    createdAt: Date.now(),
  };
  const store = await abuseStore();
  await store.set(sessionKey(id), JSON.stringify(data), { EX: SESSION_TTL_SECONDS });
  const names = cookieNames(req);
  return {
    cookies: [
      cookie(req, names.session, id, SESSION_TTL_SECONDS, true),
      cookie(req, names.csrf, csrf, SESSION_TTL_SECONDS, false),
    ],
    maskedIdentifier: maskIdentifier(identifier),
  };
}

export async function getFotoyuSession(req: Request): Promise<LoadedSession | null> {
  const names = cookieNames(req);
  const id = readCookie(req, names.session);
  if (!id || !/^[a-f0-9]{64}$/.test(id)) return null;

  let raw: string | null;
  try {
    raw = await (await abuseStore()).get(sessionKey(id));
  } catch {
    throw new AbuseError("Layanan sesi tidak tersedia. Coba lagi nanti.", 503, 30, "SESSION_UNAVAILABLE");
  }
  if (!raw) return null;

  let data: FotoyuSession;
  try {
    data = JSON.parse(raw) as FotoyuSession;
  } catch {
    return null;
  }
  if (
    !data ||
    typeof data.accessToken !== "string" ||
    typeof data.identifier !== "string" ||
    typeof data.csrfHash !== "string"
  ) {
    return null;
  }
  return { id, data };
}

export async function saveFotoyuSession(id: string, data: FotoyuSession): Promise<void> {
  await (await abuseStore()).set(sessionKey(id), JSON.stringify(data), { EX: SESSION_TTL_SECONDS });
}

export async function destroyFotoyuSession(req: Request): Promise<void> {
  const names = cookieNames(req);
  const id = readCookie(req, names.session);
  if (!id || !/^[a-f0-9]{64}$/.test(id)) return;
  await (await abuseStore()).del(sessionKey(id));
}

/** Double-submit CSRF: header must equal the cookie and the session's hash. */
export function requireCsrf(req: Request, session: FotoyuSession): void {
  const names = cookieNames(req);
  const cookieToken = readCookie(req, names.csrf) ?? "";
  const headerToken = req.headers.get("x-csrf-token") ?? "";
  if (!cookieToken || !headerToken || cookieToken !== headerToken) {
    throw new AbuseError("Permintaan tidak memiliki CSRF token yang valid.", 403, 0, "CSRF_INVALID");
  }
  const expected = Buffer.from(session.csrfHash, "hex");
  const actual = Buffer.from(digest(headerToken), "hex");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    throw new AbuseError("Permintaan tidak memiliki CSRF token yang valid.", 403, 0, "CSRF_INVALID");
  }
}

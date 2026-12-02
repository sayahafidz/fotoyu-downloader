// Client-side helpers for the FOTOYU session (login happens server-side; the
// browser only holds an opaque HttpOnly cookie plus a readable CSRF cookie).

import type { Photo } from "./parse";

export interface CartFetchOptions {
  method?: "GET" | "POST";
  body?: unknown;
}

export interface FotoyuSessionStatus {
  authenticated: boolean;
  identifier?: string | null;
}

function readCookie(name: string): string {
  if (typeof document === "undefined") return "";
  for (const part of document.cookie.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

function csrfToken(): string {
  return readCookie("__Host-fotoyu_csrf") || readCookie("fotoyu_csrf");
}

function cartPayload(options: CartFetchOptions): Record<string, unknown> {
  return {
    method: options.method ?? "POST",
    body: options.body ?? { page: 1, limit: 100, selected_products: [] },
  };
}

async function readError(res: Response, fallback: string): Promise<never> {
  const data: unknown = await res.json().catch(() => null);
  const message =
    data && typeof data === "object" && "error" in data && typeof data.error === "string"
      ? data.error
      : `${fallback} (HTTP ${res.status}).`;
  const error = new Error(message) as Error & { status?: number };
  error.status = res.status;
  throw error;
}

function photosFrom(data: unknown): Photo[] {
  if (!data || typeof data !== "object" || !("photos" in data) || !Array.isArray(data.photos)) {
    throw new Error("Response backend tidak terduga.");
  }
  return data.photos as Photo[];
}

function sessionStatus(data: unknown): FotoyuSessionStatus {
  if (!data || typeof data !== "object") return { authenticated: false, identifier: null };
  const authenticated = "authenticated" in data && data.authenticated === true;
  const identifier =
    "identifier" in data && typeof data.identifier === "string" ? data.identifier : null;
  return { authenticated, identifier };
}

export async function getFotoyuSession(): Promise<FotoyuSessionStatus> {
  const res = await fetch("/api/fotoyu/session", {
    method: "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) return { authenticated: false };
  return sessionStatus(await res.json().catch(() => null));
}

export async function loginFotoyu(
  identifier: string,
  password: string,
): Promise<FotoyuSessionStatus> {
  const res = await fetch("/api/fotoyu/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(25000),
    body: JSON.stringify({ identifier, password }),
  });
  if (!res.ok) await readError(res, "Login gagal");
  return sessionStatus(await res.json().catch(() => null));
}

export async function logoutFotoyu(): Promise<void> {
  const res = await fetch("/api/fotoyu/logout", {
    method: "POST",
    headers: { "x-csrf-token": csrfToken() },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok && res.status !== 401) await readError(res, "Logout gagal");
}

export async function fetchCartWithSession(
  options: CartFetchOptions = {},
): Promise<Photo[]> {
  const res = await fetch("/api/cart", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() },
    cache: "no-store",
    signal: AbortSignal.timeout(25000),
    body: JSON.stringify(cartPayload(options)),
  });
  if (!res.ok) await readError(res, "Gagal mengambil cart");
  return photosFrom(await res.json().catch(() => null));
}

export async function addToCart(ids: string[]): Promise<{ added: number }> {
  const res = await fetch("/api/fotoyu/cart/add", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() },
    cache: "no-store",
    signal: AbortSignal.timeout(25000),
    body: JSON.stringify({ ids }),
  });
  if (!res.ok) await readError(res, "Gagal menambahkan ke cart");
  return (await res.json()) as { added: number };
}

export async function fetchLibraryWithSession(page = 1): Promise<Photo[]> {
  const res = await fetch("/api/fotoyu/library", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() },
    cache: "no-store",
    signal: AbortSignal.timeout(25000),
    body: JSON.stringify({ page }),
  });
  if (!res.ok) await readError(res, "Gagal memuat semua foto");
  return photosFrom(await res.json().catch(() => null));
}

export async function trackDownloads(count: number): Promise<void> {
  if (typeof count !== "number" || count < 1) return;
  try {
    await fetch("/api/stats/download", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
      body: JSON.stringify({ count }),
    });
  } catch {
    // Best-effort telemetry; never block the download flow.
  }
}

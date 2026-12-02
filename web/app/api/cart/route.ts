import { NextResponse } from "next/server";
import { extractPhotos } from "@/lib/parse";
import { abuseResponse, checkSameOrigin, rateLimit } from "@/lib/abuse";
import { readJsonBody } from "@/lib/request-body";
import { boundedBytes } from "@/lib/image-provider";
import {
  destroyFotoyuSession,
  getFotoyuSession,
  refreshUpstream,
  requireCsrf,
  saveFotoyuSession,
  type FotoyuSession,
  type LoadedSession,
} from "@/lib/fotoyu-auth";

export const runtime = "nodejs";

const FOTOYU_CART_URL = "https://api.fotoyu.com/gs/v1/carts/preview";

const BROWSER_HEADERS: HeadersInit = {
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9,id;q=0.8",
  "User-Agent":
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36",
  Referer: "https://www.fotoyu.com/",
  Origin: "https://www.fotoyu.com",
  "Sec-Fetch-Dest": "empty",
  "Sec-Fetch-Mode": "cors",
  "Sec-Fetch-Site": "same-site",
  "Sec-GPC": "1",
  Priority: "u=1, i",
};

interface CartRequestBody {
  token?: string;
  method?: "GET" | "POST";
  body?: unknown;
}

// Extract access_token from a raw persist:root value (Redux persisted state).
// The user field inside persist:root is itself a JSON-encoded string.
// Robust against truncated input: regex-extract the JWT directly.
function extractToken(rawInput: string): string | null {
  if (/^eyJ[a-zA-Z0-9_-]+\.eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/.test(rawInput.trim())) {
    return rawInput.trim();
  }

  const m = rawInput.match(
    /\\?"access_token\\?"\s*:\s*\\?"(eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+)\\?"/
  );
  if (m && m[1]) return m[1];

  let root: unknown;
  try {
    root = JSON.parse(rawInput);
  } catch {
    return null;
  }
  if (typeof root === "string") {
    try {
      root = JSON.parse(root);
    } catch {
      return null;
    }
  }
  if (!root || typeof root !== "object") return null;

  const userStr = (root as Record<string, unknown>).user;
  if (typeof userStr !== "string") return null;

  let user: unknown;
  try {
    user = JSON.parse(userStr);
  } catch {
    return null;
  }
  if (!user || typeof user !== "object") return null;

  const accessToken = (user as Record<string, unknown>).access_token;
  if (typeof accessToken === "string" && accessToken.startsWith("eyJ")) {
    return accessToken;
  }

  return null;
}

async function fetchCart(
  token: string,
  method: "GET" | "POST",
  body: unknown,
): Promise<Response> {
  const headers = new Headers(BROWSER_HEADERS);
  headers.set("Authorization", `Bearer ${token}`);

  const fetchInit: RequestInit = {
    method,
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
    redirect: "error",
  };
  if (method === "POST") {
    headers.set("Content-Type", "application/json");
    fetchInit.body =
      body !== undefined
        ? JSON.stringify(body)
        : JSON.stringify({ page: 1, limit: 100, selected_products: [] });
  }
  return fetch(FOTOYU_CART_URL, fetchInit);
}

function photosFrom(upstream: Response) {
  return boundedBytes(upstream, 8 * 1024 * 1024)
    .then((raw) => extractPhotos(raw.toString("utf8")));
}

async function handleSessionCart(
  req: Request,
  loaded: LoadedSession,
  method: "GET" | "POST",
  body: unknown,
) {
  try {
    requireCsrf(req, loaded.data);
  } catch (error) {
    return abuseResponse(error);
  }

  let session: FotoyuSession = loaded.data;
  let upstream: Response;
  try {
    upstream = await fetchCart(session.accessToken, method, body);
  } catch {
    return NextResponse.json({ error: "Gagal menghubungi server fotoyu." }, { status: 502 });
  }

  if (upstream.status === 401 || upstream.status === 403) {
    await upstream.body?.cancel();
    if (!session.refreshToken) {
      await destroyFotoyuSession(req);
      return NextResponse.json(
        { error: "Sesi login berakhir. Silakan login lagi." },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    let refreshed;
    try {
      refreshed = await refreshUpstream(session.refreshToken);
    } catch {
      refreshed = null;
    }
    if (!refreshed) {
      await destroyFotoyuSession(req);
      return NextResponse.json(
        { error: "Sesi login berakhir. Silakan login lagi." },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    session = {
      ...session,
      accessToken: refreshed.accessToken,
      refreshToken: refreshed.refreshToken,
    };
    await saveFotoyuSession(loaded.id, session);

    try {
      upstream = await fetchCart(session.accessToken, method, body);
    } catch {
      return NextResponse.json({ error: "Gagal menghubungi server fotoyu." }, { status: 502 });
    }
    if (upstream.status === 401 || upstream.status === 403) {
      await upstream.body?.cancel();
      await destroyFotoyuSession(req);
      return NextResponse.json(
        { error: "Sesi login berakhir. Silakan login lagi." },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    }
  }

  return respondWithPhotos(upstream);
}

async function respondWithPhotos(upstream: Response) {
  if (upstream.status === 404) {
    return NextResponse.json(
      { error: "Cart tidak ditemukan (mungkin keranjang kosong)." },
      { status: 404 },
    );
  }
  if (!upstream.ok) {
    return NextResponse.json(
      { error: `fotoyu mengembalikan HTTP ${upstream.status}.` },
      { status: 502 },
    );
  }

  let photos;
  try {
    photos = await photosFrom(upstream);
  } catch {
    return NextResponse.json(
      { error: "Response dari fotoyu tidak terduga (format tidak dikenal)." },
      { status: 502 },
    );
  }

  return NextResponse.json(
    { photos, count: photos.length },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function POST(req: Request) {
  try {
    checkSameOrigin(req);
    await rateLimit(req, "cart", 10);
  } catch (error) {
    return abuseResponse(error);
  }

  let payload: CartRequestBody;
  try {
    payload = (await readJsonBody(req, 128 * 1024)) as CartRequestBody;
  } catch (error) {
    return abuseResponse(error);
  }

  const method = payload.method === "GET" ? "GET" : "POST";

  const rawInput = payload.token;
  if (typeof rawInput === "string" && rawInput.trim()) {
    const token = extractToken(rawInput);
    if (!token) {
      return NextResponse.json(
        {
          error:
            "Gagal menemukan access_token di data yang kamu paste. " +
            "Pastikan kamu menyalin seluruh value dari key `persist:root` " +
            "di DevTools → Application → Local Storage → fotoyu.com.",
        },
        { status: 400 },
      );
    }

    const headers = new Headers(BROWSER_HEADERS);
    headers.set("Authorization", `Bearer ${token}`);
    const fetchInit: RequestInit = {
      method,
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
      redirect: "error",
    };
    if (method === "POST") {
      headers.set("Content-Type", "application/json");
      fetchInit.body =
        payload.body !== undefined
          ? JSON.stringify(payload.body)
          : JSON.stringify({ page: 1, limit: 100, selected_products: [] });
    }

    let upstream: Response;
    try {
      upstream = await fetch(FOTOYU_CART_URL, fetchInit);
    } catch {
      return NextResponse.json({ error: "Gagal menghubungi server fotoyu." }, { status: 502 });
    }

    if (upstream.status === 401 || upstream.status === 403) {
      await upstream.body?.cancel();
      return NextResponse.json(
        { error: "Token tidak valid atau sudah expired. Silakan login ulang atau paste data baru." },
        { status: 401 },
      );
    }

    return respondWithPhotos(upstream);
  }

  let loaded: LoadedSession | null;
  try {
    loaded = await getFotoyuSession(req);
  } catch (error) {
    return abuseResponse(error);
  }
  if (!loaded) {
    return NextResponse.json(
      { error: "Belum login ke Fotoyu. Login dulu atau isi token." },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  return handleSessionCart(req, loaded, method, payload.body);
}

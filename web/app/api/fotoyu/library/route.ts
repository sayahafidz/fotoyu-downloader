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

const LIBRARY_URL = "https://api.fotoyu.com/gs/v4/creations";

function fetchLibrary(token: string, page: number): Promise<Response> {
  const url = new URL(LIBRARY_URL);
  url.searchParams.set("page", String(page));
  url.searchParams.set("limit", "100");
  return fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json, text/plain, */*",
      Referer: "https://fotoyu.com/",
      Origin: "https://www.fotoyu.com",
    },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
}

export async function POST(req: Request) {
  try {
    checkSameOrigin(req);
    await rateLimit(req, "library", 20);
  } catch (error) {
    return abuseResponse(error);
  }

  let body: { page?: unknown };
  try {
    body = (await readJsonBody(req, 4096)) as { page?: unknown };
  } catch (error) {
    return abuseResponse(error);
  }
  const page = typeof body.page === "number" && Number.isInteger(body.page) && body.page >= 1 ? body.page : 1;

  let loaded: LoadedSession | null;
  try {
    loaded = await getFotoyuSession(req);
  } catch (error) {
    return abuseResponse(error);
  }
  if (!loaded) {
    return NextResponse.json(
      { error: "Belum login ke Fotoyu. Login dulu." },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  try {
    requireCsrf(req, loaded.data);
  } catch (error) {
    return abuseResponse(error);
  }

  let session: FotoyuSession = loaded.data;
  let res: Response;
  try {
    res = await fetchLibrary(session.accessToken, page);
  } catch {
    return NextResponse.json({ error: "Gagal menghubungi server fotoyu." }, { status: 502 });
  }

  if (res.status === 401 || res.status === 403) {
    await res.body?.cancel();
    if (session.refreshToken) {
      try {
        const refreshed = await refreshUpstream(session.refreshToken);
        if (refreshed) {
          session = {
            ...session,
            accessToken: refreshed.accessToken,
            refreshToken: refreshed.refreshToken,
          };
          await saveFotoyuSession(loaded.id, session);
          res = await fetchLibrary(session.accessToken, page);
        }
      } catch {
        // fall through to 401 below
      }
    }
    if (res.status === 401 || res.status === 403) {
      await res.body?.cancel();
      await destroyFotoyuSession(req);
      return NextResponse.json(
        { error: "Sesi login berakhir. Silakan login lagi." },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    }
  }

  if (!res.ok) {
    return NextResponse.json({ error: `Fotoyu mengembalikan HTTP ${res.status}.` }, { status: 502 });
  }

  let photos;
  try {
    const raw = (await boundedBytes(res, 8 * 1024 * 1024)).toString("utf8");
    photos = extractPhotos(raw);
  } catch {
    return NextResponse.json(
      { error: "Response fotoyu tidak dikenal." },
      { status: 502 },
    );
  }

  return NextResponse.json(
    { photos, count: photos.length },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

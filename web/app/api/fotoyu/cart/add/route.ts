import { NextResponse } from "next/server";
import { abuseResponse, checkSameOrigin, rateLimit } from "@/lib/abuse";
import { readJsonBody } from "@/lib/request-body";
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

const ADD_URL = "https://api.fotoyu.com/gs/v1/carts";

function postCart(token: string, contentIds: string[]): Promise<Response> {
  return fetch(ADD_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/plain, */*",
      Referer: "https://fotoyu.com/",
      Origin: "https://www.fotoyu.com",
    },
    body: JSON.stringify({ content_ids: contentIds }),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
}

export async function POST(req: Request) {
  try {
    checkSameOrigin(req);
    await rateLimit(req, "cart-add", 20);
  } catch (error) {
    return abuseResponse(error);
  }

  let body: { ids?: unknown };
  try {
    body = (await readJsonBody(req, 16384)) as { ids?: unknown };
  } catch (error) {
    return abuseResponse(error);
  }
  const ids = Array.isArray(body.ids)
    ? body.ids.filter((id): id is string => typeof id === "string" && id.length > 0).slice(0, 200)
    : [];
  if (ids.length === 0) {
    return NextResponse.json({ error: "Pilih minimal satu foto." }, { status: 400 });
  }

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
    res = await postCart(session.accessToken, ids);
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
          res = await postCart(session.accessToken, ids);
        }
      } catch {
        // fall through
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
    const text = await res.text().catch(() => "");
    let detail = "";
    try {
      const parsed = JSON.parse(text);
      detail = parsed?.detail?.content_ids || parsed?.message || "";
    } catch {
      detail = "";
    }
    return NextResponse.json(
      { error: detail || `Fotoyu menolak penambahan ke cart (HTTP ${res.status}).` },
      { status: res.status === 400 ? 400 : 502 },
    );
  }

  return NextResponse.json({ added: ids.length }, { headers: { "Cache-Control": "private, no-store" } });
}

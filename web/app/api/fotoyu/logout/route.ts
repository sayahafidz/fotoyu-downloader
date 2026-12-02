import { NextResponse } from "next/server";
import { abuseResponse, checkSameOrigin, rateLimit } from "@/lib/abuse";
import {
  clearSessionCookies,
  destroyFotoyuSession,
  getFotoyuSession,
  requireCsrf,
} from "@/lib/fotoyu-auth";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    checkSameOrigin(req);
    await rateLimit(req, "fotoyu-logout", 10);
  } catch (error) {
    return abuseResponse(error);
  }

  try {
    const loaded = await getFotoyuSession(req);
    if (loaded) {
      requireCsrf(req, loaded.data);
      await destroyFotoyuSession(req);
    }
  } catch (error) {
    return abuseResponse(error);
  }

  const headers = new Headers({ "Cache-Control": "private, no-store" });
  for (const value of clearSessionCookies(req)) headers.append("Set-Cookie", value);
  return NextResponse.json({ authenticated: false }, { headers });
}

import { NextResponse } from "next/server";
import { abuseResponse, rateLimit } from "@/lib/abuse";
import { getFotoyuSession, maskIdentifier } from "@/lib/fotoyu-auth";

export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    await rateLimit(req, "fotoyu-session", 60);
    const loaded = await getFotoyuSession(req);
    return NextResponse.json(
      {
        authenticated: Boolean(loaded),
        identifier: loaded ? maskIdentifier(loaded.data.identifier) : null,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return abuseResponse(error);
  }
}

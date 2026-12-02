import { NextResponse } from "next/server";
import { abuseResponse, checkSameOrigin, rateLimit } from "@/lib/abuse";
import { readJsonBody } from "@/lib/request-body";
import { getSettings } from "@/lib/settings";
import { bumpLogin } from "@/lib/stats";
import {
  createFotoyuSession,
  loginUpstream,
  normalizeCredentials,
} from "@/lib/fotoyu-auth";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    checkSameOrigin(req);
    await rateLimit(req, "fotoyu-login", 5, 900);
  } catch (error) {
    return abuseResponse(error);
  }
  if (!(await getSettings()).fotoyuLoginEnabled) return NextResponse.json({ error: "Login ke Fotoyu sedang dinonaktifkan." }, { status: 503 });

  let body: Record<string, unknown>;
  try {
    body = (await readJsonBody(req, 4096)) as Record<string, unknown>;
  } catch (error) {
    return abuseResponse(error);
  }

  let identifier: string;
  let password: string;
  try {
    ({ identifier, password } = normalizeCredentials(body));
  } catch (error) {
    return abuseResponse(error);
  }

  try {
    const tokens = await loginUpstream(identifier, password);
    const { cookies, maskedIdentifier } = await createFotoyuSession(req, identifier, tokens);
    await bumpLogin(req, identifier);
    const headers = new Headers({ "Cache-Control": "private, no-store" });
    for (const value of cookies) headers.append("Set-Cookie", value);
    return NextResponse.json(
      { authenticated: true, identifier: maskedIdentifier },
      { headers },
    );
  } catch (error) {
    return abuseResponse(error);
  }
}

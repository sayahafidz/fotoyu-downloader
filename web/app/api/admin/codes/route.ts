import { abuseResponse, checkSameOrigin, rateLimit, abuseStore, AbuseError } from "@/lib/abuse";
import { requireAdmin } from "@/lib/admin";
import { createRedeemCode, listRedeemCodes, codeKey } from "@/lib/credits";
import { readJsonBody } from "@/lib/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    return Response.json({ codes: await listRedeemCodes() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return abuseResponse(error);
  }
}

export async function POST(req: Request) {
  try {
    checkSameOrigin(req);
    await requireAdmin(req);
    await rateLimit(req, "admin-create-code", 30);

    const body = await readJsonBody(req, 2048);
    const count = typeof body.count === "number" && Number.isInteger(body.count) ? body.count : 1;
    if (count < 1 || count > 50) throw new AbuseError("Jumlah kode harus 1-50.", 400, 0, "INVALID_CODE_COUNT");

    const codes: string[] = [];
    for (let i = 0; i < count; i += 1) {
      codes.push(await createRedeemCode(body.credits, body.maxUses, body.days));
    }
    return Response.json({ codes }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return abuseResponse(error);
  }
}

export async function PATCH(req: Request) {
  try {
    checkSameOrigin(req);
    await requireAdmin(req);

    const body = await readJsonBody(req, 2048);
    const { code, active } = body;
    if (typeof code !== "string" || !/^FOTO-[A-F0-9]{16}$/.test(code)) throw new AbuseError("Kode tidak valid.", 400, 0, "INVALID_CODE");
    if (typeof active !== "boolean") throw new AbuseError("Status aktif harus boolean.", 400, 0, "INVALID_CODE_STATUS");

    const store = await abuseStore();
    const key = codeKey(code);
    if (!(await store.exists(key))) throw new AbuseError("Kode tidak ditemukan.", 404, 0, "CODE_NOT_FOUND");
    await store.hSet(key, "active", active ? "1" : "0");
    return Response.json({ success: true });
  } catch (error) {
    return abuseResponse(error);
  }
}

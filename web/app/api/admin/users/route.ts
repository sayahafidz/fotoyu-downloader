import { abuseResponse, checkSameOrigin } from "@/lib/abuse";
import { requireAdmin } from "@/lib/admin";
import { listUsers, setCredits } from "@/lib/stats";
import { readJsonBody } from "@/lib/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    return Response.json({ users: await listUsers() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return abuseResponse(error);
  }
}

export async function PATCH(req: Request) {
  try {
    checkSameOrigin(req);
    await requireAdmin(req);
    const body = await readJsonBody(req, 2048);
    if (typeof body.browser !== "string" || !/^[a-f0-9]{64}$/.test(body.browser)) {
      return Response.json({ error: "Identitas pengguna tidak valid." }, { status: 400 });
    }
    if (typeof body.credits !== "number" || !Number.isInteger(body.credits) || body.credits < 0 || body.credits > 100000) {
      return Response.json({ error: "Kredit harus bilangan bulat 0-100000." }, { status: 400 });
    }
    await setCredits(body.browser, body.credits);
    return Response.json({ success: true, credits: body.credits }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return abuseResponse(error);
  }
}

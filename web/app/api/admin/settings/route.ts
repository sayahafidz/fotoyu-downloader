import { abuseResponse, checkSameOrigin } from "@/lib/abuse";
import { requireAdmin } from "@/lib/admin";
import { getSettings, updateSettings } from "@/lib/settings";
import { readJsonBody } from "@/lib/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    return Response.json({ settings: await getSettings() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return abuseResponse(error);
  }
}

export async function PATCH(req: Request) {
  try {
    checkSameOrigin(req);
    await requireAdmin(req);
    const body = await readJsonBody(req, 2048);
    return Response.json({ settings: await updateSettings(body as Record<string, unknown>) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return abuseResponse(error);
  }
}

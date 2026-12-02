import { abuseResponse, checkSameOrigin, rateLimit } from "@/lib/abuse";
import { bumpDownload } from "@/lib/stats";
import { readJsonBody } from "@/lib/request-body";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    checkSameOrigin(req);
    await rateLimit(req, "stats-download", 120);
  } catch (error) {
    return abuseResponse(error);
  }

  let body: { count?: unknown };
  try {
    body = (await readJsonBody(req, 2048)) as { count?: unknown };
  } catch (error) {
    return abuseResponse(error);
  }
  const count = typeof body.count === "number" && Number.isInteger(body.count) && body.count >= 1 && body.count <= 10000 ? body.count : 1;

  await bumpDownload(req, count);
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

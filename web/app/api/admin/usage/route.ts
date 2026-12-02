import { abuseResponse } from "@/lib/abuse";
import { abuseStore, dailyWindow } from "@/lib/abuse";
import { requireAdmin } from "@/lib/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const store = await abuseStore();
    const { day } = dailyWindow();

    const [creditKeys, sessionKeys, quotaKeys] = await Promise.all([
      store.keys("credits:*"),
      store.keys("fotoyu:session:*"),
      store.keys(`quota:${day}:browser:*`),
    ]);

    const creditValues = creditKeys.length ? await store.mGet(creditKeys) : [];
    const quotaValues = quotaKeys.length ? await store.mGet(quotaKeys) : [];

    const creditsByBrowser = new Map<string, number>();
    creditKeys.forEach((key, index) => {
      const browser = key.slice("credits:".length);
      creditsByBrowser.set(browser, Math.max(0, Number(creditValues[index] || 0)));
    });

    const usedByBrowser = new Map<string, number>();
    quotaKeys.forEach((key, index) => {
      const browser = key.slice(`quota:${day}:browser:`.length);
      usedByBrowser.set(browser, Math.max(0, Number(quotaValues[index] || 0)));
    });

    const users = Array.from(new Set([...creditsByBrowser.keys(), ...usedByBrowser.keys()]))
      .map((browser) => ({
        browser,
        credits: creditsByBrowser.get(browser) || 0,
        usedToday: usedByBrowser.get(browser) || 0,
      }))
      .sort((a, b) => b.credits - a.credits)
      .slice(0, 200);

    return Response.json(
      {
        totals: {
          users: users.length,
          loggedInSessions: sessionKeys.length,
          totalCredits: users.reduce((sum, user) => sum + user.credits, 0),
          usedToday: users.reduce((sum, user) => sum + user.usedToday, 0),
        },
        users,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return abuseResponse(error);
  }
}

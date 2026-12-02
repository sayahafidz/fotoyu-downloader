// Per-browser usage counters stored in Redis.

import { abuseStore, dailyWindow, visitorIdentity } from "./abuse.ts";

export interface UserStat {
  browser: string;
  username: string;
  credits: number;
  loginCount: number;
  downloadCount: number;
  watermarkTotal: number;
  usedToday: number;
  lastLogin: number;
}

function browserOf(req: Request): string {
  return visitorIdentity(req).browser;
}

export async function bumpLogin(req: Request, identifier?: string): Promise<void> {
  const store = await abuseStore();
  const browser = browserOf(req);
  const multi = store.multi()
    .incr(`login:count:${browser}`)
    .set(`login:last:${browser}`, String(Date.now()));
  if (identifier) multi.set(`username:${browser}`, identifier);
  await multi.exec();
}

export async function bumpWatermark(req: Request): Promise<void> {
  const store = await abuseStore();
  await store.incr(`watermark:total:${browserOf(req)}`);
}

export async function bumpDownload(req: Request, count: number): Promise<void> {
  if (!Number.isInteger(count) || count < 1) return;
  const store = await abuseStore();
  await store.incrBy(`download:count:${browserOf(req)}`, count);
}

export async function listUsers(limit = 200): Promise<UserStat[]> {
  const store = await abuseStore();
  const [creditKeys, loginKeys, downloadKeys, wmKeys, usernameKeys] = await Promise.all([
    store.keys("credits:*"),
    store.keys("login:count:*"),
    store.keys("download:count:*"),
    store.keys("watermark:total:*"),
    store.keys("username:*"),
  ]);

  const browsers = new Set<string>();
  for (const key of [...creditKeys, ...loginKeys, ...downloadKeys, ...wmKeys, ...usernameKeys]) {
    browsers.add(key.slice(key.lastIndexOf(":") + 1));
  }

  const { day } = dailyWindow();
  const list = [...browsers].slice(0, limit);
  const keys = list.flatMap((browser) => [
    `credits:${browser}`,
    `login:count:${browser}`,
    `download:count:${browser}`,
    `watermark:total:${browser}`,
    `login:last:${browser}`,
    `quota:${day}:browser:${browser}`,
    `username:${browser}`,
  ]);
  const values = keys.length ? await store.mGet(keys) : [];

  return list.map((browser, index) => {
    const base = index * 7;
    return {
      browser,
      username: values[base + 6] || "",
      credits: Math.max(0, Number(values[base] || 0)),
      loginCount: Math.max(0, Number(values[base + 1] || 0)),
      downloadCount: Math.max(0, Number(values[base + 2] || 0)),
      watermarkTotal: Math.max(0, Number(values[base + 3] || 0)),
      lastLogin: Math.max(0, Number(values[base + 4] || 0)),
      usedToday: Math.max(0, Number(values[base + 5] || 0)),
    };
  }).sort((a, b) => b.credits - a.credits);
}

export async function setCredits(browser: string, credits: number): Promise<void> {
  const store = await abuseStore();
  await store.set(`credits:${browser}`, String(credits));
}

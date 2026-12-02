// Server-side feature settings stored in Redis, editable from the admin panel.

import { abuseStore, AbuseError } from "./abuse.ts";

export interface AppSettings {
  watermarkEnabled: boolean;
  fotoyuLoginEnabled: boolean;
  proxyEnabled: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  watermarkEnabled: true,
  fotoyuLoginEnabled: true,
  proxyEnabled: true,
};

const KEY = "settings:app";
const BOOL_FIELDS = ["watermarkEnabled", "fotoyuLoginEnabled", "proxyEnabled"] as const;

function toBoolean(raw: Record<string, string>, field: (typeof BOOL_FIELDS)[number], fallback: boolean): boolean {
  return raw[field] === undefined ? fallback : raw[field] === "1";
}

export async function getSettings(): Promise<AppSettings> {
  const store = await abuseStore();
  const raw = await store.hGetAll(KEY);
  return {
    watermarkEnabled: toBoolean(raw, "watermarkEnabled", DEFAULT_SETTINGS.watermarkEnabled),
    fotoyuLoginEnabled: toBoolean(raw, "fotoyuLoginEnabled", DEFAULT_SETTINGS.fotoyuLoginEnabled),
    proxyEnabled: toBoolean(raw, "proxyEnabled", DEFAULT_SETTINGS.proxyEnabled),
  };
}

export async function updateSettings(patch: Record<string, unknown>): Promise<AppSettings> {
  const entries: Record<string, string> = {};
  for (const field of BOOL_FIELDS) {
    if (field in patch) {
      if (typeof patch[field] !== "boolean") {
        throw new AbuseError("Nilai pengaturan harus boolean (true/false).", 400, 0, "INVALID_SETTINGS");
      }
      entries[field] = patch[field] ? "1" : "0";
    }
  }
  if (Object.keys(entries).length === 0) {
    throw new AbuseError("Tidak ada pengaturan yang berubah.", 400, 0, "NO_SETTINGS");
  }
  const store = await abuseStore();
  await store.hSet(KEY, entries);
  return getSettings();
}

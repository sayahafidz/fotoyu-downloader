"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import DarkModeToggle from "@/components/DarkModeToggle";

interface Code {
  code: string;
  credits: string;
  maxUses: string;
  uses: string;
  active: string;
  expiresAt: string;
  createdAt: string;
}

type Filter = "all" | "active" | "used" | "expired" | "disabled";

async function api(path: string, init?: RequestInit) {
  const response = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Permintaan gagal.");
  return data;
}

function statusOf(code: Code): { key: Exclude<Filter, "all">; label: string } {
  const expired = Number(code.expiresAt) <= Date.now();
  if (code.active !== "1") return { key: "disabled", label: "Dinonaktifkan" };
  if (expired) return { key: "expired", label: "Kedaluwarsa" };
  if (Number(code.uses) >= Number(code.maxUses)) return { key: "used", label: "Habis" };
  return { key: "active", label: "Aktif" };
}

export default function AdminPage() {
  const [authenticated, setAuthenticated] = useState(false);
  const [checking, setChecking] = useState(true);
  const [password, setPassword] = useState("");
  const [credits, setCredits] = useState(5);
  const [maxUses, setMaxUses] = useState(1);
  const [days, setDays] = useState(7);
  const [count, setCount] = useState(1);
  const [filter, setFilter] = useState<Filter>("all");
  const [codes, setCodes] = useState<Code[]>([]);
  const [created, setCreated] = useState<string[]>([]);
  const [settings, setSettings] = useState<{ watermarkEnabled: boolean; fotoyuLoginEnabled: boolean; proxyEnabled: boolean } | null>(null);
  const [usage, setUsage] = useState<{ totals: { users: number; loggedInSessions: number; totalCredits: number; usedToday: number }; users: { browser: string; credits: number; usedToday: number }[] } | null>(null);
  const [users, setUsers] = useState<{ browser: string; username: string; credits: number; loginCount: number; downloadCount: number; watermarkTotal: number; usedToday: number; lastLogin: number }[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadCodes = useCallback(async () => {
    const data = await api("/api/admin/codes");
    setCodes(data.codes);
  }, []);
  const loadSettings = useCallback(async () => {
    setSettings((await api("/api/admin/settings")).settings);
  }, []);
  const loadUsage = useCallback(async () => {
    setUsage(await api("/api/admin/usage"));
  }, []);
  const loadUsers = useCallback(async () => {
    setUsers((await api("/api/admin/users")).users);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/session", { cache: "no-store" }).then(async (response) => {
      if (!active) return;
      if (response.ok) {
        setAuthenticated(true);
        await Promise.all([loadCodes(), loadSettings(), loadUsage(), loadUsers()].map((task) => task.catch(() => {})));
      } else if (response.status !== 401) {
        const data = await response.json();
        setError(data.error || "Sesi gagal dimuat.");
      }
    }).catch(() => {
      if (active) setError("Server tidak dapat dihubungi.");
    }).finally(() => {
      if (active) setChecking(false);
    });
    return () => { active = false; };
  }, [loadCodes]);

  const stats = useMemo(() => {
    const result = { total: codes.length, active: 0, used: 0, expired: 0, disabled: 0 };
    codes.forEach((code) => { result[statusOf(code).key] += 1; });
    return result;
  }, [codes]);

  const filtered = useMemo(() => (
    filter === "all" ? codes : codes.filter((code) => statusOf(code).key === filter)
  ), [codes, filter]);

  const action = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Permintaan gagal.");
    } finally {
      setBusy(false);
    }
  };

  const copyCodes = async (list: string[]) => {
    await navigator.clipboard.writeText(list.join("\n"));
    setMessage(`${list.length} kode tersalin.`);
  };

  const setActive = (code: string, active: boolean) => action(async () => {
    await api("/api/admin/codes", { method: "PATCH", body: JSON.stringify({ code, active }) });
    await loadCodes();
    setMessage(active ? "Kode diaktifkan." : "Kode dinonaktifkan.");
  });

  return (
    <main className="app-shell">
      <header className="app-header">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3">
          <a href="/" className="app-wordmark">Fotoyu<span>Admin</span></a>
          <DarkModeToggle />
        </div>
      </header>

      <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl">Kontrol kredit</h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">Buat, kelola, dan pantau kode redeem hapus watermark.</p>
          </div>
          {authenticated && (
            <button type="button" disabled={busy} className="btn-secondary"
              onClick={() => action(async () => {
                await api("/api/admin/session", { method: "DELETE" });
                setAuthenticated(false);
                setCodes([]);
                setCreated([]);
                setFilter("all");
              })}>
              Keluar
            </button>
          )}
        </div>

        {error && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">{error}</p>}
        {message && <p role="status" className="tool-panel p-4 text-sm">{message}</p>}

        {checking ? (
          <p role="status">Memuat sesi…</p>
        ) : !authenticated ? (
          <form className="import-panel mx-auto max-w-md space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              action(async () => {
                await api("/api/admin/session", { method: "POST", body: JSON.stringify({ password }) });
                setPassword("");
                setAuthenticated(true);
                await loadCodes();
              });
            }}>
            <h2 className="text-xl font-semibold">Login admin</h2>
            <label htmlFor="admin-password" className="block text-sm font-medium">Password</label>
            <input id="admin-password" type="password" autoComplete="current-password" required maxLength={512}
              value={password} onChange={(event) => setPassword(event.target.value)} className="field" />
            <button type="submit" disabled={busy} className="btn-primary w-full">{busy ? "Memeriksa…" : "Masuk"}</button>
          </form>
        ) : (
          <>
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-5" aria-label="Ringkasan kode">
              {([["total", "Semua kode"], ["active", "Aktif"], ["used", "Habis"], ["expired", "Kedaluwarsa"], ["disabled", "Nonaktif"]] as const).map(([key, label]) => (
                <button key={key} type="button" onClick={() => setFilter(key as Filter)} className="tool-panel p-4 text-left" aria-pressed={filter === key}>
                  <span className="block text-2xl font-extrabold">{stats[key]}</span>
                  <span className="mt-1 block text-xs text-slate-600 dark:text-slate-400">{label}</span>
                </button>
              ))}
            </section>

            <form className="tool-panel space-y-4 p-5"
              onSubmit={(event) => {
                event.preventDefault();
                action(async () => {
                  const result = await api("/api/admin/codes", { method: "POST", body: JSON.stringify({ credits, maxUses, days, count }) });
                  await loadCodes();
                  setCreated(result.codes);
                  setMessage(`${result.codes.length} kode dibuat.`);
                });
              }}>
              <h2 className="text-xl font-semibold">Buat kode redeem</h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className="space-y-2 text-sm font-medium"><span>Kredit per penukaran</span>
                  <input type="number" min={1} max={1000} required className="field" value={credits} onChange={(event) => setCredits(Number(event.target.value))} /></label>
                <label className="space-y-2 text-sm font-medium"><span>Maksimal penukaran</span>
                  <input type="number" min={1} max={1000} required className="field" value={maxUses} onChange={(event) => setMaxUses(Number(event.target.value))} /></label>
                <label className="space-y-2 text-sm font-medium"><span>Berlaku (hari)</span>
                  <input type="number" min={1} max={365} required className="field" value={days} onChange={(event) => setDays(Number(event.target.value))} /></label>
                <label className="space-y-2 text-sm font-medium"><span>Jumlah kode</span>
                  <input type="number" min={1} max={50} required className="field" value={count} onChange={(event) => setCount(Number(event.target.value))} /></label>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400">Satu browser hanya bisa menukar kode yang sama sekali. Kredit dipakai setelah kuota gratis harian habis.</p>
              <button type="submit" disabled={busy} className="btn-primary">{busy ? "Menyimpan…" : `Buat ${count} kode`}</button>
            </form>

            {created.length > 0 && (
              <section className="tool-panel space-y-3 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold">Kode baru</h2>
                  <button type="button" className="btn-secondary" onClick={() => copyCodes(created)}>Salin semua</button>
                </div>
                <ul className="space-y-2">
                  {created.map((code) => (
                    <li key={code} className="flex items-center justify-between gap-3 rounded-lg bg-slate-950 p-3">
                      <code className="break-all text-sm font-semibold text-white">{code}</code>
                      <button type="button" className="btn-quiet" onClick={() => copyCodes([code])}>Salin</button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-semibold">Kode terbaru</h2>
                <button type="button" disabled={busy} className="btn-quiet" onClick={() => action(loadCodes)}>Muat ulang</button>
              </div>

              <div className="segmented" role="group" aria-label="Filter kode">
                {([["all", "Semua"], ["active", "Aktif"], ["used", "Habis"], ["expired", "Kedaluwarsa"], ["disabled", "Nonaktif"]] as const).map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>
                ))}
              </div>

              {!filtered.length && <p className="tool-panel p-5">{codes.length ? "Tidak ada kode pada filter ini." : "Belum ada kode. Buat kode pertama di atas."}</p>}
              {filtered.map((code) => {
                const status = statusOf(code);
                const unavailable = status.key !== "active";
                return (
                  <article key={code.code} className="tool-panel space-y-3 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <code className="break-all text-sm font-semibold">{code.code}</code>
                      <span className="rounded-full border border-slate-300 px-3 py-1 text-xs font-semibold dark:border-slate-700">{status.label}</span>
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      {code.credits} kredit · {code.uses}/{code.maxUses} penukaran · Berlaku sampai{" "}
                      {new Date(Number(code.expiresAt)).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-500">
                      Dibuat {new Date(Number(code.createdAt)).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="btn-secondary"
                        onClick={() => action(async () => {
                          await navigator.clipboard.writeText(code.code);
                          setMessage("Kode tersalin.");
                        })}>Salin kode</button>
                      {unavailable
                        ? code.active !== "1" && (
                            <button type="button" disabled={busy} className="btn-quiet" onClick={() => setActive(code.code, true)}>Aktifkan kembali</button>
                          )
                        : (
                            <button type="button" disabled={busy} className="btn-quiet" onClick={() => setActive(code.code, false)}>Nonaktifkan</button>
                          )}
                    </div>
                  </article>
                );
              })}
            </section>

            <section className="rise space-y-4" style={{ animationDelay: "80ms" }}>
              <h2 className="text-xl font-semibold">Pengaturan fitur</h2>
              <form className="tool-panel space-y-4 p-5" onSubmit={(event) => {
                event.preventDefault();
                if (!settings) return;
                action(async () => {
                  setSettings((await api("/api/admin/settings", { method: "PATCH", body: JSON.stringify(settings) })).settings);
                  setMessage("Pengaturan disimpan.");
                });
              }}>
                {settings && ([["watermarkEnabled", "Hapus watermark"], ["fotoyuLoginEnabled", "Login Fotoyu"], ["proxyEnabled", "Proxy foto CDN"]] as const).map(([key, label]) => (
                  <label key={key} className="setting-row">
                    <input type="checkbox" checked={settings[key]} onChange={(event) => setSettings({ ...settings, [key]: event.target.checked })} />
                    <span>{label}<span className="setting-help">{key === "watermarkEnabled" ? "Izinkan pengguna memproses hapus watermark." : key === "fotoyuLoginEnabled" ? "Izinkan login dan sinkronisasi akun Fotoyu." : "Izinkan server memproksi foto dari CDN Fotoyu."}</span></span>
                  </label>
                ))}
                <button type="submit" disabled={busy || !settings} className="btn-primary">{busy ? "Menyimpan…" : "Simpan pengaturan"}</button>
              </form>
            </section>

            <section className="rise space-y-4" style={{ animationDelay: "140ms" }}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-semibold">Pengguna & penggunaan</h2>
                <button type="button" disabled={busy} className="btn-quiet" onClick={() => action(loadUsage)}>Muat ulang</button>
              </div>
              {usage && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {([["users", "Pengguna (browser)"], ["loggedInSessions", "Sesi login aktif"], ["totalCredits", "Total kredit tersisa"], ["usedToday", "Watermark hari ini"]] as const).map(([key, label]) => (
                    <div key={key} className="stat-tile tool-panel p-4">
                      <span className="block text-2xl font-extrabold">{usage.totals[key]}</span>
                      <span className="mt-1 block text-xs text-slate-600 dark:text-slate-400">{label}</span>
                    </div>
                  ))}
                </div>
              )}
              {users.length > 0 ? (
                <div className="tool-panel overflow-x-auto p-4">
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-xs text-slate-500 dark:text-slate-400"><th className="py-2 pr-3">Username</th><th className="py-2 pr-3">Browser</th><th className="py-2 pr-3">Login</th><th className="py-2 pr-3">Download</th><th className="py-2 pr-3">Watermark</th><th className="py-2 pr-3">Kredit</th><th className="py-2 pr-3">Aktif</th><th className="py-2">Atur kredit</th></tr></thead>
                    <tbody>
                      {users.map((user) => (
                        <UserRow key={user.browser} user={user} busy={busy} onSaved={loadUsers} />
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="tool-panel p-5">Belum ada data pengguna.</p>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}

function UserRow({ user, busy, onSaved }: { user: { browser: string; username: string; credits: number; loginCount: number; downloadCount: number; watermarkTotal: number; usedToday: number; lastLogin: number }; busy: boolean; onSaved: () => Promise<void> }) {
  const [credits, setCredits] = useState(String(user.credits));
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const value = Number(credits);
    if (!Number.isInteger(value) || value < 0) return;
    setSaving(true);
    try {
      await api("/api/admin/users", { method: "PATCH", body: JSON.stringify({ browser: user.browser, credits: value }) });
      await onSaved();
    } finally {
      setSaving(false);
    }
  };
  const adjust = async (delta: number) => {
    const value = Math.max(0, Number(credits || 0) + delta);
    setCredits(String(value));
    setSaving(true);
    try {
      await api("/api/admin/users", { method: "PATCH", body: JSON.stringify({ browser: user.browser, credits: value }) });
      await onSaved();
    } finally {
      setSaving(false);
    }
  };
  return (
    <tr className="border-t border-slate-200 dark:border-slate-800">
      <td className="py-2 pr-3">{user.username || "—"}</td>
      <td className="py-2 pr-3 font-mono text-xs">{user.browser.slice(0, 12)}…</td>
      <td className="py-2 pr-3">{user.loginCount}</td>
      <td className="py-2 pr-3">{user.downloadCount}</td>
      <td className="py-2 pr-3">{user.watermarkTotal}</td>
      <td className="py-2 pr-3 font-semibold">{user.credits}</td>
      <td className="py-2 pr-3 text-xs text-slate-500 dark:text-slate-400">{user.lastLogin ? new Date(user.lastLogin).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }) : "—"}</td>
      <td className="py-2">
        <div className="flex items-center gap-2">
          <button type="button" className="btn-quiet" disabled={busy || saving} onClick={() => adjust(-1)} aria-label="Kurangi 1 kredit">−1</button>
          <input type="number" min={0} value={credits} disabled={busy || saving} onChange={(event) => setCredits(event.target.value)} className="field w-24" aria-label="Kredit" />
          <button type="button" className="btn-quiet" disabled={busy || saving} onClick={() => adjust(1)} aria-label="Tambah 1 kredit">+1</button>
          <button type="button" className="btn-secondary" disabled={busy || saving} onClick={save}>Simpan</button>
        </div>
      </td>
    </tr>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import LoginForm from "@/components/LoginForm";
import EnhanceForm from "@/components/EnhanceForm";
import PhotoGrid, { type DownloadExecutionOptions } from "@/components/PhotoGrid";
import ProgressOverlay from "@/components/ProgressOverlay";
import HelpSection from "@/components/HelpSection";
import DarkModeToggle from "@/components/DarkModeToggle";
import AndroidGuideModal from "@/components/AndroidGuideModal";
import CartGuideModal from "@/components/CartGuideModal";
import { ToastContainer, useToast } from "@/components/Toast";
import {
  downloadAllWithOptions,
  downloadBatchDirectSequential,
  type DownloadAllProgress,
} from "@/lib/download";
import {
  addToCart,
  trackDownloads,
  fetchCartWithSession,
  fetchLibraryWithSession,
  getFotoyuSession,
  loginFotoyu,
  logoutFotoyu,
} from "@/lib/session";
import type { Photo } from "@/lib/parse";

type Phase = "idle" | "parsing" | "preview" | "zipping" | "error";

export default function HomePage() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<DownloadAllProgress | null>(null);
  const [session, setSession] = useState<{ identifier?: string | null } | null>(null);
  const [source, setSource] = useState<"cart" | "library">("cart");
  const [view, setView] = useState<"photos" | "prompt">("photos");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [abortController, setAbortController] = useState<AbortController | null>(null);
  const [isAndroidGuideOpen, setIsAndroidGuideOpen] = useState(false);
  const [isCartGuideOpen, setIsCartGuideOpen] = useState(false);
  const { toasts, addToast, removeToast } = useToast();
  const galleryHeading = useRef<HTMLHeadingElement>(null);
  const importHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (phase === "preview") galleryHeading.current?.focus();
  }, [photos]);

  const filteredPhotos = useMemo(() => {
    if (!searchQuery.trim()) return photos;
    const q = searchQuery.toLowerCase();
    return photos.filter(
      (p) =>
        p.filename.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.creator_name.toLowerCase().includes(q)
    );
  }, [photos, searchQuery]);

  const applyCartPhotos = useCallback((nextPhotos: Photo[], message: string) => {
    setPhotos(nextPhotos);
    setSearchQuery("");
    setSelectedIds(new Set());
    setPhase("preview");
    addToast({ type: "success", message });
  }, [addToast]);

  const loadPhotos = useCallback(async (nextSource: "cart" | "library") => {
    setPhase("parsing");
    setError(null);
    try {
      const photos = nextSource === "cart"
        ? await fetchCartWithSession()
        : await fetchLibraryWithSession(1);
      if (photos.length === 0) {
        setPhase("idle");
        addToast({ type: "success", message: nextSource === "cart" ? "Keranjang masih kosong." : "Belum ada foto di Semua Foto." });
        return;
      }
      setSource(nextSource);
      applyCartPhotos(photos, `${photos.length} foto ditemukan.`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Terjadi kesalahan.";
      if (e instanceof Error && "status" in e && (e as Error & { status?: number }).status === 401) {
        setSession(null);
      }
      setError(msg);
      setPhase("error");
    }
  }, [applyCartPhotos, addToast]);

  const handleLogin = useCallback(async (identifier: string, password: string) => {
    setPhase("parsing");
    setError(null);
    try {
      const status = await loginFotoyu(identifier, password);
      setSession({ identifier: status.identifier ?? null });
      await loadPhotos("cart");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Login gagal.");
      setPhase("error");
    }
  }, [loadPhotos]);

  const handleAddToCart = useCallback(async (ids: string[]) => {
    setError(null);
    try {
      await addToCart(ids);
      addToast({ type: "success", message: `${ids.length} foto masuk ke cart.` });
      await loadPhotos("cart");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menambahkan ke cart.");
      setPhase("error");
    }
  }, [addToast, loadPhotos]);

  const handleLogout = useCallback(async () => {
    try {
      await logoutFotoyu();
    } catch {
      // Sesi lokal tetap dibersihkan walau server tidak menjawab.
    }
    setSession(null);
    setPhotos([]);
    setSelectedIds(new Set());
    setSearchQuery("");
    setError(null);
    setPhase("idle");
    addToast({ type: "success", message: "Berhasil keluar dari sesi Fotoyu." });
  }, [addToast]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const status = await getFotoyuSession();
      if (cancelled || !status.authenticated) return;
      setSession({ identifier: status.identifier });
      await loadPhotos("cart");
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Unified batch download handler supporting both Direct Sequential and ZIP formats
  const handleDownloadAll = useCallback(
    async ({
      watermarkSettings,
      downloadMode = "direct",
      autoEnhance = false,
      folderByCreator = true,
      photoIds,
    }: DownloadExecutionOptions) => {
      const requestedIds = new Set(photoIds);
      const toDownload = photos.filter(p => requestedIds.has(p.id));
      if (!toDownload.length) {
        addToast({ type: "error", message: "Pilih minimal satu foto untuk diunduh." });
        return;
      }

      setPhase("zipping");
      setError(null);
      setProgress({
        done: 0,
        total: toDownload.length,
        current: "Mempersiapkan pengunduhan...",
        mode: downloadMode,
        stage: "fetching",
        watermarkEnabled: watermarkSettings.enabled,
      });

      const controller = new AbortController();
      setAbortController(controller);

      try {
        let res: { succeeded: number; failed: number };

        if (downloadMode === "direct") {
          // Direct parallel download straight to device / Android downloads folder
          res = await downloadBatchDirectSequential(
            toDownload,
            (p) => setProgress(p),
            {
              removeWatermark: watermarkSettings.enabled,
              watermarkSettings,
              autoEnhance,
            },
            350,
            controller.signal
          );
        } else {
          // Bundled ZIP archive with optional Creator folder structure
          res = await downloadAllWithOptions(
            toDownload,
            (p) => setProgress(p),
            {
              removeWatermark: watermarkSettings.enabled,
              watermarkSettings,
              autoEnhance,
              folderByCreator,
            },
            0,
            controller.signal
          );
        }

        setPhase("preview");
        setProgress(null);
        if (res.failed === 0) setSelectedIds(new Set());
        if (res.succeeded > 0) void trackDownloads(res.succeeded);

        if (res.failed > 0) {
          addToast({
            type: "info",
            message: `${res.succeeded} foto berhasil diunduh (${res.failed} foto gagal).`,
          });
        } else {
          addToast({
            type: "success",
            message:
              downloadMode === "direct"
                 ? `${toDownload.length} foto dikirim ke browser. Izinkan download beberapa file jika diminta.`
                : `${toDownload.length} foto berhasil diunduh sebagai ZIP.`,
          });
        }
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") {
          addToast({ type: "info", message: "Proses download dibatalkan." });
          setPhase("preview");
          setProgress(null);
          return;
        }
        const msg = e instanceof Error ? e.message : "Gagal mengunduh.";
        setError(msg);
        setPhase("preview");
        setProgress((p) => (p ? { ...p, current: msg } : null));
        addToast({ type: "error", message: msg });
      } finally {
        setAbortController(null);
      }
    },
    [photos, selectedIds, addToast]
  );

  const handleCancelDownload = useCallback(() => {
    abortController?.abort();
  }, [abortController]);

  const handleReset = useCallback(() => {
    setError(null);
    setProgress(null);
    setSearchQuery("");
    setSelectedIds(new Set());
    void loadPhotos(source);
  }, [loadPhotos, source]);

  const zipping = phase === "zipping";

  return (
    <main className="app-shell">
      <a href="#app-content" className="skip-link">Lewati ke konten</a>
      <header className="app-header">
        <div className="mx-auto max-w-6xl px-4 py-3 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-col items-start gap-1 sm:gap-2">
              <p className="app-wordmark">Fotoyu<span>Downloader</span></p>
            </div>

            <div className="flex items-center gap-2">
              <DarkModeToggle />
            </div>
          </div>
        </div>
      </header>

      {/* Main Body */}
      <section id="app-content" className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-8 space-y-5">
        <div className="mx-auto flex max-w-6xl justify-center">
          <div className="segmented" role="group" aria-label="Mode halaman">
            <button type="button" aria-pressed={view === "photos"} onClick={() => setView("photos")}>Foto saya</button>
            <button type="button" aria-pressed={view === "prompt"} onClick={() => setView("prompt")}>Prompt editor</button>
          </div>
        </div>

        {view === "prompt" && <EnhanceForm />}

        {view === "photos" && !session && (
          <div className="import-flow space-y-6">
            <div className="import-intro">
              <h1 ref={importHeading} tabIndex={-1}>Login dulu.<br /><span>Foto kamu menunggu.</span></h1>
              <p className="mt-2 text-base text-slate-600 dark:text-slate-400">Masuk dengan akun Fotoyu untuk memuat semua foto di keranjangmu.</p>
              <button type="button" onClick={() => setIsCartGuideOpen(true)} className="btn-secondary mt-5">
                📖 Cara menampilkan foto dari aplikasi FOTOYU
              </button>
            </div>
            <LoginForm onLogin={(identifier, password) => void handleLogin(identifier, password)} loading={phase === "parsing"} />
            {phase === "error" && error && <ErrorBanner message={error} onRetry={() => { setError(null); setPhase("idle"); }} />}
            <HelpSection onOpenAndroidGuide={() => setIsAndroidGuideOpen(true)} />
          </div>
        )}

        {view === "photos" && session && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button type="button" onClick={handleReset} disabled={zipping} className="btn-quiet">
                <BackIcon />
                Muat ulang
              </button>
              <h1 ref={galleryHeading} tabIndex={-1} className="text-2xl font-semibold tracking-tight">Foto kamu</h1>
              <button type="button" onClick={() => void handleLogout()} disabled={zipping} className="btn-quiet">Keluar</button>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-400">
              {session.identifier ? `Masuk sebagai ${session.identifier}.` : "Sesi login aktif."}
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <div className="segmented" role="group" aria-label="Sumber foto">
                <button type="button" aria-pressed={source === "cart"} disabled={phase === "parsing"} onClick={() => void loadPhotos("cart")}>Keranjang</button>
                <button type="button" aria-pressed={source === "library"} disabled={phase === "parsing"} onClick={() => void loadPhotos("library")}>Semua foto</button>
              </div>
              {source === "cart" && (
                <button type="button" onClick={() => setIsCartGuideOpen(true)} className="btn-quiet">📖 Panduan keranjang</button>
              )}
            </div>

            {phase === "parsing" && (
              <p role="status" className="text-sm text-slate-600 dark:text-slate-400">{source === "cart" ? "Memuat keranjang Fotoyu..." : "Memuat semua foto..."}</p>
            )}

            {phase === "idle" && (
              <div className="themed-tool p-6 text-center space-y-3">
                <p className="font-semibold">{source === "cart" ? "Keranjang masih kosong." : "Belum ada foto di Semua Foto."}</p>
                <p className="text-sm text-slate-600 dark:text-slate-400">{source === "cart" ? "Tambahkan foto ke keranjang di Fotoyu, lalu muat ulang." : "Foto yang kamu buat akan muncul di sini."}</p>
                <div className="flex items-center justify-center gap-2">
                  <button type="button" className="btn-primary" onClick={handleReset}>Muat ulang</button>
                  {source === "cart" && (
                    <button type="button" className="btn-secondary" onClick={() => setIsCartGuideOpen(true)}>Lihat panduan</button>
                  )}
                </div>
              </div>
            )}

            {phase === "error" && error && <ErrorBanner message={error} onRetry={handleReset} />}

            {(phase === "preview" || zipping) && photos.length > 0 && (
              <PhotoGrid
                photos={filteredPhotos}
                allPhotos={photos}
                onDownloadAll={handleDownloadAll}
                zipping={zipping}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                selectedIds={selectedIds}
                onSelectedChange={setSelectedIds}
                onAddToCart={source === "library" ? handleAddToCart : undefined}
              />
            )}
          </div>
        )}
      </section>

      {/* Footer */}
      {photos.length === 0 && <footer className="mx-auto max-w-2xl px-4 py-8 text-sm text-slate-600 dark:text-slate-400">
        <p>Tidak berafiliasi dengan Fotoyu. Unduh foto yang kamu miliki atau boleh gunakan.</p>
      </footer>}

      {/* ZIP / Batch Download Progress Overlay */}
      <ProgressOverlay
        progress={progress}
        error={phase === "zipping" ? null : error && progress ? error : null}
        onClose={() => {
          setProgress(null);
          setError(null);
        }}
        onCancel={phase === "zipping" ? handleCancelDownload : undefined}
      />

      {/* Interactive Android Step-by-Step Guide Modal */}
      <AndroidGuideModal
        isOpen={isAndroidGuideOpen}
        onClose={() => setIsAndroidGuideOpen(false)}
      />

      {/* FOTOYU cart how-to guide modal */}
      <CartGuideModal
        isOpen={isCartGuideOpen}
        onClose={() => setIsCartGuideOpen(false)}
      />

      {/* Toast Notification Container */}
      <ToastContainer toasts={toasts} onRemove={removeToast} />
    </main>
  );
}

function ErrorBanner({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 dark:border-red-900/50 dark:bg-red-950/40">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600 dark:bg-red-900 dark:text-red-400 font-bold text-xs">!</span>
        <div className="flex-1">
          <p className="text-xs sm:text-sm font-semibold text-red-800 dark:text-red-300">{message}</p>
        </div>
        <button type="button" onClick={onRetry} className="shrink-0 text-xs font-bold text-red-600 hover:text-red-800 dark:text-red-400 dark:hover:text-red-200 underline">
          Coba lagi
        </button>
      </div>
    </div>
  );
}

function GitHubIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 .5C5.7.5.5 5.7.5 12c0 5.1 3.3 9.4 7.9 10.9.6.1.8-.3.8-.6v-2c-3.2.7-3.9-1.5-3.9-1.5-.5-1.3-1.3-1.7-1.3-1.7-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.7 1.3 3.4 1 .1-.8.4-1.3.7-1.6-2.6-.3-5.3-1.3-5.3-5.7 0-1.3.5-2.3 1.2-3.1-.1-.3-.5-1.5.1-3.1 0 0 1-.3 3.3 1.2.9-.3 2-.4 3-.4s2.1.1 3 .4c2.3-1.5 3.3-1.2 3.3-1.2.6 1.6.2 2.8.1 3.1.8.8 1.2 1.9 1.2 3.1 0 4.4-2.7 5.4-5.3 5.7.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6 4.6-1.5 7.9-5.8 7.9-10.9C23.5 5.7 18.3.5 12 .5z" />
    </svg>
  );
}

function BackIcon() {
  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <line x1="19" y1="12" x2="5" y2="12" />
      <polyline points="12 19 5 12 12 5" />
    </svg>
  );
}

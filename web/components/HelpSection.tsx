"use client";

import { useState } from "react";

const LOGIN_STEPS: Array<{ title: string; body: string }> = [
  {
    title: "Login dengan akun Fotoyu",
    body:
      "Isi email/username/nomor HP dan password akun Fotoyu kamu. Password hanya dipakai sekali di server untuk menukar token, lalu tidak disimpan.",
  },
  {
    title: "Semua foto keranjang muncul",
    body:
      "Setelah login berhasil, seluruh foto di keranjang Fotoyu langsung dimuat. Pilih foto lalu unduh ke perangkat.",
  },
  {
    title: "Kunjungan berikutnya tanpa login ulang",
    body:
      "Sesi disimpan di server memakai cookie aman. Tekan 'Keluar' untuk menghapus sesi kapan saja.",
  },
];

interface HelpSectionProps {
  onOpenAndroidGuide?: () => void;
}

export default function HelpSection({ onOpenAndroidGuide }: HelpSectionProps) {
  const [open, setOpen] = useState(false);

  return (
    <section className="themed-tool w-full">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open} aria-controls="import-help"
        className="btn-secondary w-full justify-between text-left"
      >
        <span className="inline-flex items-center gap-2">
          <InfoIcon />
          Cara login ke Fotoyu
        </span>
        <svg
          className={[
            "h-4 w-4 text-slate-400 transition-transform",
            open ? "rotate-180" : "",
          ].join(" ")}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <div id="import-help" className="mt-3 space-y-3">
          <div className="space-y-5 px-4 py-3">
            {LOGIN_STEPS.map((s, i) => (
              <div key={i} className="space-y-2">
                <div className="mb-1.5 flex items-center gap-2">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-100 text-[11px] font-bold text-indigo-600 dark:bg-indigo-900/60 dark:text-indigo-400">
                    {i + 1}
                  </span>
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                    {s.title}
                  </h4>
                </div>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">{s.body}</p>
              </div>
            ))}
          </div>

          {onOpenAndroidGuide && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={onOpenAndroidGuide}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-50 border border-indigo-200 px-4 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-900/40 transition-colors"
              >
                <span>Buka Panduan Bergambar Khusus Android</span>
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function InfoIcon() {
  return (
    <svg
      className="h-4 w-4 text-indigo-500"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  );
}

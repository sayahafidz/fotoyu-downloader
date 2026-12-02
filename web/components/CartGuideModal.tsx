"use client";

import { useDialog } from "@/lib/use-dialog";

interface CartGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const STEPS: Array<{ title: string; body: string }> = [
  {
    title: "Buka aplikasi FOTOYU",
    body:
      "Install dan buka aplikasi FOTOYU di HP kamu (dari Google Play / App Store), atau buka fotoyu.com di browser.",
  },
  {
    title: "Login dengan akun yang sama",
    body:
      "Masuk pakai email / username / nomor HP dan password yang SAMA dengan yang kamu isi di halaman downloader ini.",
  },
  {
    title: "Buka foto kamu",
    body:
      "Buka tab galeri / \"Foto Saya\" di FOTOYU yang berisi foto-foto yang mau kamu unduh.",
  },
  {
    title: "Tambahkan ke keranjang",
    body:
      "Pilih satu atau beberapa foto, lalu tekan tombol keranjang (🛒) atau \"Tambah ke Keranjang\" pada foto tersebut.",
  },
  {
    title: "Cek isi keranjang",
    body:
      "Pastikan semua foto yang ingin diunduh sudah masuk ke keranjang FOTOYU. Bisa dicek lewat menu keranjang di aplikasi.",
  },
  {
    title: "Kembali ke downloader ini",
    body:
      "Balik ke halaman downloader → login dengan akun yang sama → foto di keranjang akan otomatis muncul di sini.",
  },
];

export default function CartGuideModal({ isOpen, onClose }: CartGuideModalProps) {
  const dialogRef = useDialog(isOpen, onClose);

  if (!isOpen) return null;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-guide-title"
      tabIndex={-1}
      className="dialog-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="dialog-sheet themed-tool max-w-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div>
            <h3 id="cart-guide-title" className="text-lg font-semibold text-slate-900 dark:text-white">
              Cara menampilkan foto di keranjang
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Foto di sini diambil dari keranjang (cart) akun FOTOYU kamu.
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn-quiet shrink-0" aria-label="Tutup panduan">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          <ol className="space-y-4">
            {STEPS.map((step, index) => (
              <li key={step.title} className="flex gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-100 font-bold text-indigo-600 dark:bg-indigo-900/60 dark:text-indigo-400 text-sm">
                  {index + 1}
                </span>
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">{step.title}</p>
                  <p className="mt-0.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>

          <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/50 dark:bg-amber-950/30">
            <p className="text-sm leading-relaxed text-amber-900 dark:text-amber-300">
              <strong>Penting:</strong> gunakan akun FOTOYU yang <strong>sama</strong> di aplikasi dan di halaman
              downloader ini, supaya keranjangnya terbaca. Kalau keranjang masih kosong setelah login, pastikan
              foto benar-benar sudah masuk keranjang di aplikasi FOTOYU.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

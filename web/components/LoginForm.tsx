"use client";

import { useState } from "react";

interface LoginFormProps {
  onLogin: (identifier: string, password: string) => void;
  loading: boolean;
}

export default function LoginForm({ onLogin, loading }: LoginFormProps) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    const id = identifier.trim();
    if (!id || !password) return;
    onLogin(id, password);
  };

  return (
    <form onSubmit={handleSubmit} className="import-panel space-y-4" aria-busy={loading}>
      <h2 className="text-xl font-semibold">Login ke Fotoyu</h2>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        Masuk dengan akun Fotoyu kamu. Password dikirim sekali ke server ini, tidak disimpan di browser.
      </p>

      <div className="space-y-3">
        <div>
          <label
            htmlFor="login-identifier"
            className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 mb-2"
          >
            Email / username / nomor HP
          </label>
          <input
            id="login-identifier"
            name="identifier"
            type="text"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="nama@email.com"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            disabled={loading}
            required
            className="field"
          />
        </div>

        <div>
          <label
            htmlFor="login-password"
            className="block text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 mb-2"
          >
            Password
          </label>
          <div className="relative">
            <input
              id="login-password"
              name="password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password Fotoyu"
              autoComplete="current-password"
              disabled={loading}
              required
              className="field pr-16"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 btn-quiet"
              aria-pressed={showPassword}
              aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
            >
              {showPassword ? "Sembunyikan" : "Tampilkan"}
            </button>
          </div>
        </div>
      </div>

      <button
        type="submit"
        disabled={loading || !identifier.trim() || !password}
        className="btn-primary w-full"
      >
        {loading ? "Login dan memuat keranjang..." : "Login dan ambil keranjang"}
      </button>
    </form>
  );
}

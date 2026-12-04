"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          username: form.get("username"),
          password: form.get("password"),
        }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.error ?? "로그인 요청이 차단되었거나 서버에 연결할 수 없습니다.");
      }
      router.replace("/orders/new");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "서버에 연결할 수 없습니다.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="pos-login flex min-h-screen items-center justify-center px-4 py-10">
      <section className="pos-panel w-full max-w-md overflow-hidden rounded-[2rem] border border-[var(--line)] bg-white">
        <header className="pos-login-accent flex items-center gap-4 px-7 py-7 text-white sm:px-10">
          <div aria-hidden="true" className="pos-brand-mark">P</div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Simple POS</h1>
            <p className="mt-1 text-sm text-emerald-100">매장 계정으로 로그인해 주세요.</p>
          </div>
        </header>

        <form onSubmit={submit} className="space-y-5 px-7 py-8 sm:px-10">
          <label className="block text-sm font-medium">
            아이디
            <input name="username" required autoComplete="username" className="touch-target mt-2 w-full rounded-xl border border-[var(--line)] px-4 outline-none focus:border-[var(--green)]" />
          </label>
          <label className="block text-sm font-medium">
            비밀번호
            <input name="password" type="password" required autoComplete="current-password" className="touch-target mt-2 w-full rounded-xl border border-[var(--line)] px-4 outline-none focus:border-[var(--green)]" />
          </label>
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <button disabled={loading} className="touch-target w-full rounded-xl bg-[var(--green)] px-4 font-semibold text-white hover:bg-[var(--green-dark)] disabled:opacity-60">
            {loading ? "로그인 중..." : "로그인"}
          </button>
        </form>
      </section>
    </main>
  );
}

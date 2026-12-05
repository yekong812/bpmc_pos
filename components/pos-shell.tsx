"use client";

import Link from "next/link";
import { createContext, useContext, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { AuthUser } from "@/lib/auth";

const links = [
  { href: "/orders/new", label: "주문 접수", icon: "＋" },
  { href: "/orders/current", label: "현재 주문", icon: "▣" },
  { href: "/history", label: "주문 History", icon: "◷" },
  { href: "/menus", label: "메뉴 관리", icon: "☷" },
];

const PosRoleContext = createContext<AuthUser["role"] | null>(null);

export function usePosRole() {
  return useContext(PosRoleContext);
}

const roleLabels: Record<AuthUser["role"], string> = {
  ADMIN: "관리자",
  ORDER_STAFF: "주문 담당",
  PRODUCTION_STAFF: "제조 담당",
  USER: "주문 사용자",
};

export function PosShell({
  user,
  children,
}: {
  user: AuthUser;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const orderOnly = user.role === "USER";
  const isRestricted = orderOnly && pathname !== "/orders/new";
  const visibleLinks = links.filter((link) => {
    if (orderOnly) return link.href === "/orders/new";
    if (user.role === "PRODUCTION_STAFF") return link.href === "/orders/current" || link.href === "/history";
    return true;
  });

  useEffect(() => {
    if (isRestricted) router.replace("/orders/new");
  }, [isRestricted, router]);

  async function logout() {
    const response = await fetch("/api/auth/logout", { method: "POST" });
    if (!response.ok) {
      window.alert("로그아웃하지 못했습니다. 다시 시도해 주세요.");
      return;
    }
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="pos-shell flex">
      <aside className="pos-sidebar flex min-h-screen flex-col border-r border-white/10 px-4 py-6">
        <Link href="/orders/new" className="brand-block mb-10 flex items-center gap-3 px-2">
          <span aria-hidden="true" className="pos-brand-mark" />
          <span>
            <span className="block text-base font-bold tracking-tight">BPMC POS</span>
            <span className="text-xs text-emerald-100/70">READY PLACE</span>
          </span>
        </Link>
        <nav className="flex flex-1 flex-col gap-1" aria-label="주 메뉴">
          {visibleLinks.map((link) => {
            const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className="pos-nav-link touch-target flex items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors"
              >
                <span className="w-5 text-center text-lg" aria-hidden="true">{link.icon}</span>
                <span>{link.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="user-block rounded-2xl border border-white/15 bg-white/5 p-3">
          <div className="truncate px-2 text-sm font-semibold">{user.displayName}</div>
          <div className="mb-3 px-2 pt-1 text-xs text-emerald-100/70">
            {roleLabels[user.role]}
          </div>
          <button onClick={logout} className="touch-target w-full rounded-lg px-2 text-left text-sm text-emerald-100/80">
            로그아웃
          </button>
        </div>
      </aside>
      <main className="pos-content pos-main min-h-screen p-4 sm:p-6 lg:p-9">
        <div className="mx-auto w-full max-w-[1440px]">
          <div className="pos-mobile-bar pos-panel mb-4 items-center justify-between gap-2 rounded-2xl border border-[var(--line)] bg-white px-3 py-1.5">
            <div className="flex min-w-0 items-center gap-2">
              <span aria-hidden="true" className="pos-brand-mark" />
              <span className="truncate text-sm font-semibold">BPMC POS · {user.displayName}</span>
            </div>
            <button onClick={logout} className="touch-target px-3 text-sm text-slate-600">로그아웃</button>
          </div>
          <PosRoleContext.Provider value={user.role}>
            {!isRestricted && children}
          </PosRoleContext.Provider>
        </div>
      </main>
    </div>
  );
}

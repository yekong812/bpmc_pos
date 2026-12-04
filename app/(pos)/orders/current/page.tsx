"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";

type Order = {
  id: string;
  orderNo: string;
  customerName: string;
  pagerNumber: string | null;
  note: string | null;
  totalAmount: number;
  status: "QUEUED" | "PREPARING";
  paymentStatus: "MANUALLY_CONFIRMED" | "FREE";
  version: number;
  createdAt: string;
  items: { menuNameSnapshot: string; unitPrice: number; quantity: number; subtotal: number }[];
};

const won = new Intl.NumberFormat("ko-KR");
const dateTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export default function CurrentOrdersPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [role, setRole] = useState("");
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [cancelOrder, setCancelOrder] = useState<Order | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    try {
      const [ordersResponse, userResponse] = await Promise.all([
        fetch("/api/orders?status=CURRENT", { cache: "no-store" }),
        role ? Promise.resolve(null) : fetch("/api/auth/me", { cache: "no-store" }),
      ]);
      if (!ordersResponse.ok) throw new Error("현재 주문을 갱신하지 못했습니다.");
      const result = await ordersResponse.json();
      setOrders(result.orders);
      if (userResponse) {
        if (!userResponse.ok) throw new Error("사용자 권한을 확인하지 못했습니다.");
        const userResult = await userResponse.json();
        setRole(userResult.user.role);
      }
      setError("");
      setLastUpdated(new Date());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "서버 연결을 확인해 주세요.");
    }
  }, [role]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => { void load(); }, 3000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function changeStatus(order: Order, action: "start" | "complete") {
    setBusyId(order.id);
    setError("");
    try {
      const response = await fetch(`/api/orders/${order.id}/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ version: order.version }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "주문 상태를 변경하지 못했습니다.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "주문 상태를 변경하지 못했습니다.");
    } finally {
      setBusyId("");
    }
  }

  async function cancel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!cancelOrder || busyId) return;
    setBusyId(cancelOrder.id);
    setError("");
    try {
      const response = await fetch(`/api/orders/${cancelOrder.id}/cancel`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ version: cancelOrder.version, reason }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "주문을 취소하지 못했습니다.");
      setCancelOrder(null);
      setReason("");
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "주문을 취소하지 못했습니다.");
    } finally {
      setBusyId("");
    }
  }

  const queued = orders.filter((order) => order.status === "QUEUED");
  const preparing = orders.filter((order) => order.status === "PREPARING");

  return (
    <section>
      <header className="pos-page-header mb-7">
        <div>

          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">현재 주문</h1>
          <p className="mt-2 text-sm text-[var(--muted)]">결제 확인이 완료된 주문만 제조 목록에 표시됩니다.</p>
        </div>
        <p className="text-xs text-[var(--muted)]">
          {lastUpdated ? `마지막 갱신 ${dateTime.format(lastUpdated)}` : "연결 중"}
        </p>
      </header>
      {error && <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-red-50 p-4 text-sm text-red-700"><span>{error}</span><button onClick={() => void load()} className="touch-target rounded-lg border border-red-200 px-3 font-medium">다시 시도</button></div>}

      <div className="grid gap-5 lg:grid-cols-2">
        <OrderColumn
          title="제조 대기"
          count={queued.length}
          tone="green"
          orders={queued}
          role={role}
          busyId={busyId}
          onStart={(order) => void changeStatus(order, "start")}
          onComplete={(order) => void changeStatus(order, "complete")}
          onCancel={(order) => { setCancelOrder(order); setReason(""); }}
        />
        <OrderColumn
          title="제조 중"
          count={preparing.length}
          tone="amber"
          orders={preparing}
          role={role}
          busyId={busyId}
          onStart={(order) => void changeStatus(order, "start")}
          onComplete={(order) => void changeStatus(order, "complete")}
          onCancel={(order) => { setCancelOrder(order); setReason(""); }}
        />
      </div>

      {cancelOrder && (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-[#102a24]/55 backdrop-blur-[2px] p-0 sm:items-center sm:p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="cancel-title" className="w-full max-w-md rounded-t-3xl bg-white p-6 sm:rounded-3xl">
            <h2 id="cancel-title" className="text-xl font-bold">결제 확인 주문 취소</h2>
            <p className="mt-2 text-sm text-[var(--muted)]"><strong className="text-base text-[var(--ink)]">{cancelOrder.customerName}</strong> ({cancelOrder.orderNo}) · {won.format(cancelOrder.totalAmount)}원</p>
            <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">취소는 환불을 의미하지 않습니다. 외부 환불 여부와 결과를 사유에 기록해 주세요.</p>
            <form onSubmit={cancel} className="mt-4 space-y-4">
              <label className="block text-sm font-medium">취소 사유 *
                <textarea required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} rows={3} className="mt-2 w-full rounded-xl border border-[var(--line)] p-3" />
              </label>
              <div className="flex gap-3">
                <button type="button" onClick={() => setCancelOrder(null)} className="touch-target flex-1 rounded-xl border border-[var(--line)]">돌아가기</button>
                <button disabled={Boolean(busyId)} className="touch-target flex-1 rounded-xl bg-red-600 font-semibold text-white disabled:opacity-60">{busyId ? "처리 중..." : "취소 확정"}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}

function OrderColumn({
  title,
  count,
  tone,
  orders,
  role,
  busyId,
  onStart,
  onComplete,
  onCancel,
}: {
  title: string;
  count: number;
  tone: "green" | "amber";
  orders: Order[];
  role: string;
  busyId: string;
  onStart: (order: Order) => void;
  onComplete: (order: Order) => void;
  onCancel: (order: Order) => void;
}) {
  const preparing = tone === "amber";
  return (
    <section className="min-w-0 rounded-3xl border border-[var(--line)] bg-[#edf1e9] p-3 sm:p-4">
      <div className={`mb-4 flex items-center justify-between rounded-xl border px-4 py-3 ${preparing ? "border-amber-200 bg-amber-50 text-amber-900" : "border-emerald-200 bg-[var(--green-soft)] text-[var(--green-dark)]"}`}>
        <h2 className="font-bold">{title}</h2>
        <span className="rounded-full bg-white/80 px-2.5 py-1 text-sm font-bold">{count}</span>
      </div>
      {orders.length === 0 ? <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-[var(--muted)]">주문이 없습니다.</div> : (
        <div className="space-y-3">
          {orders.map((order) => (
            <article key={order.id} className="pos-panel rounded-2xl border border-[var(--line)] bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="min-w-0 break-words text-base font-bold">{order.customerName}</h3>
                    {order.pagerNumber && <span className="rounded-full bg-[var(--green-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--green-dark)]">진동벨 {order.pagerNumber}</span>}
                  </div>
                  <p className="mt-1 text-xs text-[var(--muted)]">({order.orderNo}) · {dateTime.format(new Date(order.createdAt))}</p>
                </div>
                <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${order.paymentStatus === "FREE" ? "bg-slate-100 text-slate-600" : "bg-[var(--green-soft)] text-[var(--green-dark)]"}`}>
                  {order.paymentStatus === "FREE" ? "무료" : "수동 확인"}
                </span>
              </div>
              <ul className="my-4 space-y-1 rounded-xl bg-slate-50 p-3 text-sm">
                {order.items.map((item, index) => <li key={`${item.menuNameSnapshot}-${index}`} className="flex justify-between gap-3"><span className="min-w-0 break-words">{item.menuNameSnapshot}</span><strong className="shrink-0">× {item.quantity}</strong></li>)}
              </ul>
              {order.note && <p className="mb-3 break-words rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">요청: {order.note}</p>}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-3">
                <strong>{won.format(order.totalAmount)}원</strong>
                {(role === "ADMIN" || role === "PRODUCTION_STAFF") && (
                  <div className="flex flex-wrap gap-2">
                    {role === "ADMIN" && <button onClick={() => onCancel(order)} className="touch-target rounded-lg border border-red-200 px-3 text-sm text-red-700">취소</button>}
                    {preparing
                      ? <button disabled={busyId === order.id} onClick={() => onComplete(order)} className="touch-target rounded-lg bg-[var(--green)] px-4 text-sm font-semibold text-white disabled:opacity-60">{busyId === order.id ? "처리 중..." : "제조 완료"}</button>
                      : <button disabled={busyId === order.id} onClick={() => onStart(order)} className="touch-target rounded-lg bg-[var(--green)] px-4 text-sm font-semibold text-white disabled:opacity-60">{busyId === order.id ? "처리 중..." : "제조 시작"}</button>}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

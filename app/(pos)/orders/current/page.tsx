"use client";

import type { MenuTemperature } from "@prisma/client";
import { menuNameWithTemperature } from "@/lib/menu-temperature";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

type Order = {
  id: string;
  orderNo: string;
  customerName: string;
  pagerNumber: string | null;
  note: string | null;
  totalAmount: number;
  paymentStatus: "MANUALLY_CONFIRMED" | "FREE";
  version: number;
  createdAt: string;
  items: { temperature: MenuTemperature | null; menuNameSnapshot: string; unitPrice: number; quantity: number; subtotal: number }[];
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
  const [editOrder, setEditOrder] = useState<Order | null>(null);
  const [note, setNote] = useState("");
  const [pagerNumber, setPagerNumber] = useState("");
  const [editError, setEditError] = useState("");
  const [completeOrder, setCompleteOrder] = useState<Order | null>(null);
  const [completeError, setCompleteError] = useState("");
  const completeDialog = useRef<HTMLDialogElement>(null);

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

  async function complete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const order = completeOrder;
    if (!order || busyId) return;
    setBusyId(order.id);
    setCompleteError("");
    try {
      const response = await fetch(`/api/orders/${order.id}/complete`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ version: order.version }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "주문 상태를 변경하지 못했습니다.");
      completeDialog.current?.close();
      await load();
    } catch (reason) {
      setCompleteError(reason instanceof Error ? reason.message : "주문 상태를 변경하지 못했습니다.");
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

  async function saveOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editOrder || busyId) return;
    setBusyId(editOrder.id);
    setEditError("");
    try {
      const response = await fetch(`/api/orders/${editOrder.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          version: editOrder.version,
          note,
          pagerNumber: pagerNumber.trim() || undefined,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "주문 변경 사항을 저장하지 못했습니다.");
      setOrders((current) => current.map((order) => order.id === result.order.id && order.version < result.order.version
        ? { ...order, note: result.order.note, pagerNumber: result.order.pagerNumber, version: result.order.version }
        : order));
      setEditOrder(null);
      await load();
    } catch (failure) {
      setEditError(failure instanceof Error ? failure.message : "주문 변경 사항을 저장하지 못했습니다.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <section>
      <header className="pos-page-header">
        <h1 className="text-xl font-bold tracking-tight">현재 주문</h1>
        <p className="text-xs text-[var(--muted)]">
          {lastUpdated ? `마지막 갱신 ${dateTime.format(lastUpdated)}` : "연결 중"}
        </p>
      </header>
      {error && <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-red-50 p-4 text-sm text-red-700"><span>{error}</span><button onClick={() => void load()} className="touch-target rounded-lg border border-red-200 px-3 font-medium">다시 시도</button></div>}

      <ActiveOrders
        orders={orders}
        role={role}
        busyId={busyId}
        onComplete={(order) => {
          setCompleteOrder(order);
          setCompleteError("");
          completeDialog.current?.showModal();
        }}
        onCancel={(order) => { setCancelOrder(order); setReason(""); }}
        onEdit={(order) => {
          setEditOrder(order);
          setNote(order.note ?? "");
          setPagerNumber(order.pagerNumber ?? "");
          setEditError("");
        }}
      />

      <dialog
        ref={completeDialog}
        aria-labelledby="complete-title"
        aria-describedby="complete-description"
        onClose={() => setCompleteOrder(null)}
        onCancel={(event) => { if (busyId) event.preventDefault(); }}
        className="pos-panel fixed inset-0 m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-sm overflow-y-auto rounded-3xl border border-[var(--line)] bg-white p-6 text-[var(--ink)] backdrop:bg-[#102a24]/55 backdrop:backdrop-blur-[2px]"
      >
        <span aria-hidden="true" className="mb-4 grid size-11 place-items-center rounded-full bg-[var(--green-soft)] text-2xl font-bold text-[var(--green-dark)]">✓</span>
        <h2 id="complete-title" className="text-xl font-bold tracking-tight">제조를 완료할까요?</h2>
        <p id="complete-description" className="mt-2 text-sm text-[var(--muted)]">완료한 주문은 주문 History로 이동합니다.</p>
        {completeOrder && (
          <div className="my-5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-4 py-3">
            <strong className="min-w-0 break-words">{completeOrder.customerName}</strong>
            {completeOrder.pagerNumber && <span className="rounded-full bg-[var(--green-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--green-dark)]">진동벨 {completeOrder.pagerNumber}</span>}
          </div>
        )}
        {completeError && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{completeError}</p>}
        <form onSubmit={complete} className="flex gap-3">
          <button type="button" disabled={Boolean(busyId)} onClick={() => completeDialog.current?.close()} className="touch-target flex-1 rounded-xl border border-[var(--line)] font-medium hover:bg-slate-50">돌아가기</button>
          <button type="submit" disabled={Boolean(busyId)} className="touch-target flex-1 rounded-xl bg-[var(--green)] font-semibold text-white hover:bg-[var(--green-dark)] disabled:opacity-60">{busyId ? "처리 중..." : "제조 완료"}</button>
        </form>
      </dialog>

      {editOrder && (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-[#102a24]/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="order-edit-title" className="w-full max-w-md rounded-t-3xl bg-white p-6 sm:rounded-3xl">
            <h2 id="order-edit-title" className="text-xl font-bold">주문 수정</h2>
            <p className="mt-2 break-words text-sm text-[var(--muted)]">{editOrder.customerName} ({editOrder.orderNo})</p>
            <form onSubmit={saveOrder} className="mt-4 space-y-4">
              <label className="block text-sm font-medium">진동벨 번호
                <input type="text" required={editOrder.pagerNumber !== null} maxLength={20} value={pagerNumber} onChange={(event) => setPagerNumber(event.target.value)} disabled={Boolean(busyId)} className="touch-target mt-2 w-full rounded-xl border border-[var(--line)] px-3" />
              </label>
              <label className="block text-sm font-medium">요청사항
                <textarea maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} rows={4} disabled={Boolean(busyId)} className="mt-2 w-full rounded-xl border border-[var(--line)] p-3" />
              </label>
              {editError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{editError}</p>}
              <div className="flex gap-3">
                <button type="button" disabled={Boolean(busyId)} onClick={() => setEditOrder(null)} className="touch-target flex-1 rounded-xl border border-[var(--line)]">닫기</button>
                <button disabled={Boolean(busyId) || (editOrder.pagerNumber !== null && !pagerNumber.trim())} className="touch-target flex-1 rounded-xl bg-[var(--green)] font-semibold text-white disabled:opacity-60">{busyId ? "저장 중..." : "저장"}</button>
              </div>
            </form>
          </section>
        </div>
      )}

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

function ActiveOrders({ orders, role, busyId, onComplete, onCancel, onEdit }: {
  orders: Order[];
  role: string;
  busyId: string;
  onComplete: (order: Order) => void;
  onCancel: (order: Order) => void;
  onEdit: (order: Order) => void;
}) {
  const canEdit = role === "ADMIN" || role === "ORDER_STAFF";
  const canComplete = role === "ADMIN" || role === "PRODUCTION_STAFF";
  return (
    <section className="min-w-0 rounded-3xl border border-[var(--line)] bg-[#edf1e9] p-3 sm:p-4">
      <div className="mb-4 flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900">
        <h2 className="font-bold">제조 중</h2>
        <span className="rounded-full bg-white/80 px-2.5 py-1 text-sm font-bold">{orders.length}</span>
      </div>
      {orders.length === 0 ? <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-[var(--muted)]">주문이 없습니다.</div> : (
        <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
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
                {order.items.map((item, index) => <li key={`${item.menuNameSnapshot}-${index}`} className="flex justify-between gap-3"><span className="min-w-0 break-words">{menuNameWithTemperature(item.menuNameSnapshot, item.temperature)}</span><strong className="shrink-0">× {item.quantity}</strong></li>)}
              </ul>
              {order.note && <p className="mb-3 break-words rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">요청: {order.note}</p>}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-3">
                <strong>{won.format(order.totalAmount)}원</strong>
                <div className="flex flex-wrap gap-2">
                  {canEdit && <button disabled={Boolean(busyId)} onClick={() => onEdit(order)} className="touch-target rounded-lg border border-[var(--line)] px-3 text-sm font-medium">수정</button>}
                  {role === "ADMIN" && <button disabled={Boolean(busyId)} onClick={() => onCancel(order)} className="touch-target rounded-lg border border-red-200 px-3 text-sm text-red-700">취소</button>}
                  {canComplete && <button disabled={Boolean(busyId)} onClick={() => onComplete(order)} className="touch-target rounded-lg bg-[var(--green)] px-4 text-sm font-semibold text-white disabled:opacity-60">{busyId === order.id ? "처리 중..." : "제조 완료"}</button>}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

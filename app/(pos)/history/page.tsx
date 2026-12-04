"use client";

import type { MenuTemperature } from "@prisma/client";
import { menuNameWithTemperature } from "@/lib/menu-temperature";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

type HistoryOrder = {
  id: string;
  orderNo: string;
  customerName: string;
  pagerNumber: string | null;
  note: string | null;
  totalAmount: number;
  status: string;
  paymentStatus: string;
  createdAt: string;
  completedAt: string | null;
  cancelledAt: string | null;
  closedAt: string | null;
  items: { temperature: MenuTemperature | null; menuNameSnapshot: string; unitPrice: number; quantity: number; subtotal: number }[];
  paymentConfirmation: {
    confirmedAmount: number;
    confirmedAt: string;
    payerName: string | null;
    note: string | null;
    confirmedBy: { displayName: string };
  } | null;
  auditLogs: { reason: string | null }[];
};
type Totals = { completedOrders: number; soldQuantity: number; confirmedAmount: number; basis: string };

const won = new Intl.NumberFormat("ko-KR");
const dateTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const kstToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());

export default function HistoryPage() {
  const [from, setFrom] = useState(kstToday);
  const [to, setTo] = useState(kstToday);
  const [search, setSearch] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("ALL");
  const [applied, setApplied] = useState({ from: kstToday(), to: kstToday(), q: "", paymentStatus: "ALL" });
  const [page, setPage] = useState(0);
  const [orders, setOrders] = useState<HistoryOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [selected, setSelected] = useState<HistoryOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [canDelete, setCanDelete] = useState(false);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [reloadKey, setReloadKey] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleteMessage, setDeleteMessage] = useState("");
  const selectAll = useRef<HTMLInputElement>(null);
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const allChecked = orders.length > 0 && orders.every((order) => checkedIds.has(order.id));

  useEffect(() => {
    if (selectAll.current) selectAll.current.indeterminate = checkedIds.size > 0 && !allChecked;
  }, [checkedIds, allChecked, loading]);

  const load = useCallback(async (signal: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        from: applied.from,
        to: applied.to,
        page: String(page),
        paymentStatus: applied.paymentStatus,
      });
      if (applied.q) params.set("q", applied.q);
      const response = await fetch(`/api/history?${params}`, { cache: "no-store", signal });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "주문 이력을 불러오지 못했습니다.");
      if (signal.aborted) return;
      setOrders(result.orders);
      setTotal(result.total);
      setTotals(result.totals);
      setCanDelete(result.canDelete);
      const lastPage = Math.max(0, Math.ceil(result.total / result.pageSize) - 1);
      if (page > lastPage) setPage(lastPage);
    } catch (reason) {
      if (!signal.aborted) {
        setOrders([]);
        setError(reason instanceof Error ? reason.message : "서버 연결을 확인해 주세요.");
      }
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [applied, page]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => { void load(controller.signal); }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [load, reloadKey]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCheckedIds(new Set());
    setDeleteMessage("");
    setLoading(true);
    setPage(0);
    setApplied({ from, to, q: search.trim(), paymentStatus });
  }

  async function exportExcel() {
    setExporting(true);
    setError("");
    try {
      const params = new URLSearchParams({
        from: applied.from,
        to: applied.to,
        paymentStatus: applied.paymentStatus,
        format: "xlsx",
      });
      if (applied.q) params.set("q", applied.q);
      const response = await fetch(`/api/history?${params}`, { cache: "no-store" });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error ?? "Excel 파일을 다운로드하지 못했습니다.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `bpmc-pos-history-${applied.from || "start"}-${applied.to || "end"}.xlsx`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Excel 파일을 다운로드하지 못했습니다.");
    } finally {
      setExporting(false);
    }
  }

  function goToPage(next: number) {
    setCheckedIds(new Set());
    setDeleteMessage("");
    setLoading(true);
    setPage(next);
  }

  function toggleOrder(id: string) {
    setCheckedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function deleteSelected(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canDelete || !checkedIds.size || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      const response = await fetch("/api/history", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ orderIds: [...checkedIds] }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "주문 이력을 삭제하지 못했습니다.");
      setCheckedIds(new Set());
      setDeleteMessage(`${result.deleted}건을 History에서 삭제했습니다.`);
      setLoading(true);
      setReloadKey((value) => value + 1);
      deleteDialog.current?.close();
    } catch (reason) {
      setDeleteError(reason instanceof Error ? reason.message : "주문 이력을 삭제하지 못했습니다.");
    } finally {
      setDeleting(false);
    }
  }

  const pages = Math.max(1, Math.ceil(total / 100));

  return (
    <section>
      <header className="pos-page-header">
        <h1 className="text-xl font-bold tracking-tight">주문 History</h1>
        <button disabled={exporting} onClick={() => void exportExcel()} className="touch-target rounded-xl border border-[var(--line)] bg-white px-4 text-sm font-semibold text-slate-700 disabled:opacity-60">{exporting ? "내보내는 중..." : "↓ 엑셀 다운로드"}</button>
      </header>

      <form onSubmit={applyFilters} className="mb-5 grid gap-3 pos-panel rounded-2xl border border-[var(--line)] bg-white p-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)_auto] xl:items-end">
        <label className="block min-w-0 text-sm font-medium">접수 시작일
          <input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} className="touch-target mt-2 w-full rounded-xl border border-[var(--line)] px-3" />
        </label>
        <label className="block min-w-0 text-sm font-medium">접수 종료일
          <input type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} className="touch-target mt-2 w-full rounded-xl border border-[var(--line)] px-3" />
        </label>
        <label className="block min-w-0 text-sm font-medium">주문자명 / 주문번호
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="검색어" className="touch-target mt-2 w-full rounded-xl border border-[var(--line)] px-3" />
        </label>
        <label className="block min-w-0 text-sm font-medium">결제 상태
          <select value={paymentStatus} onChange={(event) => setPaymentStatus(event.target.value)} className="touch-target mt-2 w-full rounded-xl border border-[var(--line)] bg-white px-3">
            <option value="ALL">전체</option>
            <option value="MANUALLY_CONFIRMED">수동 확인</option>
            <option value="FREE">무료</option>
            <option value="PENDING">입금 대기</option>
          </select>
        </label>
        <button className="touch-target rounded-xl bg-[var(--green)] px-5 font-semibold text-white">조회</button>
      </form>

      {deleteMessage && <p role="status" className="mb-4 rounded-xl bg-[var(--green-soft)] p-3 text-sm text-[var(--green-dark)]">{deleteMessage}</p>}
      {error && <p role="alert" className="mb-5 rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p>}

      {totals && (
        <section aria-label="완료 주문 집계" className="mb-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="완료 주문수" value={`${won.format(totals.completedOrders)}건`} />
            <Stat label="판매 수량" value={`${won.format(totals.soldQuantity)}개`} />
            <Stat label="결제 확인 금액" value={`${won.format(totals.confirmedAmount)}원`} />
          </div>
          <p className="mt-2 text-xs text-[var(--muted)]">집계 기준: {totals.basis}</p>
        </section>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-[var(--muted)]">
        {canDelete && !loading && orders.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <label className="touch-target flex items-center gap-2 px-2">
              <input ref={selectAll} type="checkbox" checked={allChecked} onChange={() => setCheckedIds(new Set(allChecked ? [] : orders.map((order) => order.id)))} className="size-5 accent-[var(--green)]" />
              이 페이지 전체 선택
            </label>
            <button type="button" disabled={!checkedIds.size || deleting} onClick={() => {
              setDeleteError("");
              deleteDialog.current?.showModal();
            }} className="touch-target rounded-xl border border-red-200 bg-white px-4 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">
              선택 삭제{checkedIds.size > 0 && ` (${checkedIds.size}건)`}
            </button>
          </div>
        )}
        <span className="ms-auto">검색 결과 {won.format(total)}건{total > 0 && ` · ${page + 1}/${pages} 페이지`}</span>
      </div>

      {loading ? <div className="pos-panel rounded-2xl border border-[var(--line)] bg-white p-10 text-center text-sm text-[var(--muted)]">이력을 불러오는 중입니다...</div> : orders.length === 0 ? (
        <div className="pos-panel rounded-2xl border border-[var(--line)] bg-white p-10 text-center text-sm text-[var(--muted)]">조건에 맞는 주문이 없습니다.</div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <article key={order.id} className="pos-panel flex items-stretch rounded-2xl border border-[var(--line)] bg-white transition hover:border-slate-300">
              {canDelete && (
                <label className="flex min-w-11 shrink-0 items-center justify-center ps-2">
                  <input type="checkbox" aria-label={`${order.customerName} (${order.orderNo}) 선택`} checked={checkedIds.has(order.id)} onChange={() => toggleOrder(order.id)} className="size-5 accent-[var(--green)]" />
                </label>
              )}
              <button onClick={() => setSelected(order)} className="block min-w-0 flex-1 rounded-2xl p-4 text-left">
                <span className="flex flex-wrap items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <strong className="min-w-0 break-words text-base">{order.customerName}</strong>
                      <StatusBadge status={order.status} />
                      <PaymentBadge status={order.paymentStatus} />
                      {order.pagerNumber && <span className="rounded-full bg-[var(--green-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--green-dark)]">진동벨 {order.pagerNumber}</span>}
                    </span>
                    <span className="mt-2 block text-xs text-[var(--muted)]">({order.orderNo}){order.closedAt && ` · ${order.status === "CANCELLED" ? "취소" : "완료"} ${dateTime.format(new Date(order.closedAt))}`}</span>
                    <span className="mt-1 block break-words text-sm text-[var(--muted)]">{order.items.map((item) => `${menuNameWithTemperature(item.menuNameSnapshot, item.temperature)} x ${item.quantity}`).join(", ")}</span>
                  </span>
                  <span className="whitespace-nowrap text-right">
                    <strong className="block">{won.format(order.totalAmount)}원</strong>
                    <span className="mt-2 block text-xs text-[var(--muted)]">상세 보기 ›</span>
                  </span>
                </span>
              </button>
            </article>
          ))}
        </div>
      )}

      <div className="mt-5 flex justify-center gap-3">
        <button disabled={page === 0 || loading} onClick={() => goToPage(page - 1)} className="touch-target rounded-xl border border-[var(--line)] bg-white px-4 text-sm disabled:opacity-50">이전</button>
        <button disabled={page + 1 >= pages || loading} onClick={() => goToPage(page + 1)} className="touch-target rounded-xl border border-[var(--line)] bg-white px-4 text-sm disabled:opacity-50">다음</button>
      </div>

      <dialog
        ref={deleteDialog}
        aria-labelledby="history-delete-title"
        aria-describedby="history-delete-description"
        onCancel={(event) => { if (deleting) event.preventDefault(); }}
        className="pos-panel fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-sm rounded-3xl border border-[var(--line)] bg-white p-6 text-[var(--ink)] backdrop:bg-[#102a24]/55 backdrop:backdrop-blur-[2px]"
      >
        <h2 id="history-delete-title" className="text-xl font-bold">선택한 주문 이력을 삭제할까요?</h2>
        <p id="history-delete-description" className="mt-3 text-sm text-[var(--muted)]">선택한 {checkedIds.size}건은 History 목록, 집계, 엑셀에서 제외됩니다. 원본 주문과 결제 기록은 보존됩니다.</p>
        {deleteError && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{deleteError}</p>}
        <form onSubmit={deleteSelected} className="mt-5 flex gap-3">
          <button type="button" disabled={deleting} onClick={() => deleteDialog.current?.close()} className="touch-target flex-1 rounded-xl border border-[var(--line)] font-medium">돌아가기</button>
          <button type="submit" disabled={deleting} className="touch-target flex-1 rounded-xl bg-red-700 font-semibold text-white hover:bg-red-800 disabled:opacity-60">{deleting ? "삭제 중..." : "이력 삭제"}</button>
        </form>
      </dialog>

      {selected && (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-[#102a24]/55 backdrop-blur-[2px] p-0 sm:items-center sm:p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="history-detail-title" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-6 sm:rounded-3xl">
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[var(--green)]">ORDER DETAIL</p>
                <h2 id="history-detail-title" className="mt-1 break-words text-xl font-bold">{selected.customerName}</h2>
                <p className="mt-1 text-xs text-[var(--muted)]">({selected.orderNo})</p>
              </div>
              <button onClick={() => setSelected(null)} aria-label="닫기" className="touch-target w-11 rounded-xl text-xl text-slate-500 hover:bg-slate-100">×</button>
            </div>
            <div className="mb-4 flex flex-wrap gap-2"><StatusBadge status={selected.status} /><PaymentBadge status={selected.paymentStatus} /></div>
            <dl className="space-y-3 rounded-xl bg-slate-50 p-4 text-sm">
              {selected.pagerNumber && <Detail label="진동벨 번호" value={selected.pagerNumber} />}
              <Detail label="접수 시각" value={dateTime.format(new Date(selected.createdAt))} />
              {selected.completedAt && <Detail label="제조 완료" value={dateTime.format(new Date(selected.completedAt))} />}
              {selected.cancelledAt && <Detail label="취소 시각" value={dateTime.format(new Date(selected.cancelledAt))} />}
            </dl>
            <h3 className="mb-2 mt-5 font-semibold">주문 품목</h3>
            <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] px-4">
              {selected.items.map((item, index) => <li key={`${item.menuNameSnapshot}-${index}`} className="flex justify-between gap-3 py-3 text-sm"><span>{menuNameWithTemperature(item.menuNameSnapshot, item.temperature)} × {item.quantity}</span><strong>{won.format(item.subtotal)}원</strong></li>)}
              <li className="flex justify-between gap-3 py-3 font-bold"><span>합계</span><span>{won.format(selected.totalAmount)}원</span></li>
            </ul>
            {selected.note && <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm">요청사항: {selected.note}</p>}
            {selected.paymentConfirmation && (
              <div className="mt-4 rounded-xl bg-[var(--green-soft)] p-4 text-sm">
                <h3 className="font-semibold text-[var(--green-dark)]">수동 결제 확인</h3>
                <p className="mt-2">확인자: {selected.paymentConfirmation.confirmedBy.displayName}</p>
                <p className="mt-1">확인 시각: {dateTime.format(new Date(selected.paymentConfirmation.confirmedAt))}</p>
                {selected.paymentConfirmation.payerName && <p className="mt-1">입금자명: {selected.paymentConfirmation.payerName}</p>}
                {selected.paymentConfirmation.note && <p className="mt-1">확인 메모: {selected.paymentConfirmation.note}</p>}
              </div>
            )}
            {selected.auditLogs[0]?.reason && <p className="mt-4 rounded-xl bg-slate-100 p-3 text-sm">취소 사유 / 환불 메모: {selected.auditLogs[0].reason}</p>}
            <button onClick={() => setSelected(null)} className="touch-target mt-5 w-full rounded-xl border border-[var(--line)] font-medium">닫기</button>
          </section>
        </div>
      )}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div className="pos-panel rounded-2xl border border-[var(--line)] bg-white p-4"><p className="text-sm text-[var(--muted)]">{label}</p><p className="pos-price mt-2 break-words text-2xl font-bold tracking-tight">{value}</p></div>;
}

function StatusBadge({ status }: { status: string }) {
  const label = status === "COMPLETED" ? "완료" : status === "CANCELLED" ? "취소" : status === "PREPARING" ? "제조 중" : "제조 대기";
  const styles = status === "COMPLETED" ? "bg-[var(--green-soft)] text-[var(--green-dark)]" : status === "CANCELLED" ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-600";
  return <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${styles}`}>{label}</span>;
}

function PaymentBadge({ status }: { status: string }) {
  const label = status === "MANUALLY_CONFIRMED" ? "수동 확인" : status === "FREE" ? "무료" : "입금 대기";
  const styles = status === "MANUALLY_CONFIRMED" ? "bg-blue-50 text-blue-700" : status === "FREE" ? "bg-slate-100 text-slate-600" : "bg-amber-50 text-amber-800";
  return <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${styles}`}>{label}</span>;
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between gap-3"><dt className="text-[var(--muted)]">{label}</dt><dd className="text-right font-medium">{value}</dd></div>;
}

"use client";

import type { MenuTemperature } from "@prisma/client";
import { menuNameWithTemperature, temperatureLabels } from "@/lib/menu-temperature";
import { usePosRole } from "@/components/pos-shell";
import { MenuImage } from "@/components/menu-image";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

type Menu = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  imagePath: string | null;
  active: boolean;
  temperatureEnabled: boolean;
  sortOrder: number;
};
type CartItem = { menu: Menu; quantity: number; temperature?: MenuTemperature };
type Order = {
  id: string;
  orderNo: string;
  customerName: string;
  pagerNumber: string | null;
  note: string | null;
  totalAmount: number;
  status: string;
  paymentStatus: string;
  version: number;
  createdAt: string;
  items: { menuNameSnapshot: string; quantity: number; temperature: MenuTemperature | null }[];
};

const won = new Intl.NumberFormat("ko-KR");
const time = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  hour: "2-digit",
  minute: "2-digit",
});
const freshKey = () => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),
  (byte) => byte.toString(16).padStart(2, "0")).join("");

export default function NewOrderPage() {
  const role = usePosRole();
  const canManagePayments = role === "ADMIN" || role === "ORDER_STAFF";
  const [menus, setMenus] = useState<Menu[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [temperatureMenu, setTemperatureMenu] = useState<Menu | null>(null);
  const temperatureDialog = useRef<HTMLDialogElement>(null);
  const orderConfirmDialog = useRef<HTMLDialogElement>(null);
  const receiptDialog = useRef<HTMLDialogElement>(null);
  const [customerName, setCustomerName] = useState("");
  const [pagerNumber, setPagerNumber] = useState("");
  const [note, setNote] = useState("");
  const [search, setSearch] = useState("");
  const [pendingQuery, setPendingQuery] = useState("");
  const [pending, setPending] = useState<Order[]>([]);
  const [selected, setSelected] = useState<Order | null>(null);
  const [payerName, setPayerName] = useState("");
  const [paymentNote, setPaymentNote] = useState("");
  const [loadingMenus, setLoadingMenus] = useState(true);
  const [placing, setPlacing] = useState(false);
  const placingRef = useRef(false);
  const [receipt, setReceipt] = useState<Order | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [menuError, setMenuError] = useState("");
  const [pendingError, setPendingError] = useState("");
  const [actionError, setActionError] = useState("");
  const [message, setMessage] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const requestKey = useRef<string | null>(null);

  useEffect(() => {
    const dialog = receiptDialog.current;
    if (role !== "USER" || !receipt || !dialog) return;
    if (!dialog.open) dialog.showModal();
    const timeout = window.setTimeout(() => dialog.close(), 10_000);
    return () => window.clearTimeout(timeout);
  }, [receipt, role]);

  const loadMenus = useCallback(async () => {
    try {
      const response = await fetch("/api/menus", { cache: "no-store" });
      if (!response.ok) throw new Error("메뉴를 불러오지 못했습니다.");
      const result = await response.json();
      setMenus(result.menus);
      setMenuError("");
    } catch (error) {
      setMenuError(error instanceof Error ? error.message : "메뉴를 불러오지 못했습니다.");
    } finally {
      setLoadingMenus(false);
    }
  }, []);

  const loadPending = useCallback(async () => {
    if (!canManagePayments) return;
    try {
      const params = new URLSearchParams({ status: "WAITING_PAYMENT" });
      if (pendingQuery.trim()) params.set("q", pendingQuery.trim());
      const response = await fetch(`/api/orders?${params}`, { cache: "no-store" });
      if (!response.ok) throw new Error("결제 대기 주문을 새로고침하지 못했습니다.");
      const result = await response.json();
      setPending(result.orders);
      setPendingError("");
      setLastUpdated(new Date());
    } catch (error) {
      setPendingError(error instanceof Error ? error.message : "주문을 새로고침하지 못했습니다.");
    }
  }, [canManagePayments, pendingQuery]);

  useEffect(() => {
    if (!canManagePayments) return;
    const timer = window.setTimeout(() => { void loadPending(); }, 0);
    return () => window.clearTimeout(timer);
  }, [canManagePayments, loadPending]);

  useEffect(() => {
    if (!canManagePayments) return;
    const timer = window.setInterval(() => { void loadPending(); }, 3000);
    return () => window.clearInterval(timer);
  }, [canManagePayments, loadPending]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadMenus(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadMenus]);

  const filteredMenus = menus.filter((menu) => menu.active && (
    menu.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()) ||
    (menu.description ?? "").toLocaleLowerCase().includes(search.toLocaleLowerCase())
  ));
  const total = cart.reduce((sum, item) => sum + item.menu.price * item.quantity, 0);

  function addMenu(menu: Menu, temperature?: MenuTemperature) {
    setCart((items) => {
      const sameVariant = (item: CartItem) => item.menu.id === menu.id && item.temperature === temperature;
      const quantity = items.reduce((sum, item) => item.menu.id === menu.id ? sum + item.quantity : sum, 0);
      if (quantity >= 999) return items;
      if (items.some(sameVariant)) {
        return items.map((item) => sameVariant(item) ? { ...item, quantity: item.quantity + 1 } : item);
      }
      return [...items, { menu, temperature, quantity: 1 }];
    });
  }

  function selectMenu(menu: Menu) {
    if (menu.temperatureEnabled) {
      setTemperatureMenu(menu);
      temperatureDialog.current?.showModal();
    } else {
      addMenu(menu);
    }
  }

  function changeQuantity(menu: Menu, temperature: MenuTemperature | undefined, delta: number) {
    if (delta > 0) {
      addMenu(menu, temperature);
      return;
    }
    setCart((items) => items
      .map((item) => item.menu.id === menu.id && item.temperature === temperature
        ? { ...item, quantity: item.quantity + delta }
        : item)
      .filter((item) => item.quantity > 0));
  }

  function submitOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (placingRef.current || cart.length === 0) return;
    orderConfirmDialog.current?.showModal();
  }

  async function placeOrder() {
    if (placingRef.current || cart.length === 0) return;
    placingRef.current = true;
    setPlacing(true);
    setReceipt(null);
    setMessage("");
    setActionError("");
    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          items: cart.map(({ menu, quantity, temperature }) => ({
            menuId: menu.id,
            quantity,
            expectedPrice: menu.price,
            temperature,
          })),
          customerName,
          pagerNumber,
          note,
          idempotencyKey: requestKey.current ??= freshKey(),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (result.priceChanged && Array.isArray(result.currentPrices)) {
          const current = new Map<string, number>(result.currentPrices.map((entry: { menuId: string; price: number }) => [entry.menuId, entry.price]));
          setMenus((items) => items.map((menu) => current.has(menu.id) ? { ...menu, price: current.get(menu.id)! } : menu));
          setCart((items) => items.map((item) => current.has(item.menu.id)
            ? { ...item, menu: { ...item.menu, price: current.get(item.menu.id)! } }
            : item));
          throw new Error("메뉴 가격이 변경되어 최신 가격으로 갱신했습니다. 금액을 확인한 뒤 다시 주문해 주세요.");
        }
        if (result.temperatureChanged || result.menuUnavailable) await loadMenus();
        throw new Error(result.error ?? "주문을 등록하지 못했습니다.");
      }
      const order: Order = result.order;
      setMessage(!canManagePayments ? `${order.customerName} 님의 주문이 접수되었습니다.` : order.paymentStatus === "FREE"
        ? `${order.customerName} 님(${order.orderNo})의 무료 주문이 제조 중으로 등록되었습니다.`
        : `${order.customerName} 님(${order.orderNo})의 주문이 결제 대기 목록에 등록되었습니다.`);
      setReceipt(order);
      setCart([]);
      setCustomerName("");
      setPagerNumber("");
      setNote("");
      requestKey.current = null;
      await loadPending();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "주문을 등록하지 못했습니다.");
    } finally {
      placingRef.current = false;
      setPlacing(false);
    }
  }

  async function confirmPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || confirming) return;
    setConfirming(true);
    setActionError("");
    try {
      const response = await fetch(`/api/orders/${selected.id}/confirm-payment`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          version: selected.version,
          payerName,
          note: paymentNote,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "결제 확인을 저장하지 못했습니다.");
      setSelected(null);
      setPayerName("");
      setPaymentNote("");
      setMessage(`${selected.customerName} 님(${selected.orderNo})의 주문을 수동 확인 완료하고 제조 중으로 전환했습니다.`);
      await loadPending();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "결제 확인을 저장하지 못했습니다.");
    } finally {
      setConfirming(false);
    }
  }

  async function cancelOrder(order: Order) {
    if (!window.confirm(`${order.customerName} 님(${order.orderNo})의 주문을 취소할까요?`)) return;
    setActionError("");
    try {
      const response = await fetch(`/api/orders/${order.id}/cancel`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ version: order.version }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "주문을 취소하지 못했습니다.");
      await loadPending();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "주문을 취소하지 못했습니다.");
    }
  }

  const networkError = menuError || pendingError || actionError;

  return (
    <section className="space-y-8">
      <header className="pos-page-header">
        <h1 className="text-xl font-bold tracking-tight">주문 접수</h1>
        <div className={`rounded-full px-3 py-2 text-xs ${networkError ? "bg-amber-50 text-amber-800" : "bg-white text-[var(--muted)]"}`}>
          {networkError ? "연결 확인 필요" : "● 연결됨"}
          {lastUpdated && <span className="ml-2">마지막 갱신 {time.format(lastUpdated)}</span>}
        </div>
      </header>

      {networkError && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{networkError}</p>}
      {message && <p role="status" className="rounded-xl bg-[var(--green-soft)] p-4 text-sm text-[var(--green-dark)]">{message}</p>}

      <div className="pos-order-workspace grid items-start gap-6">
        <div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold">판매 메뉴</h2>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="메뉴 검색" aria-label="메뉴 검색" className="touch-target w-full max-w-xs rounded-xl border border-[var(--line)] bg-white px-4 text-sm outline-none focus:border-[var(--green)]" />
          </div>
          {loadingMenus ? <div className="rounded-2xl bg-white p-8 text-center text-sm text-[var(--muted)]">메뉴를 불러오는 중입니다...</div> : filteredMenus.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-[var(--muted)]">{search ? "검색 결과가 없습니다." : "판매 중인 메뉴가 없습니다. 메뉴 관리에서 메뉴를 추가해 주세요."}</div>
          ) : (
            <div className="pos-menu-grid grid grid-cols-2 gap-3">
              {filteredMenus.map((menu) => (
                <button key={menu.id} disabled={placing} onClick={() => selectMenu(menu)} className="menu-card touch-target overflow-hidden rounded-2xl border border-[var(--line)] bg-white text-left transition hover:border-[var(--green)] hover:shadow-sm">
                  <div className="relative aspect-[5/3] w-full bg-slate-100">
                    <MenuImage src={menu.imagePath} sizes="(max-width: 760px) 50vw, 25vw" />
                  </div>
                  <span className="flex min-h-20 items-center justify-between gap-2 p-3 sm:px-4">
                    <span className="min-w-0">
                      <span className="block break-words font-semibold">{menu.name}</span>
                      {menu.temperatureEnabled && <span className="block text-xs text-[var(--muted)]">Hot / Ice</span>}
                      <span className="pos-price mt-1 block text-sm font-semibold text-[var(--green)]">{won.format(menu.price)}원</span>
                    </span>
                    <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--green-soft)] text-lg text-[var(--green-dark)]">＋</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <form onSubmit={submitOrder} className="pos-cart pos-panel rounded-2xl border border-[var(--line)] bg-white p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-bold">장바구니</h2>
            <span className="rounded-full bg-[var(--green-soft)] px-3 py-1 text-sm font-semibold text-[var(--green-dark)]">{cart.reduce((sum, item) => sum + item.quantity, 0)}개</span>
          </div>
          {cart.length === 0 ? <div className="mb-4 rounded-xl bg-slate-50 p-6 text-center text-sm text-[var(--muted)]">메뉴를 선택해 주세요.</div> : (
            <ul className="mb-4 divide-y divide-[var(--line)]">
              {cart.map(({ menu, quantity, temperature }) => (
                <li key={`${menu.id}:${temperature ?? ""}`} className="flex items-center gap-2 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium">{menuNameWithTemperature(menu.name, temperature)}</p>
                    <p className="mt-1 text-xs text-[var(--muted)]">{won.format(menu.price)}원</p>
                  </div>
                  <button type="button" disabled={placing} onClick={() => changeQuantity(menu, temperature, -1)} aria-label={`${menuNameWithTemperature(menu.name, temperature)} 수량 줄이기`} className="touch-target w-11 rounded-lg border border-[var(--line)] text-lg">−</button>
                  <span className="w-7 text-center text-sm font-semibold">{quantity}</span>
                  <button type="button" disabled={placing || quantity >= 999} onClick={() => changeQuantity(menu, temperature, 1)} aria-label={`${menuNameWithTemperature(menu.name, temperature)} 수량 늘리기`} className="touch-target w-11 rounded-lg border border-[var(--line)] text-lg">＋</button>
                  <button type="button" disabled={placing} onClick={() => changeQuantity(menu, temperature, -quantity)} aria-label={`${menuNameWithTemperature(menu.name, temperature)} 제거`} className="touch-target min-w-11 rounded-lg border border-[var(--line)] text-sm">삭제</button>
                </li>
              ))}
            </ul>
          )}
          <label className="mb-3 block text-sm font-medium">주문자명 *
            <input required disabled={placing} maxLength={80} value={customerName} onChange={(event) => setCustomerName(event.target.value)} className="touch-target mt-2 w-full rounded-xl border border-[var(--line)] px-3" />
          </label>
          <label className="mb-3 block text-sm font-medium">진동벨 번호 *
            <input required disabled={placing} type="text" maxLength={20} value={pagerNumber} onChange={(event) => setPagerNumber(event.target.value)} className="touch-target mt-2 w-full rounded-xl border border-[var(--line)] px-3" />
          </label>
          <label className="mb-4 block text-sm font-medium">요청사항
            <textarea disabled={placing} maxLength={500} rows={2} value={note} onChange={(event) => setNote(event.target.value)} className="mt-2 w-full rounded-xl border border-[var(--line)] p-3" />
          </label>
          <div className="pos-cart-total mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-3">
            <span className="text-sm font-medium text-emerald-100">결제 금액</span>
            <span className="pos-price text-2xl font-bold tracking-tight">{won.format(total)}원</span>
          </div>
          <button type="submit" disabled={placing || cart.length === 0 || !customerName.trim() || !pagerNumber.trim()} className="touch-target w-full rounded-xl bg-[var(--green)] px-4 font-semibold text-white hover:bg-[var(--green-dark)] disabled:cursor-not-allowed disabled:bg-slate-300">{placing ? "주문 등록 중..." : "주문 등록"}</button>
          {canManagePayments && <p className="mt-3 text-center text-xs leading-5 text-[var(--muted)]">입금 여부를 외부 은행 앱에서 확인한 후 수동으로 결제 완료 처리합니다.</p>}
        </form>
      </div>

      {receipt && (
        <section aria-label="최근 접수 주문" className="rounded-xl border border-[var(--line)] bg-white p-4">
          <h2 className="break-words text-lg font-bold">{receipt.customerName}</h2>
          <p className="mt-1 text-xs text-[var(--muted)]">({receipt.orderNo})</p>
          {receipt.pagerNumber && <p className="mt-2 text-sm font-semibold">진동벨 {receipt.pagerNumber}</p>}
          <ul className="mt-2 break-words text-sm">
            {receipt.items.map((item, index) => (
              <li key={index}>{menuNameWithTemperature(item.menuNameSnapshot, item.temperature)} × {item.quantity}</li>
            ))}
          </ul>
          <p className="mt-2 font-semibold">{won.format(receipt.totalAmount)}원</p>
        </section>
      )}

      {canManagePayments && (
        <section>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">결제 대기 주문</h2>
              <p className="mt-1 text-sm text-[var(--muted)]">다른 기기의 주문도 3초마다 갱신됩니다. 확인 후 수동 처리해 주세요.</p>
            </div>
            <input value={pendingQuery} onChange={(event) => setPendingQuery(event.target.value)} placeholder="주문자명 또는 주문번호" aria-label="결제 대기 주문 검색" className="touch-target w-full max-w-xs rounded-xl border border-[var(--line)] bg-white px-4 text-sm outline-none focus:border-[var(--green)]" />
          </div>
          {pending.length === 0 ? <div className="pos-panel rounded-2xl border border-[var(--line)] bg-white p-8 text-center text-sm text-[var(--muted)]">결제 대기 주문이 없습니다.</div> : (
            <div className="space-y-3">
              {pending.map((order) => (
                <article key={order.id} className="flex flex-col gap-3 pos-panel rounded-2xl border border-[var(--line)] bg-white p-4 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <h3 className="break-words text-xl font-bold leading-tight text-[var(--ink)]">{order.customerName}</h3>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="text-xs text-[var(--muted)]">({order.orderNo})</span>
                      {order.pagerNumber && <span className="rounded-full bg-[var(--green-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--green-dark)]">진동벨 {order.pagerNumber}</span>}
                      <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">입금 확인 대기</span>
                      <span className="text-xs text-[var(--muted)]">{time.format(new Date(order.createdAt))}</span>
                    </div>
                    <p className="mt-1 break-words text-sm text-[var(--muted)]">
                      {order.items.map((item) => `${menuNameWithTemperature(item.menuNameSnapshot, item.temperature)} × ${item.quantity}`).join(", ")}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    <strong className="pos-price mr-auto whitespace-nowrap text-lg sm:mr-2">{won.format(order.totalAmount)}원</strong>
                    <button onClick={() => { setSelected(order); setPayerName(""); setPaymentNote(""); }} className="touch-target rounded-xl bg-[var(--green)] px-4 text-sm font-semibold text-white">입금 확인</button>
                    <button onClick={() => void cancelOrder(order)} className="touch-target rounded-xl border border-[var(--line)] px-3 text-sm text-slate-600">취소</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      <dialog ref={orderConfirmDialog} aria-labelledby="order-confirm-title" aria-describedby="order-confirm-description" className="pos-panel fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-sm rounded-3xl border border-[var(--line)] bg-white p-6 text-[var(--ink)] backdrop:bg-[#102a24]/55 backdrop:backdrop-blur-[2px]">
        <h2 id="order-confirm-title" className="text-xl font-bold">주문하시겠습니까?</h2>
        <p id="order-confirm-description" className="mt-3 text-sm text-[var(--muted)]">
          {total > 0 ? "입금이 확인되어야 주문이 접수됩니다." : "무료 주문은 입금 없이 바로 접수됩니다."}
        </p>
        <div className="mt-5 flex gap-3">
          <button type="button" onClick={() => orderConfirmDialog.current?.close()} className="touch-target flex-1 rounded-xl border border-[var(--line)] font-medium">취소</button>
          <button type="button" onClick={() => {
            orderConfirmDialog.current?.close();
            void placeOrder();
          }} className="touch-target flex-1 rounded-xl bg-[var(--green)] font-semibold text-white">확인</button>
        </div>
      </dialog>

      {role === "USER" && (
        <dialog ref={receiptDialog} aria-labelledby="receipt-title" aria-describedby="receipt-description" className="pos-panel fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-sm rounded-3xl border border-[var(--line)] bg-white p-6 text-center text-[var(--ink)] backdrop:bg-[#102a24]/55 backdrop:backdrop-blur-[2px]">
          <span aria-hidden="true" className="mx-auto mb-4 grid size-12 place-items-center rounded-full bg-[var(--green-soft)] text-2xl font-bold text-[var(--green-dark)]">✓</span>
          <h2 id="receipt-title" className="text-xl font-bold">주문 접수가 완료되었습니다</h2>
          <div id="receipt-description" className="my-5 rounded-xl bg-[var(--green-soft)] px-4 py-3">
            <p className="break-words text-xl font-bold text-[var(--green-dark)]">진동벨 {receipt?.pagerNumber}</p>
            <p className="mt-1 text-sm">이 번호의 진동벨을 가져가 주세요.</p>
          </div>
          <button type="button" onClick={() => receiptDialog.current?.close()} className="touch-target w-full rounded-xl bg-[var(--green)] font-semibold text-white">확인</button>
        </dialog>
      )}

      <dialog ref={temperatureDialog} aria-labelledby="temperature-title" onClose={() => setTemperatureMenu(null)} className="pos-panel fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-sm rounded-3xl border border-[var(--line)] bg-white p-6 text-[var(--ink)] backdrop:bg-[#102a24]/55 backdrop:backdrop-blur-[2px]">
        <h2 id="temperature-title" className="text-xl font-bold">Hot / Ice 선택</h2>
        <p className="mt-2 break-words text-sm text-[var(--muted)]">{temperatureMenu?.name}</p>
        <div className="mt-5 grid grid-cols-2 gap-3">
          {(["HOT", "ICE"] as const).map((temperature) => (
            <button key={temperature} type="button" onClick={() => {
              if (temperatureMenu) addMenu(temperatureMenu, temperature);
              temperatureDialog.current?.close();
            }} className={`touch-target rounded-xl font-semibold ${temperature === "HOT" ? "bg-amber-100 text-amber-950" : "bg-sky-100 text-sky-950"}`}>{temperatureLabels[temperature]}</button>
          ))}
        </div>
        <button type="button" onClick={() => temperatureDialog.current?.close()} className="touch-target mt-3 w-full rounded-xl border border-[var(--line)] text-sm font-medium">닫기</button>
      </dialog>

      {canManagePayments && selected && (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-[#102a24]/55 backdrop-blur-[2px] p-0 sm:items-center sm:p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="confirm-title" className="w-full max-w-md rounded-t-3xl bg-white p-6 sm:rounded-3xl">
            <h2 id="confirm-title" className="text-xl font-bold">수동 결제 확인</h2>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">은행 앱에서 입금 내역을 직접 확인한 뒤 완료해 주세요. 이 기록은 담당자의 수동 확인이며 은행 거래 원장이 아닙니다.</p>
            <div className="my-5 rounded-xl bg-slate-50 p-4">
              <p className="break-words text-lg font-bold">{selected.customerName}</p>
              <p className="mt-1 text-xs text-[var(--muted)]">({selected.orderNo})</p>
              {selected.pagerNumber && <div className="mt-3 flex justify-between gap-3 text-sm"><span className="text-[var(--muted)]">진동벨 번호</span><strong>{selected.pagerNumber}</strong></div>}
              <ul aria-label="주문 품목 및 수량" className="mt-3 space-y-2 border-t border-[var(--line)] pt-3 text-sm">
                {selected.items.map((item, index) => (
                  <li key={index} className="flex justify-between gap-3">
                    <span className="min-w-0 break-words">{menuNameWithTemperature(item.menuNameSnapshot, item.temperature)}</span>
                    <strong className="shrink-0">× {item.quantity}</strong>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex justify-between gap-3 text-sm"><span className="text-[var(--muted)]">결제금액</span><strong className="text-base">{won.format(selected.totalAmount)}원</strong></div>
            </div>
            <form onSubmit={confirmPayment} className="space-y-3">
              <label className="block text-sm font-medium">실제 입금자명 <span className="font-normal text-[var(--muted)]">선택</span>
                <input maxLength={80} value={payerName} onChange={(event) => setPayerName(event.target.value)} className="touch-target mt-2 w-full rounded-xl border border-[var(--line)] px-3" />
              </label>
              <label className="block text-sm font-medium">확인 메모 <span className="font-normal text-[var(--muted)]">선택</span>
                <textarea maxLength={500} rows={2} value={paymentNote} onChange={(event) => setPaymentNote(event.target.value)} className="mt-2 w-full rounded-xl border border-[var(--line)] p-3" />
              </label>
              <div className="flex gap-3 pt-2">
                <button type="button" disabled={confirming} onClick={() => setSelected(null)} className="touch-target flex-1 rounded-xl border border-[var(--line)] font-medium">닫기</button>
                <button disabled={confirming} className="touch-target flex-1 rounded-xl bg-[var(--green)] font-semibold text-white disabled:opacity-60">{confirming ? "저장 중..." : "입금 확인 완료"}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}

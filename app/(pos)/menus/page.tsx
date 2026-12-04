"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { MenuImage } from "@/components/menu-image";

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

const won = new Intl.NumberFormat("ko-KR");

export default function MenusPage() {
  const [menus, setMenus] = useState<Menu[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Menu | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingMenu, setDeletingMenu] = useState<Menu | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const deleteDialog = useRef<HTMLDialogElement>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/menus", { cache: "no-store" });
      if (!response.ok) throw new Error("메뉴 목록을 불러오지 못했습니다.");
      const body = await response.json();
      setMenus(body.menus);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "서버 연결을 확인해 주세요.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const currentMenu = editing;
    setSaving(true);
    setError("");
    const form = new FormData(event.currentTarget);
    let imagePath = currentMenu.imagePath ?? null;
    const image = form.get("image");
    try {
      if (image instanceof File && image.size > 0) {
        const upload = new FormData();
        upload.set("file", image);
        const uploaded = await fetch("/api/uploads", { method: "POST", body: upload });
        const result = await uploaded.json();
        if (!uploaded.ok) throw new Error(result.error ?? "이미지 업로드에 실패했습니다.");
        imagePath = result.imagePath;
      }
      const payload = {
        name: String(form.get("name")),
        description: String(form.get("description") || ""),
        price: Number(form.get("price")),
        sortOrder: Number(form.get("sortOrder")),
        active: form.get("active") === "on",
        temperatureEnabled: form.get("temperatureEnabled") === "on",
        imagePath,
      };
      const updating = Boolean(currentMenu.id);
      const response = await fetch(updating ? `/api/menus/${currentMenu.id}` : "/api/menus", {
        method: updating ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "메뉴를 저장하지 못했습니다.");
      setEditing(null);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "메뉴를 저장하지 못했습니다.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(menu: Menu) {
    try {
      const response = await fetch(`/api/menus/${menu.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ active: !menu.active }),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error ?? "판매 상태를 변경하지 못했습니다.");
      }
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "판매 상태를 변경하지 못했습니다.");
    }
  }

  async function deleteMenu(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!deletingMenu || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      const response = await fetch(`/api/menus/${deletingMenu.id}`, { method: "DELETE" });
      if (!response.ok) {
        const body = await response.json();
        throw new Error(body.error ?? "메뉴를 삭제하지 못했습니다.");
      }
      setMenus((current) => current.filter((menu) => menu.id !== deletingMenu.id));
      deleteDialog.current?.close();
    } catch (reason) {
      setDeleteError(reason instanceof Error ? reason.message : "메뉴를 삭제하지 못했습니다.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section>
      <header className="pos-page-header">
        <h1 className="text-xl font-bold tracking-tight">메뉴 관리</h1>
        <button onClick={() => setEditing({ id: "", name: "", description: null, price: 0, imagePath: null, active: true, temperatureEnabled: false, sortOrder: 0 })} className="touch-target rounded-xl bg-[var(--green)] px-5 font-semibold text-white hover:bg-[var(--green-dark)]">＋ 메뉴 추가</button>
      </header>

      {error && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p>}
      {loading ? <div className="rounded-2xl bg-white p-10 text-center text-[var(--muted)]">메뉴를 불러오는 중입니다...</div> : menus.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <div className="mb-3 text-4xl" aria-hidden="true">☕</div>
          <h2 className="font-semibold">등록된 메뉴가 없습니다.</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">메뉴 추가 버튼으로 첫 메뉴를 등록해 주세요.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {menus.map((menu) => (
            <article key={menu.id} className="overflow-hidden pos-panel rounded-2xl border border-[var(--line)] bg-white">
              <div className="flex gap-4 p-4">
                <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl">
                  <MenuImage src={menu.imagePath} sizes="80px" />
                </div>
                <div className="min-w-0 flex-1 py-1">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="min-w-0 break-words font-semibold">{menu.name}</h2>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${menu.active ? "bg-[var(--green-soft)] text-[var(--green-dark)]" : "bg-slate-100 text-slate-500"}`}>{menu.active ? "판매 중" : "중지"}</span>
                  </div>
                  <p className="mt-1 line-clamp-2 min-h-5 text-sm text-[var(--muted)]">{menu.description}</p>
                  {menu.temperatureEnabled && <p className="mt-1 text-xs font-medium text-[var(--green-dark)]">Hot / Ice 선택</p>}
                  <p className="pos-price mt-2 text-lg font-bold text-[var(--green-dark)]">{won.format(menu.price)}원</p>
                </div>
              </div>
              <div className="flex border-t border-[var(--line)]">
                <button onClick={() => setEditing(menu)} className="touch-target flex-1 text-sm font-medium text-slate-700 hover:bg-slate-50">수정</button>
                <span className="my-3 border-l border-[var(--line)]" />
                <button onClick={() => void toggleActive(menu)} className="touch-target flex-1 text-sm font-medium text-slate-700 hover:bg-slate-50">{menu.active ? "판매 중지" : "판매 재개"}</button>
                <span className="my-3 border-l border-[var(--line)]" />
                <button onClick={() => {
                  setDeletingMenu(menu);
                  setDeleteError("");
                  deleteDialog.current?.showModal();
                }} className="touch-target flex-1 text-sm font-medium text-red-700 hover:bg-red-50">삭제</button>
              </div>
            </article>
          ))}
        </div>
      )}

      <dialog
        ref={deleteDialog}
        aria-labelledby="delete-menu-title"
        aria-describedby="delete-menu-description"
        onClose={() => setDeletingMenu(null)}
        onCancel={(event) => { if (deleting) event.preventDefault(); }}
        className="pos-panel fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-sm rounded-3xl border border-[var(--line)] bg-white p-6 text-[var(--ink)] backdrop:bg-[#102a24]/55 backdrop:backdrop-blur-[2px]"
      >
        <h2 id="delete-menu-title" className="text-xl font-bold">메뉴를 삭제할까요?</h2>
        <p className="mt-3 break-words font-semibold">{deletingMenu?.name}</p>
        <p id="delete-menu-description" className="mt-2 text-sm text-[var(--muted)]">메뉴 관리와 주문 접수 목록에서 사라집니다. 이미 접수된 주문에는 메뉴가 그대로 남습니다.</p>
        {deleteError && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{deleteError}</p>}
        <form onSubmit={deleteMenu} className="mt-5 flex gap-3">
          <button type="button" disabled={deleting} onClick={() => deleteDialog.current?.close()} className="touch-target flex-1 rounded-xl border border-[var(--line)] font-medium">돌아가기</button>
          <button type="submit" disabled={deleting} className="touch-target flex-1 rounded-xl bg-red-700 font-semibold text-white hover:bg-red-800 disabled:opacity-60">{deleting ? "삭제 중..." : "메뉴 삭제"}</button>
        </form>
      </dialog>

      {editing && (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-[#102a24]/55 backdrop-blur-[2px] p-0 sm:items-center sm:p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setEditing(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="menu-form-title" className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-6 sm:rounded-3xl">
            <div className="mb-5 flex items-center justify-between">
              <h2 id="menu-form-title" className="text-xl font-bold">{editing.id ? "메뉴 수정" : "새 메뉴"}</h2>
              <button onClick={() => setEditing(null)} aria-label="닫기" className="touch-target w-11 rounded-xl text-xl text-slate-500 hover:bg-slate-100">×</button>
            </div>
            <form key={editing.id || "new"} onSubmit={save} className="space-y-4">
              <label className="block text-sm font-medium">메뉴명 *
                <input name="name" required maxLength={80} defaultValue={editing.name} className="touch-target mt-2 w-full rounded-xl border border-[var(--line)] px-3" />
              </label>
              <label className="block text-sm font-medium">설명
                <textarea name="description" rows={3} maxLength={500} defaultValue={editing.description ?? ""} className="mt-2 w-full rounded-xl border border-[var(--line)] p-3" />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-sm font-medium">가격 (원)
                  <input name="price" type="number" min="0" max="100000000" step="1" required defaultValue={editing.price} onFocus={(event) => event.currentTarget.select()} className="touch-target mt-2 w-full rounded-xl border border-[var(--line)] px-3" />
                </label>
                <label className="block text-sm font-medium">정렬 순서
                  <input name="sortOrder" type="number" min="0" step="1" defaultValue={editing.sortOrder} className="touch-target mt-2 w-full rounded-xl border border-[var(--line)] px-3" />
                </label>
              </div>
              <label className="block text-sm font-medium">이미지 (JPEG, PNG, WebP · 최대 5MB)
                <input name="image" type="file" accept="image/jpeg,image/png,image/webp" className="mt-2 block w-full text-sm text-slate-600 file:mr-3 file:min-h-11 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3" />
              </label>
              <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
                <input name="active" type="checkbox" defaultChecked={editing.active} className="h-5 w-5 accent-[var(--green)]" />
                판매 중
              </label>
              <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
                <input name="temperatureEnabled" type="checkbox" defaultChecked={editing.temperatureEnabled} className="h-5 w-5 accent-[var(--green)]" />
                주문 시 Hot / Ice 선택 받기
              </label>
              <button disabled={saving} className="touch-target w-full rounded-xl bg-[var(--green)] px-4 font-semibold text-white disabled:opacity-60">{saving ? "저장 중..." : "저장"}</button>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}

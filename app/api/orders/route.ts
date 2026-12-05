import { createHash, randomBytes } from "node:crypto";
import { OrderStatus, PaymentStatus, Prisma, Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { kstDayRange } from "@/lib/dates";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/http";
import { calculateOrderAmounts } from "@/lib/order-amounts";
import { orderInput } from "@/lib/validation";

export async function GET(request: Request) {
  try {
    const user = await requireUser([Role.ADMIN, Role.ORDER_STAFF, Role.PRODUCTION_STAFF]);
    const query = new URL(request.url).searchParams;
    const statusValue = query.get("status");
    const status = statusValue && statusValue !== "CURRENT" ? statusValue as OrderStatus : undefined;
    if (status && !Object.values(OrderStatus).includes(status)) {
      throw new HttpError(400, "올바르지 않은 주문 상태입니다.");
    }
    const q = query.get("q")?.trim().slice(0, 100);
    const date = query.get("date");
    const dateRange = date ? kstDayRange(date) : undefined;
    const createdAt: Prisma.DateTimeFilter | undefined = dateRange
      ? { gte: dateRange.start, lt: dateRange.end }
      : undefined;
    const where: Prisma.OrderWhereInput = {
      ...(user.role === Role.PRODUCTION_STAFF ? { NOT: { status: OrderStatus.WAITING_PAYMENT } } : {}),
      ...(statusValue === "CURRENT"
        ? { status: OrderStatus.PREPARING }
        : status
          ? { status }
          : {}),
      ...(createdAt ? { createdAt } : {}),
      ...(q
        ? { OR: [{ orderNo: { contains: q } }, { customerName: { contains: q } }] }
        : {}),
    };
    const orders = await db.order.findMany({
      where,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 100,
      include: {
        items: true,
        ...((user.role === Role.PRODUCTION_STAFF)
          ? {}
          : {
              paymentConfirmation: {
                include: { confirmedBy: { select: { displayName: true } } },
              },
            }),
      },
    });
    return NextResponse.json({ orders });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  let idempotencyKey: string | undefined;
  let requestFingerprint: string | undefined;
  let actorId: string | undefined;
  try {
    assertSameOrigin(request);
    const user = await requireUser([Role.ADMIN, Role.ORDER_STAFF, Role.USER]);
    actorId = user.id;
    const input = orderInput.parse(await readJson(request));
    idempotencyKey = input.idempotencyKey;
    const quantities = new Map<string, number>();
    type Line = Pick<(typeof input.items)[number], "menuId" | "temperature" | "quantity">;
    const lines = new Map<string, Line>();
    for (const item of input.items) {
      const quantity = (quantities.get(item.menuId) ?? 0) + item.quantity;
      if (quantity > 999) throw new HttpError(400, "메뉴별 수량은 999개까지 주문할 수 있습니다.");
      quantities.set(item.menuId, quantity);
      const key = JSON.stringify([item.menuId, item.temperature]);
      const existing = lines.get(key);
      lines.set(key, { menuId: item.menuId, temperature: item.temperature, quantity: (existing?.quantity ?? 0) + item.quantity });
    }
    const expectedPrices = new Map(
      input.items
        .filter((item) => item.expectedPrice !== undefined)
        .map((item) => [item.menuId, item.expectedPrice]),
    );
    const normalized = {
      items: [...lines.values()]
        .sort((a, b) => a.menuId.localeCompare(b.menuId) || (a.temperature ?? "").localeCompare(b.temperature ?? ""))
        .map(({ menuId, quantity, temperature }) => temperature ? [menuId, quantity, temperature] : [menuId, quantity]),
      customerName: input.customerName,
      note: input.note?.trim() || null,
      pagerNumber: input.pagerNumber,
    };
    const requestHash = createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
    requestFingerprint = requestHash;
    const order = await db.$transaction(async (tx) => {
      const existing = await tx.order.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: { items: true },
      });
      if (existing) {
        if (existing.createdById !== user.id || existing.requestHash !== requestHash) {
          throw new HttpError(409, "이미 사용된 요청 키입니다. 주문 내용을 확인해 주세요.");
        }
        return { order: existing, replayed: true };
      }

      const menus = await tx.menu.findMany({
        where: { id: { in: [...quantities.keys()] }, active: true, deletedAt: null },
      });
      if (menus.length !== quantities.size) {
        throw new HttpError(409, "판매 중지되었거나 삭제된 메뉴가 있습니다. 장바구니에서 해당 메뉴를 빼고 다시 시도해 주세요.", { menuUnavailable: true });
      }
      const changed = menus.filter(
        (menu) => expectedPrices.has(menu.id) && expectedPrices.get(menu.id) !== menu.price,
      );
      if (changed.length) {
        throw new HttpError(409, "메뉴 가격이 변경되었습니다. 가격을 확인한 뒤 다시 주문해 주세요.", {
          priceChanged: true,
          currentPrices: changed.map(({ id, price }) => ({ menuId: id, price })),
        });
      }
      const menuById = new Map(menus.map((menu) => [menu.id, menu]));
      const items = [...lines.values()].map(({ menuId, temperature, quantity }) => {
        const menu = menuById.get(menuId);
        if (!menu) throw new HttpError(409, "메뉴 정보를 확인할 수 없습니다.");
        if (menu.temperatureEnabled !== Boolean(temperature)) {
          throw new HttpError(409, "메뉴의 Hot/Ice 설정을 확인한 뒤 장바구니에서 해당 메뉴를 다시 선택해 주세요.", {
            temperatureChanged: true,
          });
        }
        const subtotal = menu.price * quantity;
        return {
          menuId,
          menuNameSnapshot: menu.name,
          temperature,
          unitPrice: menu.price,
          quantity,
          subtotal,
        };
      });
      const totalAmount = calculateOrderAmounts(items.map((item) => item.subtotal));
      const free = totalAmount === 0;
      const date = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Seoul",
        year: "2-digit",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date()).replaceAll("-", "");
      const orderNo = `POS${date}-${randomBytes(3).toString("hex").toUpperCase()}`;

      const created = await tx.order.create({
        data: {
          orderNo,
          customerName: input.customerName,
          pagerNumber: input.pagerNumber,
          note: input.note?.trim() || null,
          totalAmount,
          status: free ? OrderStatus.PREPARING : OrderStatus.WAITING_PAYMENT,
          paymentStatus: free ? PaymentStatus.FREE : PaymentStatus.PENDING,
          createdById: user.id,
          idempotencyKey: input.idempotencyKey,
          requestHash,
          items: { create: items },
        },
        include: { items: true },
      });
      await tx.auditLog.create({
        data: { actorId: user.id, action: "ORDER_CREATED", entityId: created.id, orderId: created.id },
      });
      return { order: created, replayed: false };
    });
    return NextResponse.json(order, { status: order.replayed ? 200 : 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      if (idempotencyKey && requestFingerprint) {
        let existing;
        try {
          existing = await db.order.findUnique({
            where: { idempotencyKey },
            include: { items: true },
          });
        } catch (lookupError) {
          return errorResponse(lookupError);
        }
        if (existing?.createdById === actorId && existing?.requestHash === requestFingerprint) {
          return NextResponse.json({ order: existing, replayed: true });
        }
        if (existing) {
          return NextResponse.json(
            { error: "이미 사용된 요청 키입니다. 주문 내용을 확인해 주세요." },
            { status: 409 },
          );
        }
      }
      return NextResponse.json(
        { error: "주문이 이미 등록되었을 수 있습니다. 주문 목록을 새로고침해 주세요." },
        { status: 409 },
      );
    }
    return errorResponse(error);
  }
}

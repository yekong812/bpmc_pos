import { menuNameWithTemperature } from "@/lib/menu-temperature";
import { OrderStatus, PaymentStatus, Prisma, Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { createCsv } from "@/lib/csv";
import { createHistoryWorkbook } from "@/lib/history-workbook";
import { kstDayRange } from "@/lib/dates";
import { db } from "@/lib/db";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/http";

const historyPageSize = 100;
const visibleHistory = {
  status: { in: [OrderStatus.COMPLETED, OrderStatus.CANCELLED] },
  historyDeletedAt: null,
} satisfies Prisma.OrderWhereInput;

const deleteHistoryInput = z.object({
  orderIds: z.array(z.string().min(1).max(128)).min(1).max(historyPageSize),
}).strict();

export async function GET(request: Request) {
  try {
    const user = await requireUser([Role.ADMIN, Role.ORDER_STAFF, Role.PRODUCTION_STAFF]);
    const params = new URL(request.url).searchParams;
    const from = params.get("from");
    const to = params.get("to");
    const q = params.get("q")?.trim().slice(0, 100);
    const paymentStatus = params.get("paymentStatus") ?? "ALL";
    const format = params.get("format");
    if (from && to && from > to) throw new HttpError(400, "시작일은 종료일보다 늦을 수 없습니다.");
    if (paymentStatus !== "ALL" && !Object.values(PaymentStatus).includes(paymentStatus as PaymentStatus)) {
      throw new HttpError(400, "올바르지 않은 결제 상태입니다.");
    }

    const filters: Prisma.OrderWhereInput[] = [];
    if (from) filters.push({ createdAt: { gte: kstDayRange(from).start } });
    if (to) filters.push({ createdAt: { lt: kstDayRange(to).end } });
    if (q) filters.push({ OR: [{ orderNo: { contains: q } }, { customerName: { contains: q } }] });
    if (paymentStatus !== "ALL") filters.push({ paymentStatus: paymentStatus as PaymentStatus });
    const where: Prisma.OrderWhereInput = {
      ...visibleHistory,
      AND: filters,
    };

    const orderBy: Prisma.OrderOrderByWithRelationInput[] = [{ closedAt: "desc" }, { id: "desc" }];

    if (format === "csv" || format === "xlsx") {
      const orders = await db.order.findMany({
        where,
        orderBy,
        take: 10_001,
        include: {
          items: true,
          paymentConfirmation: {
            select: {
              confirmedAmount: true,
              confirmedAt: true,
              confirmedBy: { select: { displayName: true } },
            },
          },
          auditLogs: { where: { action: "ORDER_CANCEL" }, select: { reason: true }, take: 1 },
        },
      });
      if (orders.length > 10_000) throw new HttpError(413, "한 번에 10,000건까지 다운로드할 수 있습니다. 기간을 나눠 주세요.");
      if (format === "xlsx") {
        const workbook = await createHistoryWorkbook(orders, { from, to, q, paymentStatus });
        return new NextResponse(new Uint8Array(workbook), {
          headers: {
            "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "content-disposition": 'attachment; filename="bpmc-pos-history.xlsx"',
            "cache-control": "no-store",
          },
        });
      }
      const rows = [
        ["주문번호", "주문자", "상태", "결제상태", "품목", "금액(원)", "접수시각", "제조완료시각", "결제확인자", "결제확인시각", "취소사유"],
        ...orders.map((order) => [
          order.orderNo,
          order.customerName,
          order.status,
          order.paymentStatus,
          order.items.map((item) => `${menuNameWithTemperature(item.menuNameSnapshot, item.temperature)} x ${item.quantity}`).join(" / "),
          order.totalAmount,
          order.createdAt.toISOString(),
          order.completedAt?.toISOString() ?? "",
          order.paymentConfirmation?.confirmedBy.displayName ?? "",
          order.paymentConfirmation?.confirmedAt.toISOString() ?? "",
          order.auditLogs[0]?.reason ?? "",
        ]),
      ];
      const csv = createCsv(rows);
      return new NextResponse(csv, {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": 'attachment; filename="simple-pos-history.csv"',
          "cache-control": "no-store",
        },
      });
    }

    const pageValue = Number(params.get("page") ?? "0");
    if (!Number.isInteger(pageValue) || pageValue < 0 || pageValue > 100_000) {
      throw new HttpError(400, "페이지 번호가 올바르지 않습니다.");
    }
    const completedWhere: Prisma.OrderWhereInput = {
      ...where,
      status: OrderStatus.COMPLETED,
      ...(paymentStatus === "ALL"
        ? { paymentStatus: { in: [PaymentStatus.MANUALLY_CONFIRMED, PaymentStatus.FREE] } }
        : {}),
    };
    const [orders, total, completedCount, confirmedRevenue, soldItems] = await db.$transaction([
      db.order.findMany({
        where,
        orderBy,
        skip: pageValue * historyPageSize,
        take: historyPageSize,
        include: {
          items: true,
          paymentConfirmation: {
            select: {
              confirmedAmount: true,
              confirmedAt: true,
              confirmedBy: { select: { displayName: true } },
            },
          },
          auditLogs: { where: { action: "ORDER_CANCEL" }, select: { reason: true }, take: 1 },
        },
      }),
      db.order.count({ where }),
      db.order.count({ where: completedWhere }),
      db.paymentConfirmation.aggregate({ where: { order: completedWhere }, _sum: { confirmedAmount: true } }),
      db.orderItem.aggregate({ where: { order: completedWhere }, _sum: { quantity: true } }),
    ]);

    return NextResponse.json({
      orders,
      total,
      page: pageValue,
      pageSize: historyPageSize,
      canDelete: user.role === Role.ADMIN,
      totals: {
        completedOrders: completedCount,
        soldQuantity: soldItems._sum.quantity ?? 0,
        confirmedAmount: confirmedRevenue._sum.confirmedAmount ?? 0,
        basis: "완료 주문 기준 · 취소 제외 · 무료 주문 금액 0원",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    const admin = await requireUser([Role.ADMIN]);
    const input = deleteHistoryInput.parse(await readJson(request));
    const orderIds = [...new Set(input.orderIds)];

    await db.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: { ...visibleHistory, id: { in: orderIds } },
        data: { historyDeletedAt: new Date() },
      });
      if (updated.count !== orderIds.length) {
        throw new HttpError(409, "이미 삭제됐거나 이력에 없는 주문이 포함되어 있습니다. 목록을 다시 조회해 주세요.");
      }
      await tx.auditLog.createMany({
        data: orderIds.map((id) => ({
          actorId: admin.id, orderId: id, entityId: id, action: "ORDER_HISTORY_DELETED",
        })),
      });
    });

    return NextResponse.json({ deleted: orderIds.length });
  } catch (error) {
    return errorResponse(error);
  }
}

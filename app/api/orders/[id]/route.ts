import { OrderStatus, Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/http";

import { z } from "zod";
import { pagerNumberInput, versionInput } from "@/lib/validation";

const orderEditInput = versionInput.extend({
  note: z.string().trim().max(500),
  pagerNumber: pagerNumberInput.optional(),
}).strict();

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireUser([Role.ADMIN, Role.ORDER_STAFF, Role.PRODUCTION_STAFF]);
    const { id } = await params;
    const order = await db.order.findFirst({
      where: {
        OR: [{ id }, { orderNo: id }],
        ...(user.role === Role.PRODUCTION_STAFF ? { NOT: { status: "WAITING_PAYMENT" } } : {}),
      },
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
    if (!order) throw new HttpError(404, "주문을 찾을 수 없습니다.");
    return NextResponse.json({ order });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser([Role.ADMIN, Role.ORDER_STAFF]);
    const { version, note, pagerNumber } = orderEditInput.parse(await readJson(request));
    const { id } = await params;

    const order = await db.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: { id, version, status: OrderStatus.PREPARING },
        data: {
          note: note || null,
          ...(pagerNumber !== undefined ? { pagerNumber } : {}),
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) {
        const exists = await tx.order.findUnique({ where: { id }, select: { id: true } });
        if (!exists) throw new HttpError(404, "주문을 찾을 수 없습니다.");
        throw new HttpError(409, "주문이 변경되었거나 제조가 끝났습니다. 목록에서 다시 확인해 주세요.");
      }
      await tx.auditLog.create({
        data: { actorId: user.id, orderId: id, entityId: id, action: pagerNumber !== undefined ? "ORDER_DETAILS_UPDATED" : "ORDER_NOTE_UPDATED" },
      });
      return tx.order.findUniqueOrThrow({
        where: { id },
        select: { id: true, note: true, pagerNumber: true, version: true },
      });
    });
    return NextResponse.json({ order });
  } catch (error) {
    return errorResponse(error);
  }
}

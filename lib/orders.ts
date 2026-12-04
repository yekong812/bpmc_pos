import {
  OrderStatus,
  PaymentStatus,
  Prisma,
  Role,
} from "@prisma/client";
import { db } from "@/lib/db";
import { HttpError } from "@/lib/http";

export type OrderAction = "start" | "complete" | "cancel";

export async function transitionOrder(input: {
  orderId: string;
  version: number;
  action: OrderAction;
  actorId: string;
  role: Role;
  reason?: string;
}) {
  const fromTo: Record<Exclude<OrderAction, "cancel">, { from: OrderStatus; to: OrderStatus }> = {
    start: { from: OrderStatus.QUEUED, to: OrderStatus.PREPARING },
    complete: { from: OrderStatus.PREPARING, to: OrderStatus.COMPLETED },
  };
  if (input.action !== "cancel" && input.role === Role.ORDER_STAFF) {
    throw new HttpError(403, "제조 담당자 권한이 필요합니다.");
  }

  try {
    return await db.$transaction(async (tx) => {
      const current = await tx.order.findUnique({ where: { id: input.orderId } });
      if (!current) throw new HttpError(404, "주문을 찾을 수 없습니다.");
      const cancellation = input.action === "cancel";
      if (cancellation && input.role !== Role.ADMIN && input.role !== Role.ORDER_STAFF) {
        throw new HttpError(403, "주문 담당자 권한이 필요합니다.");
      }
      if (cancellation && input.role !== Role.ADMIN && current.paymentStatus !== PaymentStatus.PENDING) {
        throw new HttpError(403, "결제 확인된 주문은 관리자만 취소할 수 있습니다.");
      }
      const validCancelStatus =
        current.status === OrderStatus.WAITING_PAYMENT ||
        (input.role === Role.ADMIN &&
          (current.status === OrderStatus.QUEUED || current.status === OrderStatus.PREPARING));
      if (cancellation && !validCancelStatus) {
        throw new HttpError(409, "이 상태의 주문은 취소할 수 없습니다.");
      }
      if (cancellation && current.paymentStatus !== PaymentStatus.PENDING && !input.reason?.trim()) {
        throw new HttpError(400, "결제 확인된 주문은 취소 사유를 입력해 주세요.");
      }
      const from =
        input.action === "cancel" ? current.status : fromTo[input.action].from;
      const to =
        input.action === "cancel" ? OrderStatus.CANCELLED : fromTo[input.action].to;
      if (current.version !== input.version || current.status !== from) {
        throw new HttpError(409, "주문이 다른 기기에서 변경되었습니다. 새로고침해 주세요.");
      }
      if (!cancellation && current.paymentStatus === PaymentStatus.PENDING) {
        throw new HttpError(409, "결제 대기 주문은 제조를 처리할 수 없습니다.");
      }
      const closedAt = new Date();
      const updated = await tx.order.updateMany({
        where: { id: input.orderId, version: input.version, status: from },
        data: {
          status: to,
          version: { increment: 1 },
          ...(input.action === "complete" ? { completedAt: closedAt, closedAt } : {}),
          ...(input.action === "cancel" ? { cancelledAt: closedAt, closedAt } : {}),
        },
      });
      if (updated.count !== 1) throw new HttpError(409, "주문이 다른 기기에서 변경되었습니다.");
      await tx.auditLog.create({
        data: {
          actorId: input.actorId,
          action: `ORDER_${input.action.toUpperCase()}`,
          entityId: input.orderId,
          orderId: input.orderId,
          reason: input.reason?.trim() || null,
        },
      });
      return tx.order.findUniqueOrThrow({
        where: { id: input.orderId },
        include: { items: true },
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      throw new HttpError(404, "주문을 찾을 수 없습니다.");
    }
    throw error;
  }
}

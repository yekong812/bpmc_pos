import { OrderStatus, PaymentStatus, Prisma } from "@prisma/client";
import { HttpError } from "@/lib/http";

export async function confirmManualPayment(
  tx: Prisma.TransactionClient,
  input: {
    orderId: string;
    version: number;
    actorId: string;
    payerName?: string;
    note?: string;
  },
) {
  const order = await tx.order.findUnique({ where: { id: input.orderId } });
  if (!order) throw new HttpError(404, "주문을 찾을 수 없습니다.");
  if (order.version !== input.version) throw new HttpError(409, "주문이 다른 기기에서 변경되었습니다. 새로고침해 주세요.");
  if (order.status !== OrderStatus.WAITING_PAYMENT || order.paymentStatus !== PaymentStatus.PENDING) {
    throw new HttpError(409, "결제 대기 중인 주문만 수동 확인할 수 있습니다.");
  }

  const updated = await tx.order.updateMany({
    where: { id: order.id, version: input.version, status: "WAITING_PAYMENT" },
    data: {
      status: OrderStatus.PREPARING,
      paymentStatus: "MANUALLY_CONFIRMED",
      version: { increment: 1 },
    },
  });
  if (updated.count !== 1) throw new HttpError(409, "주문이 다른 기기에서 변경되었습니다.");
  const confirmation = await tx.paymentConfirmation.create({
    data: {
      orderId: order.id,
      method: "MANUAL",
      confirmedAmount: order.totalAmount,
      payerName: input.payerName?.trim() || null,
      note: input.note?.trim() || null,
      confirmedById: input.actorId,
    },
  });
  await tx.auditLog.create({
    data: {
      actorId: input.actorId,
      action: "PAYMENT_MANUALLY_CONFIRMED",
      entityId: order.id,
      orderId: order.id,
    },
  });
  return confirmation;
}

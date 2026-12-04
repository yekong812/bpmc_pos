import { HttpError } from "@/lib/http";

const MAX_ORDER_AMOUNT = 2_147_483_647;

export function calculateOrderAmounts(subtotals: number[]) {
  const total = subtotals.reduce((sum, subtotal) => sum + subtotal, 0);
  if (subtotals.some((subtotal) => !Number.isInteger(subtotal) || subtotal < 0)) {
    throw new HttpError(400, "주문 금액이 올바르지 않습니다.");
  }
  if (total > MAX_ORDER_AMOUNT) {
    throw new HttpError(400, "주문 금액이 너무 큽니다.");
  }
  return total;
}

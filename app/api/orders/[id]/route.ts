import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse, HttpError } from "@/lib/http";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireUser();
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

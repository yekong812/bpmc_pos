import { Prisma, Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/http";
import { confirmManualPayment } from "@/lib/payments/manual";
import { z } from "zod";

const confirmationInput = z.object({
  version: z.number().int().min(1),
  payerName: z.string().trim().max(80).optional(),
  note: z.string().trim().max(500).optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser([Role.ADMIN, Role.ORDER_STAFF]);
    const input = confirmationInput.parse(await readJson(request));
    const { id } = await params;
    const confirmation = await db.$transaction((tx) =>
      confirmManualPayment(tx, {
        orderId: id,
        version: input.version,
        actorId: user.id,
        payerName: input.payerName,
        note: input.note,
      }),
    );
    return NextResponse.json({ confirmation });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "이미 결제 확인이 처리된 주문입니다." }, { status: 409 });
    }
    return errorResponse(error);
  }
}

import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { transitionOrder } from "@/lib/orders";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/http";
import { z } from "zod";

const cancelInput = z.object({
  version: z.number().int().min(1),
  reason: z.string().trim().max(500).optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser([Role.ADMIN, Role.ORDER_STAFF]);
    const input = cancelInput.parse(await readJson(request));
    const { id } = await params;
    const order = await transitionOrder({
      orderId: id,
      version: input.version,
      action: "cancel",
      actorId: user.id,
      role: user.role,
      reason: input.reason,
    });
    return NextResponse.json({ order });
  } catch (error) {
    return errorResponse(error);
  }
}

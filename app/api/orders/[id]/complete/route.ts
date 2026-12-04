import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { transitionOrder } from "@/lib/orders";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/http";
import { versionInput } from "@/lib/validation";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await requireUser([Role.ADMIN, Role.PRODUCTION_STAFF]);
    const input = versionInput.parse(await readJson(request));
    const { id } = await params;
    const order = await transitionOrder({
      orderId: id,
      version: input.version,
      action: "complete",
      actorId: user.id,
      role: user.role,
    });
    return NextResponse.json({ order });
  } catch (error) {
    return errorResponse(error);
  }
}

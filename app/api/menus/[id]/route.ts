import { Prisma, Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/http";
import { menuInput } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    assertSameOrigin(request);
    await requireUser([Role.ADMIN, Role.ORDER_STAFF]);
    const { id } = await params;
    const data = menuInput.partial().parse(await readJson(request));
    if (Object.keys(data).length === 0) throw new HttpError(400, "변경할 내용을 입력해 주세요.");
    const menu = await db.menu.update({
      where: { id, deletedAt: null },
      data: {
        ...data,
        ...(data.description !== undefined ? { description: data.description || null } : {}),
        ...(data.imagePath !== undefined ? { imagePath: data.imagePath || null } : {}),
      },
    });
    return NextResponse.json({ menu });
  } catch (error) {
    return errorResponse(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025"
      ? new HttpError(404, "메뉴를 찾을 수 없습니다.") : error);
  }
}

export async function DELETE(request: Request, { params }: RouteContext) {
  try {
    assertSameOrigin(request);
    await requireUser([Role.ADMIN, Role.ORDER_STAFF]);
    const { id } = await params;
    const menu = await db.menu.update({
      where: { id, deletedAt: null },
      data: { active: false, deletedAt: new Date() },
    });
    return NextResponse.json({ menu });
  } catch (error) {
    return errorResponse(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025"
      ? new HttpError(404, "메뉴를 찾을 수 없습니다.") : error);
  }
}

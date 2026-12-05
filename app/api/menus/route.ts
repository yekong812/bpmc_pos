import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/http";
import { menuInput } from "@/lib/validation";

export async function GET() {
  try {
    const user = await requireUser();
    const menus = await db.menu.findMany({
      where: { deletedAt: null, ...(user.role === Role.USER ? { active: true } : {}) },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    return NextResponse.json({ menus });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireUser([Role.ADMIN, Role.ORDER_STAFF]);
    const data = menuInput.extend({ price: menuInput.shape.price.default(0) }).parse(await readJson(request));
    const menu = await db.menu.create({
      data: {
        ...data,
        description: data.description || null,
        imagePath: data.imagePath || null,
      },
    });
    return NextResponse.json({ menu }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

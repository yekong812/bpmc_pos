import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { assertSameOrigin, errorResponse, HttpError, readFormData } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireUser([Role.ADMIN, Role.ORDER_STAFF]);
    const formData = await readFormData(request, 5 * 1024 * 1024 + 64 * 1024);
    const file = formData.get("file");
    if (!(file instanceof File)) throw new HttpError(400, "이미지 파일을 선택해 주세요.");
    if (file.size === 0 || file.size > 5 * 1024 * 1024) {
      throw new HttpError(400, "이미지는 5MB 이하로 업로드해 주세요.");
    }
    let image: Buffer;
    try {
      const decoder = sharp(Buffer.from(await file.arrayBuffer()), {
        limitInputPixels: 24_000_000,
        failOn: "warning",
      });
      const { format } = await decoder.metadata();
      if (format !== "jpeg" && format !== "png" && format !== "webp") {
        throw new Error("Unsupported image format");
      }
      image = await decoder.rotate().resize({
        width: 1600, height: 1600, fit: "inside", withoutEnlargement: true,
      }).webp({ quality: 85 }).toBuffer();
    } catch {
      throw new HttpError(400, "정상적인 JPEG, PNG, WebP 이미지를 선택해 주세요.");
    }
    const directory = resolve(process.env.STORAGE_DIR || "./storage", "uploads");
    await mkdir(directory, { recursive: true });
    const filename = `${randomUUID()}.webp`;
    await writeFile(join(directory, filename), image, { flag: "wx" });
    return NextResponse.json({ imagePath: `/uploads/${filename}` }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

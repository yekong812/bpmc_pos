import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const imageTypes = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ filename: string }> },
) {
  const { filename } = await params;
  const match = /^([0-9a-f-]{36})\.(jpg|png|webp)$/i.exec(filename);
  if (!match) return new NextResponse(null, { status: 404 });
  try {
    const directory = resolve(process.env.STORAGE_DIR || "./storage", "uploads");
    const image = await readFile(resolve(directory, filename));
    return new NextResponse(image, {
      headers: {
        "content-type": imageTypes[match[2] as keyof typeof imageTypes],
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return new NextResponse(null, { status: 404 });
    }
    console.error("Could not read uploaded image:", error);
    return new NextResponse(null, { status: 500 });
  }
}

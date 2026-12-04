import { compare } from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/http";

const credentialsSchema = z.object({
  username: z.string().trim().min(1).max(80),
  password: z.string().min(1).max(256).refine((value) => Buffer.byteLength(value) <= 72),
});
const attempts = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;

export async function POST(request: Request) {
  try {
    const origin = assertSameOrigin(request);
    const body = credentialsSchema.parse(await readJson(request));
    const key = body.username;
    const now = Date.now();
    if (attempts.size > 1000) {
      for (const [key, value] of attempts) {
        if (value.resetAt <= now) attempts.delete(key);
      }
      while (attempts.size >= 10_000) {
        const oldest = attempts.keys().next().value;
        if (!oldest) break;
        attempts.delete(oldest);
      }
    }
    const attempt = attempts.get(key);
    if (attempt && attempt.resetAt > now && attempt.count >= MAX_ATTEMPTS) {
      throw new HttpError(429, "로그인 시도가 많습니다. 잠시 후 다시 시도해 주세요.");
    }

    attempts.set(key, !attempt || attempt.resetAt <= now
      ? { count: 1, resetAt: now + WINDOW_MS }
      : { ...attempt, count: attempt.count + 1 });
    const user = await db.user.findUnique({
      where: { username: body.username },
    });
    const valid = user?.active && (await compare(body.password, user.passwordHash));
    if (!valid || !user) {
      throw new HttpError(401, "아이디 또는 비밀번호를 확인해 주세요.");
    }
    attempts.delete(key);
    await createSession(user.id, origin);
    return NextResponse.json({
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

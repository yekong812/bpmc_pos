import { NextResponse } from "next/server";
import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export function errorResponse(error: unknown) {
  if (error instanceof HttpError) {
    return NextResponse.json(
      { error: error.message, ...error.details },
      { status: error.status },
    );
  }
  if (error instanceof ZodError) {
    return NextResponse.json(
      { error: "입력값을 확인해 주세요.", details: error.issues },
      { status: 400 },
    );
  }
  console.error("API request failed", {
    name: error instanceof Error ? error.name : typeof error,
    code: error instanceof Error && "code" in error ? error.code : undefined,
  });
  return NextResponse.json({ error: "요청을 처리하지 못했습니다." }, { status: 500 });
}

export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  try {
    const allowed = [process.env.APP_URL || request.url, process.env.APP_ADDITIONAL_ORIGIN];
    if (!origin || !allowed.some((value) => value && new URL(value).origin === origin)) {
      throw new HttpError(403, "접속 주소가 서버 설정과 일치하지 않습니다.");
    }
    return origin;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(403, "요청 출처를 확인할 수 없습니다.");
  }
}

async function readLimitedBody(request: Request, limit: number) {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new HttpError(413, "요청 크기가 너무 큽니다.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function readJson(request: Request) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 64 * 1024) throw new HttpError(413, "요청 크기가 너무 큽니다.");
  try {
    const body = await readLimitedBody(request, 64 * 1024);
    return JSON.parse(new TextDecoder().decode(body));
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "올바른 JSON 요청이 아닙니다.");
  }
}

export async function readFormData(request: Request, maximumSize: number) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > maximumSize) throw new HttpError(413, "요청 크기가 너무 큽니다.");
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data;")) {
    throw new HttpError(400, "올바른 이미지 업로드 요청이 아닙니다.");
  }
  const bytes = await readLimitedBody(request, maximumSize);
  const body = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(body).set(bytes);
  const boundedRequest = new Request(request.url, {
    method: "POST",
    headers: request.headers,
    body,
  });
  try {
    return await boundedRequest.formData();
  } catch {
    throw new HttpError(400, "올바른 이미지 업로드 요청이 아닙니다.");
  }
}

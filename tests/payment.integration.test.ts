import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { HttpError } from "../lib/http";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("manual payment and order state transitions are atomic and version-checked", async (t) => {
  const temporaryDirectory = await mkdtemp(resolve(tmpdir(), "simple-pos-test-"));
  process.env.DATABASE_URL = `file:${relative(resolve(root, "prisma"), resolve(temporaryDirectory, "test.db"))}`;
  const migration = spawnSync(
    "npx",
    ["prisma", "db", "push", "--schema", "prisma/schema.prisma", "--skip-generate"],
    { cwd: root, env: process.env, encoding: "utf8" },
  );
  assert.equal(
    migration.status,
    0,
    `Could not prepare integration database:\n${migration.stdout}\n${migration.stderr}`,
  );
  const { db } = await import("../lib/db");
  const { confirmManualPayment } = await import("../lib/payments/manual");
  const { transitionOrder } = await import("../lib/orders");
  t.after(async () => {
    await db.$disconnect();
    await rm(temporaryDirectory, { recursive: true, force: true });
  });

  const admin = await db.user.create({
    data: {
      username: "admin-test",
      displayName: "관리자",
      passwordHash: "unused",
      role: "ADMIN",
    },
  });
  const orderStaff = await db.user.create({
    data: {
      username: "staff-test",
      displayName: "주문 담당",
      passwordHash: "unused",
      role: "ORDER_STAFF",
    },
  });
  const productionStaff = await db.user.create({
    data: {
      username: "production-test",
      displayName: "제조 담당",
      passwordHash: "unused",
      role: "PRODUCTION_STAFF",
    },
  });
  const menu = await db.menu.create({ data: { name: "통합 테스트 메뉴", price: 2500 } });

  const paidOrder = await db.order.create({
    data: {
      orderNo: "POS-TEST-PAID",
      customerName: "테스트 손님",
      totalAmount: 5000,
      status: "WAITING_PAYMENT",
      paymentStatus: "PENDING",
      createdById: orderStaff.id,
      idempotencyKey: "integration-paid-order",
      requestHash: "paid-hash",
      items: {
        create: [{
          menuId: menu.id,
          menuNameSnapshot: menu.name,
          unitPrice: menu.price,
          quantity: 2,
          subtotal: 5000,
        }],
      },
    },
  });

  await db.$transaction((tx) =>
    confirmManualPayment(tx, {
      orderId: paidOrder.id,
      version: 1,
      actorId: orderStaff.id,
      payerName: "입금자",
      note: "앱에서 직접 확인",
    }),
  );
  const confirmed = await db.order.findUniqueOrThrow({
    where: { id: paidOrder.id },
    include: { paymentConfirmation: true },
  });
  assert.equal(confirmed.status, "QUEUED");
  assert.equal(confirmed.paymentStatus, "MANUALLY_CONFIRMED");
  assert.equal(confirmed.version, 2);
  assert.equal(confirmed.paymentConfirmation?.confirmedAmount, 5000);
  assert.equal(confirmed.paymentConfirmation?.confirmedById, orderStaff.id);
  assert.equal(confirmed.paymentConfirmation?.method, "MANUAL");
  await assert.rejects(
    db.$transaction((tx) =>
      confirmManualPayment(tx, {
        orderId: paidOrder.id,
        version: 1,
        actorId: orderStaff.id,
      }),
    ),
    (error: unknown) => error instanceof HttpError && error.status === 409,
  );
  assert.equal(await db.paymentConfirmation.count({ where: { orderId: paidOrder.id } }), 1);
  assert.equal(await db.auditLog.count({ where: { orderId: paidOrder.id } }), 1);

  const unpaid = await db.order.create({
    data: {
      orderNo: "POS-TEST-UNPAID",
      customerName: "미결제",
      totalAmount: 5000,
      status: "QUEUED",
      paymentStatus: "PENDING",
      createdById: orderStaff.id,
      idempotencyKey: "integration-unpaid-manufacture",
      requestHash: "unpaid-hash",
    },
  });
  await assert.rejects(
    transitionOrder({
      orderId: unpaid.id,
      version: 1,
      action: "start",
      actorId: productionStaff.id,
      role: productionStaff.role,
    }),
    (error: unknown) => error instanceof HttpError && error.status === 409,
  );

  const freeOrder = await db.order.create({
    data: {
      orderNo: "POS-TEST-FREE",
      customerName: "무료 주문",
      totalAmount: 0,
      status: "QUEUED",
      paymentStatus: "FREE",
      createdById: orderStaff.id,
      idempotencyKey: "integration-free-order",
      requestHash: "free-hash",
    },
  });
  const preparing = await transitionOrder({
    orderId: freeOrder.id,
    version: 1,
    action: "start",
    actorId: productionStaff.id,
    role: productionStaff.role,
  });
  assert.equal(preparing.status, "PREPARING");
  await assert.rejects(
    transitionOrder({
      orderId: freeOrder.id,
      version: 1,
      action: "complete",
      actorId: productionStaff.id,
      role: productionStaff.role,
    }),
    (error: unknown) => error instanceof HttpError && error.status === 409,
  );
  const completed = await transitionOrder({
    orderId: freeOrder.id,
    version: 2,
    action: "complete",
    actorId: productionStaff.id,
    role: productionStaff.role,
  });
  assert.equal(completed.status, "COMPLETED");
  assert.ok(completed.completedAt);

  await assert.rejects(
    transitionOrder({
      orderId: paidOrder.id,
      version: 2,
      action: "cancel",
      actorId: orderStaff.id,
      role: orderStaff.role,
      reason: "담당자 취소 시도",
    }),
    (error: unknown) => error instanceof HttpError && error.status === 403,
  );
  const cancelled = await transitionOrder({
    orderId: paidOrder.id,
    version: 2,
    action: "cancel",
    actorId: admin.id,
    role: admin.role,
    reason: "관리자 정정",
  });
  assert.equal(cancelled.status, "CANCELLED");
  assert.equal(
    (await db.auditLog.findFirst({ where: { orderId: paidOrder.id, action: "ORDER_CANCEL" } }))?.reason,
    "관리자 정정",
  );
});

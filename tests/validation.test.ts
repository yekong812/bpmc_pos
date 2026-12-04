import assert from "node:assert/strict";
import test from "node:test";
import { createCsv, escapeCsvCell } from "../lib/csv";
import { kstDayRange } from "../lib/dates";
import { assertSameOrigin, HttpError, readJson } from "../lib/http";
import { menuInput, orderInput } from "../lib/validation";

test("menu validation permits free menus and trims required names", () => {
  const parsed = menuInput.parse({ name: "  아메리카노 ", price: 0 });
  assert.equal(parsed.name, "아메리카노");
  assert.equal(parsed.price, 0);
});

test("menu validation rejects negative prices and invalid image paths", () => {
  assert.equal(menuInput.safeParse({ name: "테스트", price: -1 }).success, false);
  assert.equal(
    menuInput.safeParse({
      name: "테스트",
      price: 1000,
      imagePath: "https://example.com/image.jpg",
    }).success,
    false,
  );
});

test("order validation requires positive integer quantities and an idempotency key", () => {
  const base = {
    items: [{ menuId: "menu-1", quantity: 1 }],
    customerName: "손님",
    pagerNumber: "1",
    idempotencyKey: "client-request-123",
  };
  assert.equal(orderInput.safeParse(base).success, true);
  assert.equal(
    orderInput.safeParse({ ...base, items: [{ menuId: "menu-1", quantity: 0 }] }).success,
    false,
  );
  assert.equal(orderInput.safeParse({ ...base, idempotencyKey: "short" }).success, false);
});

test("Korea day boundaries are validated and converted consistently", () => {
  const { start, end } = kstDayRange("2026-12-04");
  assert.equal(start.toISOString(), "2026-12-03T15:00:00.000Z");
  assert.equal(end.toISOString(), "2026-12-04T15:00:00.000Z");
  assert.throws(() => kstDayRange("2026-02-31"), /존재하지 않는 날짜/);
});

test("CSV cells quote delimiters and neutralize spreadsheet formulas", () => {
  assert.equal(escapeCsvCell('=HYPERLINK("https://example.com")'), '"\'=HYPERLINK(""https://example.com"")"');
  assert.equal(escapeCsvCell("주문, 손님"), '"주문, 손님"');
  assert.match(createCsv([["주문자"], ["@SUM(1,1)"]]), /^\uFEFF"주문자"\r\n"'@SUM\(1,1\)"$/);
});

test("mutation origin checks reject cross-scheme and malformed origins", () => {
  const valid = new Request("https://pos.example/api", {
    method: "POST",
    headers: { origin: "https://pos.example" },
  });
  assert.doesNotThrow(() => assertSameOrigin(valid));
  const crossScheme = new Request("https://pos.example/api", {
    method: "POST",
    headers: { origin: "http://pos.example" },
  });
  assert.throws(() => assertSameOrigin(crossScheme), (error) => error instanceof HttpError && error.status === 403);
  const malformed = new Request("https://pos.example/api", {
    method: "POST",
    headers: { origin: "null" },
  });
  assert.throws(() => assertSameOrigin(malformed), (error) => error instanceof HttpError && error.status === 403);
});

test("JSON request parsing enforces a streaming size limit", async () => {
  const invalid = new Request("http://pos.example/api", { method: "POST", body: "{" });
  await assert.rejects(readJson(invalid), (error) => error instanceof HttpError && error.status === 400);
  const tooLarge = new Request("http://pos.example/api", { method: "POST", body: "x".repeat(65 * 1024) });
  await assert.rejects(readJson(tooLarge), (error) => error instanceof HttpError && error.status === 413);
});

test("order totals stay within the Prisma Int range", async () => {
  const { calculateOrderAmounts } = await import("../lib/order-amounts");
  assert.equal(calculateOrderAmounts([0]), 0);
  assert.equal(calculateOrderAmounts([2_000_000_000, 147_483_647]), 2_147_483_647);
  assert.throws(() => calculateOrderAmounts([2_000_000_000, 147_483_648]), /너무 큽니다/);
  assert.throws(() => calculateOrderAmounts([-1, 10]), /올바르지 않습니다/);
  assert.throws(() => calculateOrderAmounts([1.5]), /올바르지 않습니다/);
});

test("pager number requires text and preserves leading zeroes", () => {
  const input = {
    items: [{ menuId: "menu", quantity: 1 }],
    customerName: "테스트",
    idempotencyKey: "pager-number-test",
  };
  assert.equal(orderInput.safeParse(input).success, false);
  assert.equal(orderInput.safeParse({ ...input, pagerNumber: "" }).success, false);
  assert.equal(orderInput.parse({ ...input, pagerNumber: "007" }).pagerNumber, "007");
  assert.equal(orderInput.parse({ ...input, pagerNumber: " A-07 " }).pagerNumber, "A-07");
  assert.equal(orderInput.safeParse({ ...input, pagerNumber: "   " }).success, false);
  assert.equal(orderInput.safeParse({ ...input, pagerNumber: "A".repeat(21) }).success, false);
});

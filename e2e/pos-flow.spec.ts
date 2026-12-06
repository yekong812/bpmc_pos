import { expect, test } from "@playwright/test";
import ExcelJS from "exceljs";

const origin = "http://127.0.0.1:3100";

async function login(page: import("@playwright/test").Page, username: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("아이디").fill(username);
  await page.getByLabel("비밀번호").fill(password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page).toHaveURL(/\/orders\/new$/);
}

async function logout(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "로그아웃", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
}

async function submitOrder(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "주문 등록" }).click();
  await page.getByRole("dialog", { name: "주문하시겠습니까?" })
    .getByRole("button", { name: "확인" }).click();
}

test("manual order payment, role restrictions, production and history work end to end", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "BPMC POS" })).toBeVisible();
  await login(page, "e2e-admin", "E2E-Admin-Password-42!");

  await page.getByRole("link", { name: "메뉴 관리" }).click();
  await page.getByRole("button", { name: "메뉴 추가" }).click();
  await page.getByLabel(/메뉴명/).fill("E2E 테스트 라떼");
  await page.getByLabel(/가격/).fill("3500");
  await page.getByRole("button", { name: "저장" }).click();
  await expect(page.getByText("E2E 테스트 라떼", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "주문 접수" }).click();
  await expect(page.getByRole("button", { name: /E2E 테스트 라떼/ })).toBeVisible();
  const menuResponse = await page.request.get(`${origin}/api/menus`);
  const { menus } = await menuResponse.json();
  const menu = menus.find((item: { name: string }) => item.name === "E2E 테스트 라떼");
  expect(menu).toBeTruthy();

  const priceUpdate = await page.request.patch(`${origin}/api/menus/${menu.id}`, {
    headers: { Origin: origin },
    data: { price: 4000 },
  });
  expect(priceUpdate.ok()).toBeTruthy();
  await page.getByRole("button", { name: /E2E 테스트 라떼/ }).click();
  await page.getByLabel(/주문자명/).fill("=formula-test");
  await page.getByLabel(/진동벨 번호/).fill("007");
  await submitOrder(page);
  await expect(page.getByText(/메뉴 가격이 변경되어 최신 가격으로 갱신했습니다/)).toBeVisible();
  await expect(page.getByText("4,000원").first()).toBeVisible();
  await submitOrder(page);
  await expect(page.getByRole("status")).toContainText(/POS\d{6}-[A-F0-9]{6}/);
  const orderNumber = (await page.getByRole("status").innerText()).match(/POS\d{6}-[A-F0-9]{6}/)?.[0];
  expect(orderNumber).toBeTruthy();

  const pendingResponse = await page.request.get(`${origin}/api/orders?status=WAITING_PAYMENT`);
  const pendingResult = await pendingResponse.json();
  const order = pendingResult.orders.find((item: { orderNo: string }) => item.orderNo === orderNumber);
  expect(order).toBeTruthy();
  expect(order.totalAmount).toBe(4000);
  expect(order.pagerNumber).toBe("007");
  expect(order.items[0].menuNameSnapshot).toBe("E2E 테스트 라떼");

  await logout(page);
  await login(page, "e2e-production", "E2E-Production-Password-42!");
  const forbiddenPayment = await page.request.post(`${origin}/api/orders/${order.id}/confirm-payment`, {
    headers: { Origin: origin },
    data: { version: order.version, payerName: "입금자", note: "민감 확인 메모" },
  });
  expect(forbiddenPayment.status()).toBe(403);
  await expect(page.getByRole("link", { name: "주문 접수" })).toHaveCount(0);

  await logout(page);
  await login(page, "e2e-orders", "E2E-Order-Password-42!");
  await page.getByRole("button", { name: "입금 확인" }).click();
  const confirmation = page.getByRole("dialog");
  await expect(confirmation).toContainText(orderNumber!);
  await expect(confirmation).toContainText("4,000원");
  await confirmation.getByLabel(/실제 입금자명/).fill("입금 확인 테스트");
  await confirmation.getByLabel(/확인 메모/).fill("외부 은행 앱에서 확인");
  await confirmation.getByRole("button", { name: "입금 확인 완료" }).click();
  await expect(page.getByRole("status")).toContainText("수동 확인 완료");
  await page.getByRole("link", { name: "현재 주문" }).click();
  await page.getByRole("button", { name: "수정", exact: true }).click();
  const noteDialog = page.getByRole("dialog", { name: "주문 수정" });
  await expect(noteDialog.getByLabel("진동벨 번호")).toHaveValue("007");
  await noteDialog.getByLabel("진동벨 번호").fill("A-007");
  await noteDialog.getByLabel("요청사항").fill("얼음 적게");
  await noteDialog.getByRole("button", { name: "저장" }).click();
  await expect(page.getByText("요청: 얼음 적게", { exact: true })).toBeVisible();
  const invalidEdit = await page.request.patch(`${origin}/api/orders/${order.id}`, {
    headers: { Origin: origin },
    data: { version: order.version + 2, note: "변경 시도", items: [{ quantity: 2 }] },
  });
  expect(invalidEdit.status()).toBe(400);
  const staleEdit = await page.request.patch(`${origin}/api/orders/${order.id}`, {
    headers: { Origin: origin },
    data: { version: order.version + 1, note: "이전 버전" },
  });
  expect(staleEdit.status()).toBe(409);

  await logout(page);
  await login(page, "e2e-production", "E2E-Production-Password-42!");
  await page.getByRole("link", { name: "현재 주문" }).click();
  await expect(page.getByText("=formula-test", { exact: true })).toBeVisible();
  const currentResponse = await page.request.get(`${origin}/api/orders?status=CURRENT`);
  const currentResult = await currentResponse.json();
  const currentOrder = currentResult.orders.find((item: { orderNo: string }) => item.orderNo === orderNumber);
  expect(currentOrder.paymentConfirmation).toBeUndefined();
  await expect(page.getByText("진동벨 A-007", { exact: true })).toBeVisible();
  expect(currentOrder.status).toBe("PREPARING");
  expect(currentOrder.items[0].quantity).toBe(1);
  expect(currentOrder.note).toBe("얼음 적게");
  await expect(page.getByRole("heading", { name: "제조 대기" })).toHaveCount(0);
  const completeButton = page.getByRole("button", { name: "제조 완료" });
  await completeButton.click();
  const completion = page.getByRole("dialog", { name: "제조를 완료할까요?" });
  await expect(completion).toContainText("=formula-test");
  await expect(completion).toContainText("진동벨 A-007");
  await completion.getByRole("button", { name: "돌아가기" }).click();
  await expect(completion).toBeHidden();
  await expect(page.getByRole("heading", { name: "=formula-test", exact: true })).toBeVisible();
  await completeButton.click();
  await completion.getByRole("button", { name: "제조 완료" }).click();
  await expect(completion).toBeHidden();
  await expect(page.getByText("=formula-test", { exact: true })).toHaveCount(0);

  await page.getByRole("link", { name: "주문 History" }).click();
  await expect(page.getByText("=formula-test", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /상세 보기/ }).first().click();
  await expect(page.getByRole("dialog")).toContainText("수동 결제 확인");
  const historyResponse = await page.request.get(`${origin}/api/history?q=formula-test`);
  const historyResult = await historyResponse.json();
  const historyOrder = historyResult.orders.find((item: { orderNo: string }) => item.orderNo === orderNumber);
  expect(historyOrder.status).toBe("COMPLETED");
  expect(historyOrder.pagerNumber).toBe("A-007");
  expect(historyOrder.paymentConfirmation.payerName).toBeUndefined();
  expect(historyOrder.paymentConfirmation.note).toBeUndefined();
  expect(historyResult.totals.confirmedAmount).toBe(4000);
  await page.getByRole("dialog").getByRole("button", { name: "닫기", exact: true }).last().click();
  await page.getByLabel("주문자명 / 주문번호").fill("formula-test");
  await page.getByRole("button", { name: "조회", exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /엑셀 다운로드/ }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile((await download.path())!);
  const sheet = workbook.getWorksheet("주문 이력")!;
  expect(sheet.rowCount).toBe(5);
  expect(sheet.getCell("A5").value).toBe("=formula-test");
  expect(sheet.getCell("B5").value).toBe("A-007");
  expect(sheet.getCell("D5").value).toBe(4000);
  expect(sheet.views[0].state).toBe("frozen");
  const outsidePeriod = await page.request.get("/api/history?format=xlsx&from=2000-01-01&to=2000-01-01&q=formula-test");
  expect(outsidePeriod.status()).toBe(200);
  await workbook.xlsx.load(Uint8Array.from(await outsidePeriod.body()).buffer);
  expect(workbook.getWorksheet("주문 이력")!.rowCount).toBe(4);

  const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(horizontalOverflow).toBe(false);
});

test("zero-won orders skip payment confirmation and enter production immediately", async ({ page }) => {
  await login(page, "e2e-admin", "E2E-Admin-Password-42!");
  await page.getByRole("link", { name: "메뉴 관리" }).click();
  await page.getByRole("button", { name: "메뉴 추가" }).click();
  await page.getByLabel(/메뉴명/).fill("E2E 무료 메뉴");
  await page.getByLabel(/가격/).fill("0");
  await page.getByRole("button", { name: "저장" }).click();

  await page.getByRole("link", { name: "주문 접수" }).click();
  await page.getByRole("button", { name: /E2E 무료 메뉴/ }).click();
  await page.getByLabel(/주문자명/).fill("무료 주문 테스트");
  await expect(page.getByRole("button", { name: "주문 등록" })).toBeDisabled();
  await page.getByLabel(/진동벨 번호/).fill("008");
  await submitOrder(page);
  await expect(page.getByRole("status")).toContainText("무료 주문이 제조 중으로 등록");
  const currentResponse = await page.request.get(`${origin}/api/orders?status=CURRENT`);
  const currentResult = await currentResponse.json();
  const freeOrder = currentResult.orders.find((item: { customerName: string }) => item.customerName === "무료 주문 테스트");
  expect(freeOrder.paymentStatus).toBe("FREE");
  expect(freeOrder.status).toBe("PREPARING");
  expect(freeOrder.totalAmount).toBe(0);
  expect(freeOrder.pagerNumber).toBe("008");
});

test("concurrent submissions and payment confirmations preserve one order and one charge", async ({ page }) => {
  await login(page, "e2e-admin", "E2E-Admin-Password-42!");
  const headers = { Origin: origin };
  const created = await page.request.post("/api/menus", {
    headers, data: { name: "동시 요청 메뉴", price: 100_000_000 },
  });
  expect(created.status()).toBe(201);
  const { menu } = await created.json();
  const data = {
    customerName: "동시 요청 검증",
    pagerNumber: "9",
    idempotencyKey: "concurrent-order-regression-001",
    items: [{ menuId: menu.id, quantity: 1 }],
  };
  const create = () => page.request.post("/api/orders", { headers, data });
  const tooLarge = await page.request.post("/api/orders", {
    headers,
    data: { ...data, items: [{ menuId: menu.id, quantity: 22 }] },
  });
  expect(tooLarge.status()).toBe(400);
  const submissions = await Promise.all([create(), create()]);
  expect(submissions.map((response) => response.status()).sort()).toEqual([200, 201]);
  const [{ order }, { order: replay }] = await Promise.all(submissions.map((response) => response.json()));
  expect(replay.id).toBe(order.id);
  expect(order.totalAmount).toBe(100_000_000);
  const history = await page.request.get("/api/history?q=동시%20요청%20검증");
  expect((await history.json()).orders).toEqual([]);
  const wrongOrigin = await page.request.post(`/api/orders/${order.id}/confirm-payment`, {
    headers: { Origin: "https://example.invalid" }, data: { version: order.version },
  });
  expect(wrongOrigin.status()).toBe(403);
  const confirm = () => page.request.post(`/api/orders/${order.id}/confirm-payment`, {
    headers, data: { version: order.version, confirmedAmount: 1 },
  });
  const confirmations = await Promise.all([confirm(), confirm()]);
  expect(confirmations.map((response) => response.status()).sort()).toEqual([200, 409]);
  const detail = await page.request.get(`/api/orders/${order.id}`);
  expect((await detail.json()).order.paymentConfirmation.confirmedAmount).toBe(100_000_000);
});

test("POS screens fit the laptop and landscape tablet and serve normalized uploads", async ({ page }) => {
  await login(page, "e2e-admin", "E2E-Admin-Password-42!");
  const { default: sharp } = await import("sharp");
  const buffer = await sharp({
    create: { width: 16, height: 16, channels: 3, background: "#18794e" },
  }).png().toBuffer();
  const upload = await page.request.post("/api/uploads", {
    headers: { Origin: origin },
    multipart: { file: { name: "menu.png", mimeType: "image/png", buffer } },
  });
  expect(upload.status()).toBe(201);
  const { imagePath } = await upload.json();
  const image = await page.request.get(imagePath);
  expect(image.headers()["content-type"]).toBe("image/webp");
  expect((await sharp(await image.body()).metadata()).format).toBe("webp");
  for (const viewport of [{ width: 1366, height: 768 }, { width: 1024, height: 768 }]) {
    await page.setViewportSize(viewport);
    for (const [path, name] of [
      ["/orders/new", "주문 접수"], ["/orders/current", "현재 주문"],
      ["/menus", "메뉴 관리"], ["/history", "주문 History"],
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    }
  }
});

test("second browser observes new orders and resumes polling after reconnecting", async ({ page, browser }) => {
  await login(page, "e2e-admin", "E2E-Admin-Password-42!");
  const second = await browser.newContext();
  try {
    const observer = await second.newPage();
    await login(observer, "e2e-production", "E2E-Production-Password-42!");
    await observer.getByRole("link", { name: "현재 주문" }).click();
    await expect(observer.getByText(/마지막 갱신/)).toBeVisible();
    const headers = { Origin: origin };
    const menuResponse = await page.request.post("/api/menus", {
      headers, data: { name: "동기화 무료 메뉴" },
    });
    expect(menuResponse.status()).toBe(201);
    const { menu } = await menuResponse.json();
    expect(menu.price).toBe(0);
    const orderResponse = await page.request.post("/api/orders", {
      headers,
      data: {
        customerName: "다른 기기 동기화",
        pagerNumber: "10",
        idempotencyKey: "second-browser-polling-order",
        items: [{ menuId: menu.id, quantity: 1 }],
      },
    });
    expect(orderResponse.status()).toBe(201);
    const { order } = await orderResponse.json();
    await expect(observer.getByRole("heading", { name: order.customerName, exact: true })).toBeVisible({ timeout: 5000 });

    const connectionAlert = observer.getByRole("main").getByRole("alert");
    await second.setOffline(true);
    await expect(connectionAlert.getByRole("button", { name: "다시 시도" })).toBeVisible({ timeout: 5000 });
    await expect(observer.getByRole("heading", { name: order.customerName, exact: true })).toBeVisible();
    await second.setOffline(false);
    await expect(connectionAlert).toHaveCount(0, { timeout: 5000 });
  } finally {
    await second.close();
  }
});

test("history and CSV sort across completed and cancelled orders by processing time", async ({ page }) => {
  await login(page, "e2e-admin", "E2E-Admin-Password-42!");
  const headers = { Origin: origin };
  const menuResponse = await page.request.post("/api/menus", { headers, data: { name: "이력 정렬 메뉴" } });
  expect(menuResponse.status()).toBe(201);
  const { menu } = await menuResponse.json();

  const createOrder = async (sequence: number) => {
    const response = await page.request.post("/api/orders", {
      headers,
      data: {
        customerName: `처리순서검증 ${sequence}`,
        pagerNumber: String(sequence),
        idempotencyKey: `e2e-history-processing-order-${sequence}`,
        items: [{ menuId: menu.id, quantity: 1 }],
      },
    });
    expect(response.status()).toBe(201);
    return (await response.json()).order;
  };
  const first = await createOrder(1);
  const second = await createOrder(2);
  const completed = await page.request.post(`/api/orders/${second.id}/complete`, {
    headers, data: { version: second.version },
  });
  expect(completed.status()).toBe(200);
  const cancelled = await page.request.post(`/api/orders/${first.id}/cancel`, {
    headers, data: { version: first.version, reason: "처리순서검증" },
  });
  expect(cancelled.status()).toBe(200);

  const query = new URLSearchParams({ q: "처리순서검증" });
  const history = await page.request.get(`/api/history?${query}`);
  expect(history.status()).toBe(200);
  const { orders } = await history.json();
  expect(orders.map((order: { id: string }) => order.id)).toEqual([first.id, second.id]);
  expect(orders[0].closedAt).toBe(orders[0].cancelledAt);
  expect(orders[1].closedAt).toBe(orders[1].completedAt);

  const csv = await page.request.get(`/api/history?${query}&format=csv`);
  expect(csv.status()).toBe(200);
  const [, firstRow, secondRow] = (await csv.text()).split("\r\n");
  expect(firstRow).toContain(first.orderNo);
  expect(secondRow).toContain(second.orderNo);
});

test("temperature-enabled menus require a selection and preserve Hot and Ice as separate items", async ({ page }) => {
  await login(page, "e2e-admin", "E2E-Admin-Password-42!");
  await page.getByRole("link", { name: "메뉴 관리" }).click();
  await page.getByRole("button", { name: "메뉴 추가" }).click();
  await page.getByLabel(/메뉴명/).fill("온도 선택 라테");
  await page.getByLabel("주문 시 Hot / Ice 선택 받기").check();
  await page.getByRole("button", { name: "저장" }).click();
  await expect(page.getByRole("heading", { name: "온도 선택 라테" })).toBeVisible();

  const headers = { Origin: origin };
  const { menus } = await (await page.request.get("/api/menus")).json();
  const menu = menus.find((entry: { name: string }) => entry.name === "온도 선택 라테");
  const missing = await page.request.post("/api/orders", {
    headers,
    data: { customerName: "온도 누락", pagerNumber: "H1", idempotencyKey: "missing-temperature-e2e", items: [{ menuId: menu.id, quantity: 1 }] },
  });
  expect(missing.status()).toBe(409);

  await page.getByRole("link", { name: "주문 접수" }).click();
  const menuButton = page.getByRole("button", { name: "온도 선택 라테 Hot / Ice 0원", exact: true });
  const selection = page.getByRole("dialog", { name: "Hot / Ice 선택" });
  await menuButton.click();
  await selection.getByRole("button", { name: "Hot", exact: true }).click();
  await menuButton.click();
  await selection.getByRole("button", { name: "Ice", exact: true }).click();
  await page.getByRole("button", { name: "온도 선택 라테 (Hot) 수량 늘리기" }).click();
  await page.getByLabel(/주문자명/).fill("온도 옵션 주문");
  await page.getByLabel(/진동벨 번호/).fill("H1");
  await submitOrder(page);
  await expect(page.getByRole("status")).toContainText("온도 옵션 주문");
  await page.getByRole("link", { name: "현재 주문" }).click();
  const card = page.locator("article").filter({ hasText: "온도 옵션 주문" });
  await expect(card).toContainText("온도 선택 라테 (Hot)");
  await expect(card).toContainText("온도 선택 라테 (Ice)");
  const { orders } = await (await page.request.get("/api/orders?status=CURRENT")).json();
  const order = orders.find((entry: { customerName: string }) => entry.customerName === "온도 옵션 주문");
  expect(order.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ temperature: "HOT", quantity: 2 }),
    expect.objectContaining({ temperature: "ICE", quantity: 1 }),
  ]));
  expect(order.items).toHaveLength(2);
  const completed = await page.request.post(`/api/orders/${order.id}/complete`, {
    headers, data: { version: order.version },
  });
  expect(completed.status()).toBe(200);
  const csv = await page.request.get(`/api/history?${new URLSearchParams({ q: "온도 옵션 주문", format: "csv" })}`);
  expect(csv.status()).toBe(200);
  const exported = await csv.text();
  expect(exported).toContain("온도 선택 라테 (Hot) x 2");
  expect(exported).toContain("온도 선택 라테 (Ice) x 1");
});

test("deleting a menu hides it from sale and preserves its existing order snapshot", async ({ page }) => {
  await login(page, "e2e-admin", "E2E-Admin-Password-42!");
  const headers = { Origin: origin };
  const created = await page.request.post("/api/menus", { headers, data: { name: "삭제 검증 메뉴" } });
  expect(created.status()).toBe(201);
  const { menu } = await created.json();
  const orderData = {
    customerName: "삭제 전 주문",
    pagerNumber: "D1",
    idempotencyKey: "e2e-menu-before-deletion",
    items: [{ menuId: menu.id, quantity: 1 }],
  };
  const ordered = await page.request.post("/api/orders", { headers, data: orderData });
  expect(ordered.status()).toBe(201);
  const { order } = await ordered.json();

  await page.getByRole("link", { name: "메뉴 관리" }).click();
  const card = page.locator("article").filter({ hasText: "삭제 검증 메뉴" });
  await card.getByRole("button", { name: "삭제", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "메뉴를 삭제할까요?" });
  await dialog.getByRole("button", { name: "메뉴 삭제" }).click();
  await expect(card).toHaveCount(0);
  await page.getByRole("link", { name: "주문 접수" }).click();
  await expect(page.getByRole("button", { name: /삭제 검증 메뉴/ })).toHaveCount(0);
  const unavailable = await page.request.post("/api/orders", {
    headers, data: { ...orderData, idempotencyKey: "e2e-menu-after-deletion" },
  });
  expect(unavailable.status()).toBe(409);
  const retained = await page.request.get(`/api/orders/${order.id}`);
  expect(retained.status()).toBe(200);
  expect((await retained.json()).order.items[0].menuNameSnapshot).toBe("삭제 검증 메뉴");
});

test("administrators can select and bulk-delete visible history without losing original orders", async ({ page }) => {
  await login(page, "e2e-admin", "E2E-Admin-Password-42!");
  const headers = { Origin: origin };
  const menuResponse = await page.request.post("/api/menus", { headers, data: { name: "일괄 삭제 검증 메뉴" } });
  expect(menuResponse.status()).toBe(201);
  const { menu } = await menuResponse.json();
  const ids: string[] = [];
  for (const number of [1, 2, 3]) {
    const created = await page.request.post("/api/orders", {
      headers,
      data: {
        customerName: `이력일괄삭제검증 ${number}`,
        pagerNumber: String(number),
        idempotencyKey: `e2e-history-delete-${number}`,
        items: [{ menuId: menu.id, quantity: 1 }],
      },
    });
    expect(created.status()).toBe(201);
    const { order } = await created.json();
    ids.push(order.id);
    if (number === 3) continue;
    const completed = await page.request.post(`/api/orders/${order.id}/complete`, {
      headers, data: { version: order.version },
    });
    expect(completed.status()).toBe(200);
  }
  const mixed = await page.request.delete("/api/history", { headers, data: { orderIds: [ids[0], ids[2]] } });
  expect(mixed.status()).toBe(409);

  await page.getByRole("link", { name: "주문 History" }).click();
  await page.getByLabel("주문자명 / 주문번호").fill("이력일괄삭제검증");
  await page.getByRole("button", { name: "조회", exact: true }).click();
  await expect(page.getByText(/검색 결과 2건/)).toBeVisible();
  const all = page.getByRole("checkbox", { name: "이 페이지 전체 선택" });
  const first = page.getByRole("checkbox", { name: /이력일괄삭제검증 1/ });
  await first.check();
  await expect(all).toHaveJSProperty("indeterminate", true);
  await all.check();
  const deleteButton = page.getByRole("button", { name: "선택 삭제 (2건)" });
  await deleteButton.click();
  const dialog = page.getByRole("dialog", { name: "선택한 주문 이력을 삭제할까요?" });
  await dialog.getByRole("button", { name: "이력 삭제" }).click();
  await expect(page.getByRole("status")).toContainText("2건을 History에서 삭제했습니다.");
  await expect(page.getByText(/검색 결과 0건/)).toBeVisible();

  const original = await page.request.get(`/api/orders/${ids[0]}`);
  expect(original.status()).toBe(200);
  expect((await original.json()).order.status).toBe("COMPLETED");
  const csv = await page.request.get(`/api/history?${new URLSearchParams({ q: "이력일괄삭제검증", format: "csv" })}`);
  expect(await csv.text()).not.toContain("이력일괄삭제검증");
  await logout(page);
  await login(page, "e2e-orders", "E2E-Order-Password-42!");
  const forbidden = await page.request.delete("/api/history", { headers, data: { orderIds: [ids[2]] } });
  expect(forbidden.status()).toBe(403);
});

test("order-only users can submit an order and cannot access payment or history", async ({ page, browser }) => {
  await login(page, "e2e-admin", "E2E-Admin-Password-42!");
  const headers = { Origin: origin };
  const menu = await page.request.post("/api/menus", {
    headers, data: { name: "주문 사용자 테스트 메뉴", price: 1500 },
  });
  expect(menu.status()).toBe(201);

  const context = await browser.newContext({ baseURL: origin });
  try {
    const customer = await context.newPage();
    await login(customer, "e2e-user", "E2E-User-Password-42!");
    await expect(customer.getByRole("navigation", { name: "주 메뉴" }).getByRole("link")).toHaveCount(1);
    await expect(customer.getByRole("heading", { name: "결제 대기 주문" })).toHaveCount(0);
    await customer.getByRole("button", { name: /주문 사용자 테스트 메뉴/ }).click();
    await customer.getByLabel(/주문자명/).fill("주문 전용 계정");
    await customer.getByLabel(/진동벨 번호/).fill("U-1");
    await customer.clock.install();
    await customer.getByRole("button", { name: "주문 등록" }).click();
    const notice = customer.getByRole("dialog", { name: "주문 접수가 완료되었습니다" });
    const confirmation = customer.getByRole("dialog", { name: "주문하시겠습니까?" });
    await expect(confirmation).toContainText("입금이 확인되어야 주문이 접수됩니다.");
    await confirmation.getByRole("button", { name: "취소" }).click();
    await expect(notice).toBeHidden();
    await expect(customer.getByLabel(/진동벨 번호/)).toHaveValue("U-1");
    await customer.getByRole("button", { name: "주문 등록" }).click();
    await confirmation.getByRole("button", { name: "확인" }).click();
    await expect(notice).toContainText("진동벨 U-1");
    await expect(notice).toContainText("진동벨을 가져가 주세요");
    await customer.clock.fastForward(10_000);
    await expect(notice).toBeHidden();
    await expect(customer.getByRole("status")).toContainText("주문이 접수되었습니다.");
    await expect(customer.getByRole("button", { name: "입금 확인" })).toHaveCount(0);

    const staffList = await page.request.get("/api/orders?status=WAITING_PAYMENT&q=주문%20전용%20계정");
    const { orders: [order] } = await staffList.json();
    expect(order.customerName).toBe("주문 전용 계정");
    expect((await customer.request.get("/api/orders?status=WAITING_PAYMENT")).status()).toBe(403);
    expect((await customer.request.get("/api/orders/" + order.id)).status()).toBe(403);
    expect((await customer.request.get("/api/history?format=xlsx")).status()).toBe(403);
    const payment = await customer.request.post(`/api/orders/${order.id}/confirm-payment`, {
      headers, data: { version: order.version },
    });
    expect(payment.status()).toBe(403);
    await customer.goto("/orders/current");
    await expect(customer).toHaveURL(/\/orders\/new$/);
  } finally {
    await context.close();
  }
});

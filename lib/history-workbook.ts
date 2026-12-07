import ExcelJS from "exceljs";
import type { MenuTemperature } from "@prisma/client";
import { menuNameWithTemperature } from "@/lib/menu-temperature";

type HistoryExportOrder = {
  orderNo: string;
  customerName: string;
  pagerNumber: string | null;
  status: string;
  paymentStatus: string;
  totalAmount: number;
  createdAt: Date;
  closedAt: Date | null;
  items: { menuNameSnapshot: string; temperature: MenuTemperature | null; quantity: number; subtotal: number }[];
  paymentConfirmation: { confirmedAt: Date; confirmedBy: { displayName: string } } | null;
  auditLogs: { reason: string | null }[];
};

const paymentLabels: Record<string, string> = {
  ALL: "전체",
  PENDING: "미결제",
  MANUALLY_CONFIRMED: "수동 확인",
  FREE: "무료",
};

function koreaTime(value: Date | null | undefined) {
  return value ? new Date(value.getTime() + 9 * 60 * 60 * 1000) : null;
}

function addStatisticsSheet(workbook: ExcelJS.Workbook, orders: HistoryExportOrder[], filterDescription: string) {
  const sheet = workbook.addWorksheet("통계", {
    views: [{ state: "frozen", ySplit: 7, showGridLines: false }],
  });
  sheet.getColumn(1).width = 44;
  sheet.getColumn(2).width = 20;
  sheet.getColumn(3).width = 20;
  sheet.getColumn(2).numFmt = "#,##0";
  sheet.getColumn(3).numFmt = "#,##0";

  let orderCount = 0;
  let totalAmount = 0;
  const totalsByMenu = new Map<string, { quantity: number; amount: number }>();
  for (const order of orders) {
    if (order.status !== "COMPLETED") continue;
    orderCount++;
    totalAmount += order.totalAmount;
    for (const item of order.items) {
      const total = totalsByMenu.get(item.menuNameSnapshot) ?? { quantity: 0, amount: 0 };
      total.quantity += item.quantity;
      total.amount += item.subtotal;
      totalsByMenu.set(item.menuNameSnapshot, total);
    }
  }

  sheet.mergeCells("A1:C1");
  sheet.getCell("A1").value = "BPMC POS 주문 통계";
  sheet.getCell("A1").font = { bold: true, size: 18, color: { argb: "FF12372D" } };
  sheet.getRow(1).height = 31;
  sheet.mergeCells("A2:C2");
  sheet.getCell("A2").value = filterDescription;
  sheet.getCell("A2").alignment = { wrapText: true, vertical: "middle" };
  sheet.getRow(2).height = 32;
  sheet.mergeCells("A3:C3");
  sheet.getCell("A3").value = "완료 주문 기준 · 취소 제외 · Hot/Ice는 같은 메뉴로 합산";
  sheet.getCell("A3").font = { color: { argb: "FF53665D" } };
  sheet.getRow(3).height = 20;

  sheet.mergeCells("B4:C4");
  sheet.mergeCells("B5:C5");
  sheet.getCell("A4").value = "총 주문 수";
  sheet.getCell("B4").value = "총 금액 (원)";
  sheet.getCell("A5").value = orderCount;
  sheet.getCell("B5").value = totalAmount;
  for (const address of ["A4", "B4", "A5", "B5"]) {
    const cell = sheet.getCell(address);
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE4F1E8" } };
    cell.font = { bold: true, size: address.endsWith("5") ? 20 : 11, color: { argb: "FF12372D" } };
    cell.alignment = { horizontal: "center", vertical: "middle" };
  }
  sheet.getCell("A5").numFmt = "#,##0";
  sheet.getRow(4).height = 22;
  sheet.getRow(5).height = 35;

  const header = sheet.getRow(7);
  header.values = ["메뉴명", "주문 수량", "금액 (원)"];
  header.height = 25;
  header.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF12372D" } };
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.alignment = { horizontal: "center", vertical: "middle" };
  });

  [...totalsByMenu.entries()]
    .sort(([nameA, a], [nameB, b]) => b.quantity - a.quantity || b.amount - a.amount || nameA.localeCompare(nameB, "ko"))
    .forEach(([name, total], index) => {
      const row = sheet.addRow([name, total.quantity, total.amount]);
      row.height = Math.max(24, 15 * Math.ceil(name.length / 22) + 8);
      row.eachCell((cell, column) => {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: index % 2 ? "FFF0F5F0" : "FFFFFFFF" } };
        cell.alignment = { vertical: "middle", horizontal: column === 3 ? "right" : column === 2 ? "center" : "left", wrapText: true };
        if (column < 3) cell.border = { right: { style: "thin", color: { argb: "FFE0E8E1" } } };
      });
    });
  if (totalsByMenu.size > 0) sheet.autoFilter = { from: "A7", to: `C${sheet.rowCount}` };
  else sheet.getCell("A8").value = "조회 조건에 맞는 완료 주문이 없습니다.";
}

export async function createHistoryWorkbook(
  orders: HistoryExportOrder[],
  filters: { from: string | null; to: string | null; q?: string; paymentStatus: string },
) {
  const workbook = new ExcelJS.Workbook();
  const filterDescription = `접수일 ${filters.from ?? "제한 없음"} ~ ${filters.to ?? "제한 없음"} · 결제 상태 ${paymentLabels[filters.paymentStatus]}${filters.q ? ` · 검색어: ${filters.q}` : ""}`;
  const sheet = workbook.addWorksheet("주문 이력", {
    views: [{ state: "frozen", ySplit: 4, showGridLines: false }],
  });
  const columns = [
    ["주문자명", 24], ["진동벨 번호", 16], ["주문 품목", 44], ["주문 금액", 16],
    ["주문 상태", 13], ["결제 상태", 15], ["처리 시각", 23], ["접수 시각", 23],
    ["주문번호", 24], ["입금 확인자", 18], ["입금 확인 시각", 23], ["취소 사유 / 환불 메모", 34],
  ] as const;
  const memoColumn = columns.length;
  const dataAlignment: Partial<Record<number, "left" | "right">> = {
    3: "left",
    4: "right",
    [memoColumn]: "left",
  };
  columns.forEach(([, width], index) => { sheet.getColumn(index + 1).width = width; });
  sheet.getColumn(4).numFmt = "#,##0";
  for (const column of [7, 8, 11]) sheet.getColumn(column).numFmt = "yyyy-mm-dd hh:mm:ss";

  sheet.mergeCells("A1:L1");
  sheet.getCell("A1").value = "BPMC POS 주문 이력";
  sheet.getCell("A1").font = { bold: true, size: 18, color: { argb: "FF12372D" } };
  sheet.getRow(1).height = 31;

  sheet.mergeCells("A2:L2");
  sheet.getCell("A2").value = `${filterDescription} · ${orders.length.toLocaleString("ko-KR")}건 · 한국 시간`;
  sheet.getCell("A2").font = { color: { argb: "FF53665D" } };
  sheet.getRow(2).height = 21;

  const header = sheet.getRow(4);
  header.values = columns.map(([label]) => label);
  header.height = 25;
  header.eachCell((cell, column) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF12372D" } };
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.alignment = { vertical: "middle", horizontal: column < memoColumn ? "center" : "left" };
    if (column < memoColumn) cell.border = { right: { style: "thin", color: { argb: "FF55746A" } } };
  });

  orders.forEach((order, index) => {
    const items = order.items.map((item) => `${menuNameWithTemperature(item.menuNameSnapshot, item.temperature)} × ${item.quantity}`);
    const reason = order.auditLogs[0]?.reason ?? "";
    const row = sheet.addRow([
      order.customerName,
      order.pagerNumber ?? "",
      items.join("\n"),
      order.totalAmount,
      order.status === "CANCELLED" ? "취소" : "완료",
      paymentLabels[order.paymentStatus] ?? order.paymentStatus,
      koreaTime(order.closedAt),
      koreaTime(order.createdAt),
      order.orderNo,
      order.paymentConfirmation?.confirmedBy.displayName ?? "",
      koreaTime(order.paymentConfirmation?.confirmedAt),
      reason,
    ]);
    const itemLines = items.reduce((total, item) => total + Math.ceil(item.length / 22), 0);
    const reasonLines = reason.split("\n").reduce((total, line) => total + Math.ceil(line.length / 17), 0);
    row.height = Math.min(110, Math.max(24, 15 * Math.max(itemLines, reasonLines) + 8));
    row.eachCell({ includeEmpty: true }, (cell, column) => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: index % 2 ? "FFF0F5F0" : "FFFFFFFF" } };
      cell.alignment = { vertical: "middle", horizontal: dataAlignment[column] ?? "center", wrapText: true };
      if (column < memoColumn) cell.border = { right: { style: "thin", color: { argb: "FFE0E8E1" } } };
    });
    row.getCell(5).font = { bold: true, color: { argb: order.status === "CANCELLED" ? "FF9F2D2D" : "FF176449" } };
  });
  sheet.autoFilter = { from: "A4", to: `L${Math.max(4, sheet.rowCount)}` };
  addStatisticsSheet(workbook, orders, filterDescription);
  return workbook.xlsx.writeBuffer();
}

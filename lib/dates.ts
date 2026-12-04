import { HttpError } from "@/lib/http";

const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function kstDayRange(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new HttpError(400, "날짜 형식이 올바르지 않습니다.");
  }
  const start = new Date(`${value}T00:00:00+09:00`);
  if (Number.isNaN(start.getTime()) || formatter.format(start) !== value) {
    throw new HttpError(400, "존재하지 않는 날짜입니다.");
  }
  return {
    start,
    end: new Date(start.getTime() + 24 * 60 * 60 * 1000),
  };
}

export function todayInKst() {
  return formatter.format(new Date());
}

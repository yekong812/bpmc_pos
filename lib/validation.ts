import { z } from "zod";

export const menuInput = z.object({
  name: z.string().trim().min(1, "메뉴명을 입력해 주세요.").max(80),
  description: z.string().trim().max(500).optional().nullable(),
  price: z.number().int().min(0).max(100_000_000),
  imagePath: z
    .string()
    .regex(/^\/uploads\/[0-9a-f-]{36}\.(jpg|png|webp)$/i)
    .optional()
    .nullable(),
  active: z.boolean().optional(),
  temperatureEnabled: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(100_000).optional(),
});

export const pagerNumberInput = z.string().trim().min(1, "진동벨 번호를 입력해 주세요.").max(20, "진동벨 번호는 20자 이내로 입력해 주세요.");

export const orderInput = z.object({
  items: z
    .array(
      z.object({
        menuId: z.string().min(1).max(128),
        quantity: z.number().int().min(1).max(999),
        temperature: z.enum(["HOT", "ICE"]).optional(),
        expectedPrice: z.number().int().min(0).optional(),
      }),
    )
    .min(1)
    .max(100),
  customerName: z.string().trim().min(1).max(80),
  pagerNumber: pagerNumberInput,
  note: z.string().trim().max(500).optional().nullable(),
  idempotencyKey: z.string().min(12).max(100),
});

export const versionInput = z.object({
  version: z.number().int().min(1),
});

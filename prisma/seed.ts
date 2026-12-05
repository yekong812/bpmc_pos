import { hash } from "bcryptjs";
import { Role } from "@prisma/client";
import { db } from "../lib/db";

async function main() {
  const definitions = [
    { prefix: "ADMIN", role: Role.ADMIN, displayName: "관리자", required: true },
    { prefix: "ORDER_STAFF", role: Role.ORDER_STAFF, displayName: "주문 담당", required: false },
    { prefix: "PRODUCTION_STAFF", role: Role.PRODUCTION_STAFF, displayName: "제조 담당", required: false },
    { prefix: "USER", role: Role.USER, displayName: "주문 사용자", required: false },
  ];
  for (const definition of definitions) {
    const userName = process.env[`${definition.prefix}_USERNAME`]?.trim();
    const userPassword = process.env[`${definition.prefix}_PASSWORD`];
    if (!userName && !userPassword && !definition.required) continue;
    if (
      !userName ||
      !userPassword ||
      userPassword.length < 12 ||
      Buffer.byteLength(userPassword) > 72 ||
      userName.length > 80 ||
      userPassword === "change-this-password" ||
      userPassword.startsWith("replace-with-")
    ) {
      throw new Error(`${definition.prefix} account requires a username and unique password of at least 12 characters.`);
    }
    const user = await db.user.upsert({
      where: { username: userName },
      update: {},
      create: {
        username: userName,
        displayName: definition.displayName,
        passwordHash: await hash(userPassword, 12),
        role: definition.role,
      },
    });
    if (user.role !== definition.role || !user.active) {
      throw new Error(`${definition.prefix} username belongs to an incompatible or inactive account.`);
    }
    console.log(`${definition.role} account is ready.`);
  }
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => db.$disconnect());

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = mkdtempSync(join(tmpdir(), "simple-pos-e2e-"));
const env = {
  ...process.env,
  DATABASE_URL: `file:${join(directory, "test.db")}`,
  STORAGE_DIR: directory,
  APP_URL: "http://127.0.0.1:3100",
  ADMIN_USERNAME: "e2e-admin",
  ADMIN_PASSWORD: "E2E-Admin-Password-42!",
  ORDER_STAFF_USERNAME: "e2e-orders",
  ORDER_STAFF_PASSWORD: "E2E-Order-Password-42!",
  PRODUCTION_STAFF_USERNAME: "e2e-production",
  PRODUCTION_STAFF_PASSWORD: "E2E-Production-Password-42!",
  USER_USERNAME: "e2e-user",
  USER_PASSWORD: "E2E-User-Password-42!",
};

try {
  for (const args of [
    ["prisma", "migrate", "deploy"],
    ["tsx", "prisma/seed.ts"],
    ["playwright", "test", ...process.argv.slice(2)],
  ]) {
    const result = spawnSync("npx", args, { env, stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      process.exitCode = result.status ?? 1;
      break;
    }
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}

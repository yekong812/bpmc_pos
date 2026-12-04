import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("encrypted online backup restores SQLite data and images and rejects a wrong key", async (t) => {
  const temporaryDirectory = await mkdtemp(resolve(tmpdir(), "simple-pos-backup-test-"));
  const database = resolve(temporaryDirectory, "storage", "pos.db");
  const storage = resolve(temporaryDirectory, "storage");
  const archive = resolve(temporaryDirectory, "backup.posbackup");
  const key = randomBytes(32).toString("base64");
  let disconnect = async () => {};
  t.after(async () => {
    await disconnect();
    await rm(temporaryDirectory, { recursive: true, force: true });
  });
  await mkdir(storage, { recursive: true });
  const environment = {
    ...process.env,
    DATABASE_URL: `file:${relative(resolve(root, "prisma"), database)}`,
    STORAGE_DIR: storage,
    BACKUP_ENCRYPTION_KEY: key,
  };
  const setup = spawnSync(
    "npx",
    ["prisma", "db", "push", "--schema", "prisma/schema.prisma", "--skip-generate"],
    { cwd: root, env: environment, encoding: "utf8" },
  );
  assert.equal(setup.status, 0, `Could not prepare backup test database:\n${setup.stdout}\n${setup.stderr}`);
  const { PrismaClient } = await import("@prisma/client");
  let db = new PrismaClient({ datasources: { db: { url: environment.DATABASE_URL } } });
  disconnect = () => db.$disconnect();

  const user = await db.user.create({
    data: {
      username: "backup-test",
      displayName: "백업 테스트",
      passwordHash: "unused",
      role: "ADMIN",
    },
  });
  const menuName = "SecretSnapshotMenuName";
  const menu = await db.menu.create({ data: { name: menuName, price: 2500 } });
  const imageName = `${randomUUID()}.png`;
  const imageBytes = Buffer.from("test image bytes");
  await mkdir(resolve(storage, "uploads"), { recursive: true });
  await writeFile(resolve(storage, "uploads", imageName), imageBytes);

  const backup = spawnSync("node", ["scripts/backup.mjs", archive], {
    cwd: root,
    env: environment,
    encoding: "utf8",
  });
  assert.equal(backup.status, 0, `Backup failed:\n${backup.stdout}\n${backup.stderr}`);
  const encryptedArchive = await readFile(archive);
  assert.equal(encryptedArchive.subarray(0, 8).toString(), "SPOSBAK1");
  assert.equal(encryptedArchive.includes(Buffer.from(menuName)), false);

  await db.menu.update({ where: { id: menu.id }, data: { price: 9900 } });
  await db.menu.create({ data: { name: "After snapshot", price: 100 } });
  await rm(resolve(storage, "uploads", imageName));
  await db.$disconnect();

  const restore = spawnSync("node", ["scripts/restore.mjs", archive], {
    cwd: root,
    env: environment,
    encoding: "utf8",
  });
  assert.equal(restore.status, 0, `Restore failed:\n${restore.stdout}\n${restore.stderr}`);
  db = new PrismaClient({ datasources: { db: { url: environment.DATABASE_URL } } });
  disconnect = () => db.$disconnect();
  assert.equal((await db.menu.findUniqueOrThrow({ where: { id: menu.id } })).price, 2500);
  assert.equal(await db.menu.count({ where: { name: "After snapshot" } }), 0);
  assert.deepEqual(await readFile(resolve(storage, "uploads", imageName)), imageBytes);

  await db.menu.create({ data: { name: "Must remain after failed restore", price: 77 } });
  await db.$disconnect();
  const wrongKeyRestore = spawnSync("node", ["scripts/restore.mjs", archive], {
    cwd: root,
    env: { ...environment, BACKUP_ENCRYPTION_KEY: randomBytes(32).toString("base64") },
    encoding: "utf8",
  });
  assert.notEqual(wrongKeyRestore.status, 0);
  db = new PrismaClient({ datasources: { db: { url: environment.DATABASE_URL } } });
  disconnect = () => db.$disconnect();
  assert.equal(await db.menu.count({ where: { name: "Must remain after failed restore" } }), 1);
  await db.user.findUniqueOrThrow({ where: { id: user.id } });
});

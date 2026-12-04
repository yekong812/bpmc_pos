import { createDecipheriv } from "node:crypto";
import { chmod, mkdir, mkdtemp, open, readdir, rename, rm, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const key = Buffer.from(process.env.BACKUP_ENCRYPTION_KEY ?? "", "base64");
if (key.length !== 32) {
  throw new Error("BACKUP_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
}
const archive = process.argv[2];
if (!archive) throw new Error("Usage: node scripts/restore.mjs path/to/backup.posbackup");

function databaseFile() {
  const url = process.env.DATABASE_URL ?? "file:../storage/pos.db";
  if (!url.startsWith("file:")) throw new Error("Only SQLite file: DATABASE_URL values can be restored.");
  const name = url.slice(5).split("?")[0];
  return isAbsolute(name) ? name : resolve(root, "prisma", name);
}

function storageDirectory() {
  const value = process.env.STORAGE_DIR || "./storage";
  return isAbsolute(value) ? value : resolve(root, value);
}

async function readExactly(file, position, length) {
  const result = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await file.read(result, offset, length - offset, position + offset);
    if (bytesRead === 0) throw new Error("Backup ended unexpectedly.");
    offset += bytesRead;
  }
  return result;
}

function safeArchivePath(value) {
  if (value === "database.sqlite") return value;
  if (/^uploads\/[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(value)) return value;
  throw new Error(`Unexpected path in backup: ${value}`);
}

async function decryptRecord(input, position, outputDirectory, archivePath, fileSize, iv) {
  const target = join(outputDirectory, archivePath);
  const parent = dirname(target);
  const normalized = relative(outputDirectory, target);
  if (normalized.startsWith(`..${sep}`) || normalized === ".." || isAbsolute(normalized)) {
    throw new Error("Backup contains an unsafe path.");
  }
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const output = await open(target, "wx", 0o600);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  let remaining = fileSize;
  let offset = position;
  let valid = false;
  try {
    while (remaining > 0) {
      const length = Math.min(64 * 1024, remaining);
      const encrypted = await readExactly(input, offset, length);
      offset += length;
      remaining -= length;
      const plain = decipher.update(encrypted);
      if (plain.length) await output.writeFile(plain);
    }
    const tag = await readExactly(input, offset, 16);
    offset += 16;
    decipher.setAuthTag(tag);
    const final = decipher.final();
    if (final.length) await output.writeFile(final);
    await output.sync();
    valid = true;
    return offset;
  } finally {
    await output.close();
    if (!valid) await rm(target, { force: true });
  }
}

async function validateDatabase(path) {
  const verifier = new PrismaClient({ datasources: { db: { url: `file:${path}` } } });
  try {
    const rows = await verifier.$queryRawUnsafe("PRAGMA integrity_check");
    if (rows.length !== 1 || rows[0].integrity_check !== "ok") {
      throw new Error("SQLite integrity check failed.");
    }
  } finally {
    await verifier.$disconnect();
  }
}

async function main() {
  const archivePath = resolve(archive);
  const archiveStats = await stat(archivePath);
  const database = databaseFile();
  const storage = storageDirectory();
  const databaseDirectory = dirname(database);
  await mkdir(databaseDirectory, { recursive: true });
  await mkdir(storage, { recursive: true });
  const stage = await mkdtemp(join(databaseDirectory, ".simple-pos-restore-"));
  const input = await open(archivePath, "r");
  try {
    const archiveMagic = await readExactly(input, 0, 8);
    if (archiveMagic.toString("utf8") !== "SPOSBAK1") {
      throw new Error("This is not a supported Simple POS backup.");
    }

    let position = 8;
    let databaseFound = false;
    const restored = new Set();
    while (position < archiveStats.size) {
      const pathSize = (await readExactly(input, position, 4)).readUInt32BE(0);
      position += 4;
      if (pathSize === 0) break;
      if (pathSize > 4096) throw new Error("Backup path is too long.");
      const path = safeArchivePath((await readExactly(input, position, pathSize)).toString("utf8"));
      position += pathSize;
      if (restored.has(path)) throw new Error(`Duplicate backup path: ${path}`);
      restored.add(path);
      const size = (await readExactly(input, position, 8)).readBigUInt64BE(0);
      position += 8;
      if (size > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("A backup file exceeds the supported size.");
      const iv = await readExactly(input, position, 12);
      position += 12;
      position = await decryptRecord(
        input,
        position,
        stage,
        path,
        Number(size),
        iv,
      );
      if (path === "database.sqlite") databaseFound = true;
    }
    const terminatorPosition = position - 4;
    if (!databaseFound || (await readExactly(input, terminatorPosition, 4)).readUInt32BE(0) !== 0) {
      throw new Error("Backup is incomplete.");
    }
    if (position !== archiveStats.size) throw new Error("Backup contains trailing data.");

    const restoredDatabase = join(stage, "database.sqlite");
    await validateDatabase(restoredDatabase);
    const restoredUploads = join(stage, "uploads");
    try {
      const names = await readdir(restoredUploads);
      for (const name of names) {
        const source = join(restoredUploads, name);
        const destination = join(storage, "uploads", name);
        await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
        await rename(source, destination);
      }
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT")) {
        throw error;
      }
    }
    await chmod(restoredDatabase, 0o600);
    await rm(`${database}-wal`, { force: true });
    await rm(`${database}-shm`, { force: true });
    await rename(restoredDatabase, database);
    console.log("Database and backed-up images restored. Restart the POS service and verify /api/health.");
  } finally {
    await input.close();
    await rm(stage, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error("Restore failed:", error);
  process.exitCode = 1;
});

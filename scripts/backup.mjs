import { randomBytes, createCipheriv } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, open, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const key = Buffer.from(process.env.BACKUP_ENCRYPTION_KEY ?? "", "base64");
if (key.length !== 32) {
  throw new Error("BACKUP_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
}

function databaseFile() {
  const url = process.env.DATABASE_URL ?? "file:../storage/pos.db";
  if (!url.startsWith("file:")) throw new Error("Only SQLite file: DATABASE_URL values can be backed up.");
  const name = url.slice(5).split("?")[0];
  return isAbsolute(name) ? name : resolve(root, "prisma", name);
}

function absoluteConfigPath(value, fallback) {
  const configured = value || fallback;
  return isAbsolute(configured) ? configured : resolve(root, configured);
}

async function uploadFiles(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return [];
    throw error;
  }
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile() || !/^[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(entry.name)) {
      throw new Error(`Unexpected item in upload storage: ${join(directory, entry.name)}`);
    }
    files.push({
      source: join(directory, entry.name),
      archivePath: `uploads/${entry.name}`,
    });
  }
  return files;
}

async function writeEncryptedFile(output, source, archivePath) {
  const path = Buffer.from(archivePath, "utf8");
  if (path.length > 4096) throw new Error("Backup path is too long.");
  const fileSize = (await stat(source)).size;
  if (!Number.isSafeInteger(fileSize)) throw new Error("A backup file exceeds the supported size.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const pathLength = Buffer.alloc(4);
  pathLength.writeUInt32BE(path.length);
  const size = Buffer.alloc(8);
  size.writeBigUInt64BE(BigInt(fileSize));
  await output.writeFile(pathLength);
  await output.writeFile(path);
  await output.writeFile(size);
  await output.writeFile(iv);
  for await (const chunk of createReadStream(source)) {
    const encrypted = cipher.update(chunk);
    if (encrypted.length) await output.writeFile(encrypted);
  }
  const final = cipher.final();
  if (final.length) await output.writeFile(final);
  await output.writeFile(cipher.getAuthTag());
}

async function main() {
  const dbPath = databaseFile();
  const storage = absoluteConfigPath(process.env.STORAGE_DIR, "./storage");
  const backupDirectory = absoluteConfigPath(process.env.BACKUP_DIR, "./backups");
  await stat(dbPath);
  await mkdir(backupDirectory, { recursive: true, mode: 0o700 });
  const destination = resolve(
    process.argv[2] ?? join(backupDirectory, `simple-pos-${new Date().toISOString().replaceAll(":", "").replaceAll(".", "")}.posbackup`),
  );
  const temporaryDirectory = await mkdtemp(join(tmpdir(), "simple-pos-backup-"));
  const prisma = new PrismaClient();
  let output;
  let outputCreated = false;
  try {
    const snapshot = join(temporaryDirectory, "database.sqlite");
    await prisma.$executeRaw`VACUUM INTO ${snapshot}`;
    const uploads = await uploadFiles(join(storage, "uploads"));
    const backupFiles = [
      { source: snapshot, archivePath: "database.sqlite" },
      ...uploads,
    ];
    await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
    output = await open(destination, "wx", 0o600);
    outputCreated = true;
    await output.writeFile(Buffer.from("SPOSBAK1"));
    for (const file of backupFiles) {
      await writeEncryptedFile(output, file.source, file.archivePath);
    }
    const terminator = Buffer.alloc(4);
    await output.writeFile(terminator);
    await output.sync();
    console.log(`Encrypted backup created: ${destination}`);
  } catch (error) {
    if (output) {
      await output.close();
      output = undefined;
    }
    if (outputCreated) await rm(destination, { force: true });
    throw error;
  } finally {
    if (output) await output.close();
    await prisma.$disconnect();
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error("Backup failed:", error);
  process.exitCode = 1;
});

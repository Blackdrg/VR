import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { getMonitorConfig, sendAlertEmail } from "./monitor";

const BACKUP_DIR = process.env.BACKUP_DIR || path.resolve("backups");
const RETENTION_DAYS = Number(process.env.BACKUP_RETENTION_DAYS || "7");

function deriveKey(passphrase: string): Buffer {
  return crypto.createHash("sha256").update(passphrase).digest();
}

export function encryptBuffer(plain: Buffer, passphrase: string): Buffer {
  const key = deriveKey(passphrase);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]);
}

export function decryptBuffer(payload: Buffer, passphrase: string): Buffer {
  const key = deriveKey(passphrase);
  const iv = payload.subarray(0, 12);
  const tag = payload.subarray(12, 28);
  const encrypted = payload.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

export async function runBackup(
  passphrase: string,
  opts?: { simulateFailure?: boolean },
): Promise<string> {
  try {
    if (opts?.simulateFailure) {
      throw new Error("Simulated pg_dump failure");
    }
    if (!passphrase) {
      throw new Error("BACKUP_ENCRYPTION_KEY is required");
    }
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const dump = execSync(
      'docker compose -f docker-compose.staging.yml --env-file .env.staging.example exec -T postgres sh -c "pg_dump -U \\"$POSTGRES_USER\\" \\"$POSTGRES_DB\\""',
      { maxBuffer: 64 * 1024 * 1024 },
    );
    const enc = encryptBuffer(dump, passphrase);
    const filename = `backup-${new Date().toISOString().replace(/[:.]/g, "-")}.sql.enc`;
    const outPath = path.join(BACKUP_DIR, filename);
    fs.writeFileSync(outPath, enc);

    // Retention pruning
    const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
    for (const f of fs.readdirSync(BACKUP_DIR)) {
      if (!f.endsWith(".sql.enc")) continue;
      const fp = path.join(BACKUP_DIR, f);
      if (fs.statSync(fp).mtimeMs < cutoff) {
        fs.unlinkSync(fp);
      }
    }
    return outPath;
  } catch (err) {
    const cfg = getMonitorConfig();
    await sendAlertEmail(
      cfg,
      "[ALERT] Database backup failed",
      `Database backup failed: ${err instanceof Error ? err.message : "unknown error"}`,
    );
    throw err;
  }
}

export function restoreBackup(encPath: string, passphrase: string, targetDb: string): void {
  const payload = fs.readFileSync(encPath);
  const plain = decryptBuffer(payload, passphrase);
  execSync(
    `docker compose -f docker-compose.staging.yml --env-file .env.staging.example exec -T postgres sh -c "psql -U \\"$POSTGRES_USER\\" -d postgres -c 'DROP DATABASE IF EXISTS ${targetDb};' && psql -U \\"$POSTGRES_USER\\" -d postgres -c 'CREATE DATABASE ${targetDb};'"`,
  );
  execSync(
    `docker compose -f docker-compose.staging.yml --env-file .env.staging.example exec -T postgres sh -c "psql -U \\"$POSTGRES_USER\\" -d ${targetDb}"`,
    { input: plain, maxBuffer: 64 * 1024 * 1024 },
  );
}

import prisma from "../app/db.server";
import {
  decryptCredentials,
  encryptCredentials,
} from "../app/utils/crypto.server";

const OLD_KEY = process.env.OLD_CREDENTIALS_ENCRYPTION_KEY;
const NEW_KEY = process.env.NEW_CREDENTIALS_ENCRYPTION_KEY;
const DRY_RUN = process.argv.includes("--dry-run");

export function reencryptValue(
  encoded: string,
  oldKey: string,
  newKey: string,
): string {
  const plaintext = decryptCredentials(encoded, oldKey);
  if (!plaintext) {
    throw new Error("Failed to decrypt ciphertext with OLD_CREDENTIALS_ENCRYPTION_KEY");
  }
  return encryptCredentials(plaintext, newKey);
}

async function main() {
  if (!OLD_KEY || !NEW_KEY) {
    console.error(
      "Set OLD_CREDENTIALS_ENCRYPTION_KEY and NEW_CREDENTIALS_ENCRYPTION_KEY.",
    );
    process.exit(1);
  }

  const [stores, helpdesks] = await Promise.all([
    prisma.storeConnection.findMany({
      where: { credentialsEnc: { not: null } },
      select: { id: true, credentialsEnc: true },
    }),
    prisma.helpdeskConnection.findMany({
      select: { id: true, encryptedCredentials: true },
    }),
  ]);

  console.log(
    `Found ${stores.length} StoreConnection and ${helpdesks.length} HelpdeskConnection rows.`,
  );

  const storeUpdates = stores.map((row) => ({
    id: row.id,
    next: reencryptValue(row.credentialsEnc!, OLD_KEY, NEW_KEY),
  }));
  const helpdeskUpdates = helpdesks.map((row) => ({
    id: row.id,
    next: reencryptValue(row.encryptedCredentials, OLD_KEY, NEW_KEY),
  }));

  if (DRY_RUN) {
    console.log(
      "DRY RUN succeeded: all rows decrypted with OLD key and re-encrypted cleanly.",
    );
    return;
  }

  await prisma.$transaction([
    ...storeUpdates.map((u) =>
      prisma.storeConnection.update({
        where: { id: u.id },
        data: { credentialsEnc: u.next },
      }),
    ),
    ...helpdeskUpdates.map((u) =>
      prisma.helpdeskConnection.update({
        where: { id: u.id },
        data: { encryptedCredentials: u.next },
      }),
    ),
  ]);

  console.log(
    "Rotation complete. Immediately update CREDENTIALS_ENCRYPTION_KEY in GCP Secret Manager and redeploy.",
  );
}

const isCliEntry = process.argv[1]
  ?.replace(/\\/g, "/")
  .endsWith("scripts/rotate-encryption-key.ts");
if (isCliEntry) {
  main()
    .catch((err) => {
      console.error("Rotation aborted (no DB changes committed):", err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}

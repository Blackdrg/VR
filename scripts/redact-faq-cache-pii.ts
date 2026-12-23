import prisma from "../app/db.server";
import { redactPii } from "../app/utils/pii-redact.server";

async function main() {
  const rows = await prisma.faqCache.findMany({
    select: { id: true, originalQuestion: true },
  });

  let updated = 0;
  for (const row of rows) {
    const redacted = redactPii(row.originalQuestion);
    if (redacted !== row.originalQuestion) {
      await prisma.faqCache.update({
        where: { id: row.id },
        data: { originalQuestion: redacted },
      });
      updated++;
    }
  }

  console.log(JSON.stringify({ scanned: rows.length, redacted: updated }));
}

main()
  .catch((err) => {
    console.error("Redaction script failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

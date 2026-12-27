/**
 * Dry-run-first script to mask emails and phone numbers in existing
 * QuestionLog and FaqCache rows.
 *
 * Usage:
 *   npx tsx scripts/mask-existing-pii.ts          # dry-run (default)
 *   npx tsx scripts/mask-existing-pii.ts --apply  # apply updates
 */
import prisma from "../app/db.server";
import { maskPii } from "../app/utils/pii-mask.server";

const APPLY = process.argv.includes("--apply");
const BATCH_SIZE = 200;

async function main() {
  console.log(`Mode: ${APPLY ? "APPLY (writing to DB)" : "DRY-RUN (no writes)"}`);

  let qScanned = 0;
  let qUpdated = 0;
  let qCursor: string | undefined;

  for (let hasMore = true; hasMore; ) {
    const rows = await prisma.questionLog.findMany({
      take: BATCH_SIZE,
      orderBy: { id: "asc" },
      ...(qCursor ? { skip: 1, cursor: { id: qCursor } } : {}),
      select: { id: true, questionText: true, answerText: true },
    });
    if (rows.length === 0) {
      hasMore = false;
      break;
    }
    qCursor = rows[rows.length - 1].id;
    qScanned += rows.length;

    for (const row of rows) {
      const nextQ = maskPii(row.questionText);
      const nextA = maskPii(row.answerText);
      if (nextQ !== row.questionText || nextA !== row.answerText) {
        qUpdated += 1;
        if (APPLY) {
          await prisma.questionLog.update({
            where: { id: row.id },
            data: { questionText: nextQ, answerText: nextA },
          });
        }
      }
    }
  }

  let cScanned = 0;
  let cUpdated = 0;
  let cCursor: string | undefined;

  for (let hasMore = true; hasMore; ) {
    const rows = await prisma.faqCache.findMany({
      take: BATCH_SIZE,
      orderBy: { id: "asc" },
      ...(cCursor ? { skip: 1, cursor: { id: cCursor } } : {}),
      select: { id: true, originalQuestion: true, answerText: true },
    });
    if (rows.length === 0) {
      hasMore = false;
      break;
    }
    cCursor = rows[rows.length - 1].id;
    cScanned += rows.length;

    for (const row of rows) {
      const nextQ = maskPii(row.originalQuestion);
      const nextA = maskPii(row.answerText);
      if (nextQ !== row.originalQuestion || nextA !== row.answerText) {
        cUpdated += 1;
        if (APPLY) {
          await prisma.faqCache.update({
            where: { id: row.id },
            data: { originalQuestion: nextQ, answerText: nextA },
          });
        }
      }
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: APPLY ? "apply" : "dry-run",
        questionLog: { scanned: qScanned, wouldUpdateOrUpdated: qUpdated },
        faqCache: { scanned: cScanned, wouldUpdateOrUpdated: cUpdated },
      },
      null,
      2,
    ),
  );
}

main()
  .catch((err) => {
    console.error("mask-existing-pii failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

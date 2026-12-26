import prisma from "../app/db.server";
import { isDynamicAnswer, isDynamicQuery } from "../app/services/cache.server";

async function main() {
  const execute = process.argv.includes("--execute");
  const rows = await prisma.faqCache.findMany({
    where: {
      isMerchantEdited: false,
      isPinned: false,
    },
    select: {
      id: true,
      originalQuestion: true,
      answerText: true,
    },
  });

  const affected = rows.filter(
    (r) => isDynamicQuery(r.originalQuestion) || isDynamicAnswer(r.answerText),
  );

  console.log(
    JSON.stringify({
      mode: execute ? "execute" : "dry-run",
      scanned: rows.length,
      affected: affected.length,
    }),
  );

  if (execute && affected.length > 0) {
    const ids = affected.map((r) => r.id);
    const result = await prisma.faqCache.deleteMany({
      where: {
        id: { in: ids },
        isMerchantEdited: false,
        isPinned: false,
      },
    });
    console.log(`Deleted ${result.count} volatile FaqCache rows.`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

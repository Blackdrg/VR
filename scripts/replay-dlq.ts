import prisma from "../app/db.server";
import {
  enqueueCloudTask,
  type CloudTaskQueueName,
} from "../app/services/tasks.server";

export async function replayDlq(queueFilter?: string): Promise<number> {
  const jobs = await prisma.deadLetterJob.findMany({
    where: {
      resolvedAt: null,
      ...(queueFilter ? { queueName: queueFilter } : {}),
    },
    orderBy: { createdAt: "asc" },
    take: 100,
  });

  for (const job of jobs) {
    await enqueueCloudTask({
      queue: job.queueName as CloudTaskQueueName,
      path: "/internal/tasks/process-webhook",
      payload: job.payload as Record<string, unknown>,
      taskName: `replay-${job.id}-${Date.now()}`,
    });

    await prisma.deadLetterJob.update({
      where: { id: job.id },
      data: { resolvedAt: new Date() },
    });
  }

  console.log(`Replayed ${jobs.length} DLQ jobs.`);
  return jobs.length;
}

const isCliEntry = process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/replay-dlq.ts");
if (isCliEntry) {
  replayDlq(process.argv[2])
    .catch((err) => {
      console.error("DLQ replay failed:", err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}

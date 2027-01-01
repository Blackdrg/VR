import prisma from "../db.server";

export type JobStatus =
  | "PENDING"
  | "PROCESSING"
  | "COMPLETED"
  | "FAILED"
  | "DEAD_LETTER";

export interface EnqueueJobParams {
  id?: string;
  tenantId: string;
  type: "CATALOG_SYNC" | "PDF_PARSE" | "EMBEDDING_GEN";
  payload: Record<string, unknown>;
  totalItems?: number;
  maxAttempts?: number;
}

export async function enqueueJob(params: EnqueueJobParams) {
  return prisma.backgroundJob.create({
    data: {
      ...(params.id ? { id: params.id } : {}),
      tenantId: params.tenantId,
      type: params.type,
      payload: params.payload as object,
      status: "PENDING",
      attempts: 0,
      maxAttempts: params.maxAttempts ?? 3,
      progressCurrent: 0,
      progressTotal: params.totalItems ?? 0,
      runAfter: new Date(),
    },
  });
}

export async function getJobProgress(jobId: string, tenantId: string) {
  return prisma.backgroundJob.findFirst({
    where: { id: jobId, tenantId },
  });
}

export async function processJobWithRetry(
  jobId: string,
  handler: (
    job: { id: string; tenantId: string; type: string; payload: unknown },
    reportProgress: (processed: number, total: number) => Promise<void>,
  ) => Promise<void>,
) {
  const claimed = await prisma.backgroundJob.updateMany({
    where: {
      id: jobId,
      status: { in: ["PENDING", "FAILED"] },
    },
    data: {
      status: "PROCESSING",
      lockedAt: new Date(),
      attempts: { increment: 1 },
    },
  });

  if (claimed.count === 0) return null;

  const job = await prisma.backgroundJob.findUnique({ where: { id: jobId } });
  if (!job) return null;

  try {
    await handler(job, async (processed, total) => {
      await prisma.backgroundJob.update({
        where: { id: jobId },
        data: { progressCurrent: processed, progressTotal: total },
      });
    });

    return prisma.backgroundJob.update({
      where: { id: jobId },
      data: { status: "COMPLETED", lockedAt: null },
    });
  } catch (err) {
    const lastError = err instanceof Error ? err.message : String(err);
    const isDead = job.attempts >= job.maxAttempts;
    const backoffMs = Math.pow(2, job.attempts) * 1000;

    return prisma.backgroundJob.update({
      where: { id: jobId },
      data: {
        status: isDead ? "DEAD_LETTER" : "FAILED",
        lastError,
        lockedAt: null,
        runAfter: new Date(Date.now() + backoffMs),
      },
    });
  }
}

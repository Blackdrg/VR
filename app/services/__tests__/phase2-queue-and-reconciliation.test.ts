import { afterAll, describe, expect, it } from "vitest";
import prisma from "../../db.server";
import {
  enqueueJob,
  getJobProgress,
  processJobWithRetry,
} from "../job-queue.server";

describe("Phase 2: Durable Postgres Job Queue", () => {
  const jobId = `job_pg_${Date.now()}`;

  afterAll(async () => {
    await prisma.backgroundJob.deleteMany({ where: { id: jobId } }).catch(() => {});
  });

  it("persists progress in Postgres and moves job to DEAD_LETTER after maxAttempts", async () => {
    const job = await enqueueJob({
      id: jobId,
      tenantId: "tenant-pg-1",
      type: "CATALOG_SYNC",
      payload: { source: "woo" },
      totalItems: 10,
      maxAttempts: 2,
    });
    expect(job.status).toBe("PENDING");
    expect(await getJobProgress(jobId, "tenant-pg-2")).toBeNull();

    await processJobWithRetry(jobId, async (_j, report) => {
      await report(4, 10);
      throw new Error("Transient failure");
    });
    const afterFirst = await getJobProgress(jobId, "tenant-pg-1");
    expect(afterFirst?.status).toBe("FAILED");
    expect(afterFirst?.progressCurrent).toBe(4);

    await processJobWithRetry(jobId, async () => {
      throw new Error("Permanent failure");
    });
    const afterSecond = await getJobProgress(jobId, "tenant-pg-1");
    expect(afterSecond?.status).toBe("DEAD_LETTER");
  });
});

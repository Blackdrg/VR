import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyInternalOrCronAuth } from "../internal-auth.server";

describe("internal-auth.server", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.CRON_SECRET;
    delete process.env.INTERNAL_TASK_SECRET;
    delete process.env.TASKS_SA_EMAIL;
  });

  it("accepts matching CRON_SECRET Bearer token", async () => {
    process.env.CRON_SECRET = "super-secret-cron-token";
    const req = new Request("https://example.com/cron/retention-purge", {
      method: "POST",
      headers: { Authorization: "Bearer super-secret-cron-token" },
    });
    expect(await verifyInternalOrCronAuth(req)).toBe(true);
  });

  it("accepts verified Google Cloud Scheduler OIDC token for TASKS_SA_EMAIL", async () => {
    process.env.TASKS_SA_EMAIL = "gimik-tasks-invoker@proj.iam.gserviceaccount.com";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          email: "gimik-tasks-invoker@proj.iam.gserviceaccount.com",
          email_verified: "true",
        }),
        { status: 200 },
      ),
    );

    const req = new Request("https://example.com/cron/margin-watchdog", {
      method: "POST",
      headers: { Authorization: "Bearer fake-google-oidc-jwt" },
    });
    expect(await verifyInternalOrCronAuth(req)).toBe(true);
  });

  it("rejects unauthorized requests", async () => {
    process.env.CRON_SECRET = "super-secret-cron-token";
    const req = new Request("https://example.com/cron/retention-purge", {
      method: "POST",
      headers: { Authorization: "Bearer wrong-token" },
    });
    expect(await verifyInternalOrCronAuth(req)).toBe(false);
  });
});

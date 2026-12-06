import crypto from "node:crypto";

function safeEqual(aStr: string, bStr: string): boolean {
  if (!aStr || !bStr) return false;
  const a = Buffer.from(aStr, "utf8");
  const b = Buffer.from(bStr, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Authorizes internal Cloud Tasks workers and Cloud Scheduler cron jobs.
 * Accepts:
 *  1) `X-Internal-Task-Secret` matching INTERNAL_TASK_SECRET or CRON_SECRET
 *  2) `Authorization: Bearer <CRON_SECRET>` (local/manual cron invocation)
 *  3) `Authorization: Bearer <Google OIDC ID Token>` from TASKS_SA_EMAIL / CLOUD_TASKS_INVOKER_SA
 */
export async function verifyInternalOrCronAuth(
  request: Request,
): Promise<boolean> {
  const internalSecret =
    process.env.INTERNAL_TASK_SECRET || process.env.CRON_SECRET || "";
  const headerSecret = request.headers.get("x-internal-task-secret") || "";
  if (safeEqual(headerSecret, internalSecret)) {
    return true;
  }

  const auth = request.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) {
    return false;
  }
  const bearer = auth.slice(7).trim();

  const cronSecret = process.env.CRON_SECRET || "";
  if (safeEqual(bearer, cronSecret)) {
    return true;
  }

  const saEmail =
    process.env.TASKS_SA_EMAIL || process.env.CLOUD_TASKS_INVOKER_SA;
  if (saEmail && bearer) {
    try {
      const res = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(bearer)}`,
        { signal: AbortSignal.timeout(3000) },
      );
      if (!res.ok) return false;
      const claims = (await res.json()) as {
        email?: string;
        email_verified?: string | boolean;
        aud?: string;
      };
      const expectedAudience =
        process.env.CLOUD_RUN_URL || process.env.CLOUD_TASKS_SERVICE_URL;
      if (expectedAudience && claims.aud && claims.aud !== expectedAudience) {
        return false;
      }
      return (
        claims.email === saEmail &&
        (claims.email_verified === true || claims.email_verified === "true")
      );
    } catch {
      return false;
    }
  }

  return false;
}

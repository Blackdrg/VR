import type { ActionFunctionArgs } from "react-router";
import { runOnboardingEmailSequence } from "../services/onboarding-emails.server";
import { verifyInternalOrCronAuth } from "../utils/internal-auth.server";

/**
 * Daily 10-day post-install Resend onboarding sequence (`POST /cron/onboarding-emails`).
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }
  if (!(await verifyInternalOrCronAuth(request))) {
    return new Response("Unauthorized", { status: 401 });
  }

  const result = await runOnboardingEmailSequence();
  return new Response(JSON.stringify(result), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

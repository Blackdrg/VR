import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { verifyMagicLinkAndCreateSession } from "../utils/auth-context.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const token = url.searchParams.get("token") || "";
  if (!token) {
    return new Response("Missing magic link token.", { status: 400 });
  }

  const pending = url.searchParams.get("pending") || "";
  const result = await verifyMagicLinkAndCreateSession(token, {
    allowPending: Boolean(pending),
  });
  if (!result.ok) {
    return new Response(result.error, { status: 401 });
  }

  const target = result.publishableKey
    ? "/app"
    : pending
      ? `/connect?pending=${encodeURIComponent(pending)}`
      : "/connect";

  return redirect(target, {
    headers: result.cookieHeader
      ? { "Set-Cookie": result.cookieHeader }
      : undefined,
  });
};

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
  if (pending) {
    // Do NOT consume the token or create a user/session before domain verification.
    return redirect(
      `/connect?pending=${encodeURIComponent(pending)}&magicToken=${encodeURIComponent(token)}`,
    );
  }

  const result = await verifyMagicLinkAndCreateSession(token);
  if (!result.ok) {
    return new Response(result.error, { status: 401 });
  }

  const target = result.publishableKey ? "/app" : "/connect";

  return redirect(target, {
    headers: {
      "Set-Cookie": result.cookieHeader,
    },
  });
};

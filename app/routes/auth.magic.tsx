import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { verifyMagicLinkAndCreateSession } from "../utils/auth-context.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const token = url.searchParams.get("token") || "";
  if (!token) {
    return new Response("Missing magic link token.", { status: 400 });
  }

  const result = await verifyMagicLinkAndCreateSession(token);
  if (!result.ok) {
    return new Response(result.error, { status: 401 });
  }

  const target = result.publishableKey
    ? `/pricing?key=${encodeURIComponent(result.publishableKey)}`
    : "/connect";

  return redirect(target, {
    headers: {
      "Set-Cookie": result.cookieHeader,
    },
  });
};

import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import prisma from "../db.server";
import { createDashboardSessionCookie } from "../utils/auth-context.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.DEV_AUTH_BYPASS !== "1"
  ) {
    throw new Response("Not Found", { status: 404 });
  }

  const user = await prisma.user.findUnique({
    where: { email: "dev@gimik.local" },
    include: {
      memberships: {
        take: 1,
        orderBy: { createdAt: "asc" },
      },
    },
  });

  const membership = user?.memberships[0];
  if (!user || !membership) {
    throw new Response("Dev seed user not found. Run scripts/seed-dev.ts", {
      status: 404,
    });
  }

  const cookie = await createDashboardSessionCookie(
    user.id,
    membership.tenantId,
    membership.role,
  );
  const url = new URL(request.url);
  const next = url.searchParams.get("next") || "/app";

  return redirect(next, {
    headers: {
      "Set-Cookie": cookie,
    },
  });
};

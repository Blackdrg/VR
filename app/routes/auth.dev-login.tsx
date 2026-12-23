import crypto from "node:crypto";
import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import prisma from "../db.server";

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

  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await prisma.authSession.create({
    data: {
      userId: user.id,
      tenantId: membership.tenantId,
      tokenHash,
      expiresAt,
    },
  });

  const url = new URL(request.url);
  const next = url.searchParams.get("next") || "/app";

  return redirect(next, {
    headers: {
      "Set-Cookie": `gimik_session=${rawToken}; Path=/; HttpOnly; SameSite=Lax`,
    },
  });
};

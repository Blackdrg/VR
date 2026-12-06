import { redirect, type ActionFunctionArgs } from "react-router";
import prisma from "../db.server";
import {
  SESSION_COOKIE_NAME,
  hashToken,
} from "../utils/auth-context.server";

function parseCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  const match = header.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export const action = async ({ request }: ActionFunctionArgs) => {
  const token = parseCookie(
    request.headers.get("Cookie"),
    SESSION_COOKIE_NAME,
  );
  if (token) {
    await prisma.authSession
      .deleteMany({ where: { tokenHash: hashToken(token) } })
      .catch(() => {});
  }

  return redirect("/login", {
    headers: {
      "Set-Cookie": `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
    },
  });
};

export const loader = async () => redirect("/login");

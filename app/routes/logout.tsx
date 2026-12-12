import { redirect, type ActionFunctionArgs } from "react-router";
import prisma from "../db.server";
import {
  SESSION_COOKIE_NAME,
  buildClearSessionCookieHeader,
  hashToken,
} from "../utils/auth-context.server";

function parseCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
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
      "Set-Cookie": buildClearSessionCookieHeader(),
    },
  });
};

export const loader = async () => redirect("/login");

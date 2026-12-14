import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { action as aiStudioAction } from "./app.ai";
import { resolveAdminContext } from "../utils/admin-session.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const ctx = await resolveAdminContext(request);
  const products = await prisma.productContext.findMany({
    where: { shopId: ctx.shop.id },
    orderBy: { updatedAt: "desc" },
    take: 50,
    select: {
      id: true,
      shopifyProductId: true,
      title: true,
    },
  });
  return Response.json({ products });
};

export const action = async (args: ActionFunctionArgs) => {
  const headers = new Headers(args.request.headers);
  headers.set("Accept", "application/json");
  const req = new Request(args.request, { headers });
  const res = await aiStudioAction({ ...args, request: req });
  if (res instanceof Response) return res;
  return Response.json(res);
};

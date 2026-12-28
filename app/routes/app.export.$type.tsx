import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { requireDashboardAuth } from "../services/auth.server";
import { ensureShopRecord, isGrowthOrAbove } from "../services/billing.server";
import { buildObjectionReport } from "../services/objection-intelligence.server";
import { authenticate } from "../shopify.server";
import {
  buildPlainText,
  buildSimpleJpg,
  buildSimplePdf,
} from "../utils/export-formats.server";

const BATCH_SIZE = 500;
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let str = value instanceof Date ? value.toISOString() : String(value);
  if (FORMULA_PREFIX.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toCsvRow(values: unknown[]): string {
  return `${values.map(escapeCsvCell).join(",")}\r\n`;
}

async function resolveExportShop(
  request: Request,
): Promise<{ id: string; planTier?: string | null }> {
  if (request.headers.get("Authorization")?.startsWith("Bearer ")) {
    const auth = await requireDashboardAuth(request);
    const shop = await prisma.shop.findFirst({
      where: { tenantId: auth.tenantId },
      select: { id: true, planTier: true },
    });
    if (!shop) throw new Response("Shop not found", { status: 404 });
    return shop;
  }

  try {
    const { session } = await authenticate.admin(request);
    const shop = await ensureShopRecord(session.shop);
    return { id: shop.id, planTier: (shop as { planTier?: string }).planTier };
  } catch {
    const auth = await requireDashboardAuth(request);
    const shop = await prisma.shop.findFirst({
      where: { tenantId: auth.tenantId },
      select: { id: true, planTier: true },
    });
    if (!shop) throw new Response("Shop not found", { status: 404 });
    return shop;
  }
}

async function* fetchExportBatches(
  type: string,
  shopId: string,
  since: Date,
  days: number,
): AsyncGenerator<Record<string, unknown>[]> {
  if (type === "objections") {
    const report = await buildObjectionReport(shopId, days);
    if (report.clusters.length > 0) {
      yield report.clusters.map((c) => ({
        theme: c.theme,
        questionCount: c.questionCount,
        fallbackCount: c.fallbackCount,
        negativeVoteCount: c.negativeVoteCount,
        pdpPatchSuggestion: c.pdpPatchSuggestion,
        sampleQuestions: c.sampleQuestions.join(" | "),
      }));
    }
    return;
  }

  let cursorId: string | undefined;

  while (true) {
    if (type === "questions") {
      const rows = await prisma.questionLog.findMany({
        where: { shopId, createdAt: { gte: since } },
        orderBy: { id: "asc" },
        take: BATCH_SIZE,
        ...(cursorId ? { skip: 1, cursor: { id: cursorId } } : {}),
        select: {
          id: true,
          createdAt: true,
          shopifyProductId: true,
          productTitle: true,
          questionText: true,
          answerText: true,
          wasCacheHit: true,
          helpfulVote: true,
          wasFallback: true,
          latencyMs: true,
        },
      });
      if (!rows.length) break;
      cursorId = rows[rows.length - 1].id;
      yield rows;
    } else if (type === "attribution") {
      const rows = await prisma.orderAttribution.findMany({
        where: { shopId, createdAt: { gte: since } },
        orderBy: { id: "asc" },
        take: BATCH_SIZE,
        ...(cursorId ? { skip: 1, cursor: { id: cursorId } } : {}),
        select: {
          id: true,
          createdAt: true,
          orderNumber: true,
          currencyCode: true,
          totalPrice: true,
          channel: true,
          attributedProductIds: true,
        },
      });
      if (!rows.length) break;
      cursorId = rows[rows.length - 1].id;
      yield rows;
    } else {
      break;
    }
  }
}

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const type = params.type ?? "";
  if (!["questions", "objections", "attribution", "tenant", "customer-data"].includes(type)) {
    return new Response("Invalid export type", { status: 400 });
  }

  if (type === "customer-data") {
    const ctx = await requireDashboardAuth(request);
    if (ctx.role !== "OWNER") {
      return new Response("Forbidden", { status: 403 });
    }
    const url = new URL(request.url);
    const requestId = url.searchParams.get("requestId") || "";
    const reqLog = await prisma.auditLog.findFirst({
      where: {
        id: requestId,
        tenantId: ctx.tenantId,
        action: "CUSTOMERS_DATA_REQUEST",
      },
    });
    if (!reqLog) {
      return new Response("Data request not found", { status: 404 });
    }
    const meta = reqLog.metadataJson ? JSON.parse(reqLog.metadataJson) : {};
    const variants: string[] = Array.isArray(meta.customerIdentifiers)
      ? meta.customerIdentifiers
      : [];
    const conversations =
      variants.length > 0
        ? await prisma.conversation.findMany({
            where: {
              tenantId: ctx.tenantId,
              externalUserId: { in: variants },
            },
            include: { messages: true },
          })
        : [];
    await prisma.auditLog.update({
      where: { id: reqLog.id },
      data: {
        metadataJson: JSON.stringify({
          ...meta,
          status: "FULFILLED",
          fulfilledAt: new Date().toISOString(),
        }),
      },
    });
    return new Response(
      JSON.stringify({ requestId: reqLog.id, shop: reqLog.resource, conversations }, null, 2),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="customer-data-${reqLog.id}.json"`,
        },
      },
    );
  }

  const exportShop = await resolveExportShop(request);
  const shopId = exportShop.id;
  if (
    type !== "tenant" &&
    exportShop.planTier &&
    !isGrowthOrAbove(exportShop.planTier)
  ) {
    return new Response(
      "Upgrade to Growth ($49/mo) to export analytics CSV/JSON.",
      { status: 403 },
    );
  }
  if (type === "tenant") {
    const [shop, products, faqs, questions, orders] = await Promise.all([
      prisma.shop.findUnique({ where: { id: shopId } }),
      prisma.productContext.findMany({ where: { shopId }, take: 500 }),
      prisma.faqCache.findMany({ where: { shopId }, take: 1000 }),
      prisma.questionLog.findMany({ where: { shopId }, take: 2000 }),
      prisma.orderAttribution.findMany({ where: { shopId }, take: 1000 }),
    ]);
    const dateStamp = new Date().toISOString().slice(0, 10);
    return new Response(
      JSON.stringify({ exportedAt: new Date().toISOString(), shop, products, faqs, questions, orders }, null, 2),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="gimik-tenant-${dateStamp}.json"`,
          "Cache-Control": "no-store",
        },
      },
    );
  }
  const url = new URL(request.url);
  const rawFormat = url.searchParams.get("format") ?? "csv";
  const format = (["csv", "json", "pdf", "jpg", "txt"].includes(rawFormat)
    ? rawFormat
    : "csv") as "csv" | "json" | "pdf" | "jpg" | "txt";
  const days = Math.min(
    Math.max(Number(url.searchParams.get("days") ?? 30), 1),
    365,
  );
  const since = new Date(Date.now() - days * 86_400_000);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `gimik-${type}-${dateStamp}.${format}`;

  if (format === "pdf" || format === "jpg" || format === "txt") {
    const rows: Record<string, unknown>[] = [];
    for await (const batch of fetchExportBatches(type, shopId, since, days)) {
      rows.push(...batch);
      if (rows.length >= BATCH_SIZE) break;
    }
    const title = `Gimik Export: ${type} (${dateStamp})`;
    const body =
      format === "pdf"
        ? buildSimplePdf(title, rows)
        : format === "jpg"
          ? buildSimpleJpg()
          : buildPlainText(title, rows);
    const contentType =
      format === "pdf"
        ? "application/pdf"
        : format === "jpg"
          ? "image/jpeg"
          : "text/plain; charset=utf-8";
    return new Response(body as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      try {
        let wroteHeader = false;
        let isFirstJsonRow = true;
        let headers: string[] = [];

        if (format === "json") {
          controller.enqueue(encoder.encode("["));
        }

        for await (const batch of fetchExportBatches(type, shopId, since, days)) {
          if (format === "csv") {
            if (!wroteHeader && batch.length > 0) {
              headers = Object.keys(batch[0]);
              controller.enqueue(encoder.encode(`\uFEFF${toCsvRow(headers)}`));
              wroteHeader = true;
            }
            for (const row of batch) {
              controller.enqueue(
                encoder.encode(toCsvRow(headers.map((h) => row[h]))),
              );
            }
          } else {
            for (const row of batch) {
              const prefix = isFirstJsonRow ? "" : ",";
              controller.enqueue(
                encoder.encode(`${prefix}${JSON.stringify(row)}`),
              );
              isFirstJsonRow = false;
            }
          }
        }

        if (format === "json") {
          controller.enqueue(encoder.encode("]"));
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type":
        format === "csv"
          ? "text/csv; charset=utf-8"
          : "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
};

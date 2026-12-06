import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import prisma from "../db.server";
import { ensureShopRecord } from "../services/billing.server";
import { buildObjectionReport } from "../services/objection-intelligence.server";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = await ensureShopRecord(session.shop);

  const [report, auditLogs] = await Promise.all([
    buildObjectionReport(shop.id, 7),
    prisma.auditLog.findMany({
      where: { shopId: shop.id },
      orderBy: { createdAt: "desc" },
      take: 15,
    }),
  ]);

  return { report, auditLogs };
};

export default function InsightsPage() {
  const { report, auditLogs } = useLoaderData<typeof loader>();

  return (
    <s-page heading="Objection Intelligence &amp; Audit Log">
      <s-button slot="secondary-actions" href="/app" variant="tertiary">
        ← Back to Dashboard
      </s-button>
      <s-button
        slot="secondary-actions"
        href="/app/export/objections?format=csv&days=30"
        variant="tertiary"
      >
        Export Objections CSV
      </s-button>
      <s-button
        slot="secondary-actions"
        href="/app/export/attribution?format=json&days=90"
        variant="tertiary"
      >
        Export GMV JSON
      </s-button>

      <s-section heading={`7-Day Objection Clusters (${report.analyzedQuestions} questions analyzed)`}>
        {report.clusters.length === 0 ? (
          <s-text tone="neutral">
            No shopper questions logged in the last 7 days yet.
          </s-text>
        ) : (
          <s-stack direction="block" gap="base">
            {report.clusters.map((cluster) => (
              <s-box
                key={cluster.theme}
                padding="base"
                borderWidth="base"
                borderRadius="base"
                background="subdued"
              >
                <s-stack direction="block" gap="small">
                  <s-stack direction="inline" gap="small">
                    <s-heading>{cluster.theme.replace(/_/g, " ")}</s-heading>
                    <s-badge tone="info">
                      {cluster.questionCount} questions
                    </s-badge>
                    {cluster.fallbackCount > 0 && (
                      <s-badge tone="warning">
                        {cluster.fallbackCount} fallbacks
                      </s-badge>
                    )}
                    {cluster.negativeVoteCount > 0 && (
                      <s-badge tone="critical">
                        {cluster.negativeVoteCount} negative votes
                      </s-badge>
                    )}
                  </s-stack>
                  <s-text>
                    <strong>PDP Patch Suggestion:</strong>{" "}
                    {cluster.pdpPatchSuggestion}
                  </s-text>
                  {cluster.sampleQuestions.length > 0 && (
                    <s-text tone="neutral">
                      Samples (PII redacted):{" "}
                      {cluster.sampleQuestions.join(" • ")}
                    </s-text>
                  )}
                </s-stack>
              </s-box>
            ))}
          </s-stack>
        )}
      </s-section>

      <s-section heading="Recent Audit Log">
        {auditLogs.length === 0 ? (
          <s-text tone="neutral">No audit events recorded yet.</s-text>
        ) : (
          <s-stack direction="block" gap="small">
            {auditLogs.map((log) => (
              <s-box
                key={log.id}
                padding="small"
                borderWidth="base"
                borderRadius="base"
              >
                <s-text>
                  <strong>{log.action}</strong> on {log.resource} by{" "}
                  {log.actor} ({new Date(log.createdAt).toLocaleString()})
                </s-text>
              </s-box>
            ))}
          </s-stack>
        )}
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};

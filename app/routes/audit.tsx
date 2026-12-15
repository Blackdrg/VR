import { useState } from "react";
import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
  MetaFunction,
} from "react-router";
import { Form, redirect, useLoaderData, useNavigation } from "react-router";
import {
  answerAuditPreviewQuestion,
  auditProductPageWithGemini,
  fetchAndExtractProductPage,
  validatePublicProductUrl,
  type ExtractedProductPage,
  type PdpAuditReport,
} from "../services/pdp-auditor.server";
import {
  checkGlobalAuditLlmCap,
  checkRateLimitAsync,
} from "../services/ratelimit.server";
import { getClientIp } from "../utils/proxy-hmac.server";

export const meta: MetaFunction<typeof loader> = ({ data }) => {
  const title = data?.report
    ? `PDP Audit: ${data.report.product.title} — 5 Missing Buying Doubts | Gimik AI`
    : "Free PDP Objection Auditor — Find 5 Missing Buying Doubts | Gimik AI";
  return [
    { title },
    {
      name: "description",
      content:
        "Paste any Shopify or WooCommerce product URL to uncover the 5 buying doubts costing you Add-to-Cart conversions, plus a live Gimik AI widget preview.",
    },
  ];
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const reqUrl = new URL(request.url);
  const rawTargetUrl = reqUrl.searchParams.get("url")?.trim() ?? "";

  if (!rawTargetUrl) {
    return {
      targetUrl: "",
      report: null as PdpAuditReport | null,
      error: null as string | null,
    };
  }

  const rate = await checkRateLimitAsync(
    `audit:${getClientIp(request)}`,
    10,
    3_600_000,
  );
  if (!rate.allowed) {
    return {
      targetUrl: rawTargetUrl,
      report: null as PdpAuditReport | null,
      error: "Hourly audit limit reached (10 audits/hour per IP). Please try again later.",
    };
  }

  const validation = validatePublicProductUrl(rawTargetUrl);
  if (!validation.ok) {
    return {
      targetUrl: rawTargetUrl,
      report: null as PdpAuditReport | null,
      error: validation.error,
    };
  }

  try {
    const product = await fetchAndExtractProductPage(validation.url);
    const globalCap = await checkGlobalAuditLlmCap();
    const report = globalCap.allowed
      ? await auditProductPageWithGemini(product)
      : await auditProductPageWithGemini({ ...product }).catch(() => null);
    if (!globalCap.allowed) {
      return {
        targetUrl: validation.url.toString(),
        report: null as PdpAuditReport | null,
        error: "Daily public audit limit reached. Please try again tomorrow or start a 14-day free trial.",
      };
    }
    return {
      targetUrl: validation.url.toString(),
      report,
      error: null as string | null,
    };
  } catch (err) {
    return {
      targetUrl: validation.url.toString(),
      report: null as PdpAuditReport | null,
      error:
        err instanceof Error
          ? err.message
          : "Unable to audit that product URL right now.",
    };
  }
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const rate = await checkRateLimitAsync(
    `audit-act:${getClientIp(request)}`,
    20,
    3_600_000,
  );
  if (!rate.allowed) {
    return new Response(
      JSON.stringify({ error: "Too many requests. Please wait a minute." }),
      { status: 429, headers: { "Content-Type": "application/json" } },
    );
  }

  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const body = (await request.json().catch(() => ({}))) as {
      intent?: string;
      question?: string;
      product?: ExtractedProductPage;
    };
    if (body.intent === "askPreview" && body.product && body.question) {
      const globalCap = await checkGlobalAuditLlmCap();
      if (!globalCap.allowed) {
        return new Response(
          JSON.stringify({
            error: "Daily public audit limit reached. Start a 14-day free trial for unlimited store Q&A.",
          }),
          { status: 429, headers: { "Content-Type": "application/json" } },
        );
      }
      const startedAt = Date.now();
      const result = await answerAuditPreviewQuestion(
        body.product,
        String(body.question).slice(0, 500),
      );
      return new Response(
        JSON.stringify({
          answer: result.answer,
          wasFallback: result.wasFallback,
          model: result.model,
          latencyMs: Date.now() - startedAt,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(JSON.stringify({ error: "Invalid request" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const formData = await request.formData();
  const rawUrl = String(formData.get("url") || "").trim();
  const validation = validatePublicProductUrl(rawUrl);
  if (!validation.ok) {
    return redirect(`/audit?url=${encodeURIComponent(rawUrl)}`);
  }
  return redirect(`/audit?url=${encodeURIComponent(validation.url.toString())}`);
};

export default function PdpAuditPage() {
  const { targetUrl, report, error } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const isAuditing = navigation.state !== "idle";

  const [copied, setCopied] = useState(false);
  const [previewQuestion, setPreviewQuestion] = useState(
    report?.missingDoubts[0]?.doubt ?? "",
  );
  const [previewAnswer, setPreviewAnswer] = useState<string | null>(
    report?.missingDoubts[0]?.suggestedAnswer ?? null,
  );
  const [previewMeta, setPreviewMeta] = useState<string | null>(
    report ? "Suggested PDP Answer" : null,
  );
  const [previewLoading, setPreviewLoading] = useState(false);

  const copyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const askLivePreview = async (questionText: string) => {
    if (!report || !questionText.trim() || previewLoading) return;
    setPreviewQuestion(questionText);
    setPreviewLoading(true);
    try {
      const res = await fetch("/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          intent: "askPreview",
          product: report.product,
          question: questionText.trim(),
        }),
      });
      const json = (await res.json()) as {
        answer?: string;
        model?: string;
        latencyMs?: number;
        error?: string;
      };
      if (json.answer) {
        setPreviewAnswer(json.answer);
        setPreviewMeta(`${json.model || "Gemini"} · ${json.latencyMs ?? 0}ms`);
      } else if (json.error) {
        setPreviewAnswer(json.error);
      }
    } catch {
      setPreviewAnswer("Unable to run live preview right now. Please try again.");
    } finally {
      setPreviewLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#f6f7fb",
        color: "#0f172a",
        fontFamily: "Inter, system-ui, -apple-system, sans-serif",
      }}
    >
      <header
        style={{
          background: "#ffffff",
          borderBottom: "1px solid #e2e8f0",
          padding: "14px 24px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <a
          href="/"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "10px",
            textDecoration: "none",
            color: "#0f172a",
            fontWeight: 700,
            fontSize: "16px",
          }}
        >
          <span
            style={{
              width: "28px",
              height: "28px",
              borderRadius: "8px",
              background: "linear-gradient(135deg, #4f46e5 0%, #6366f1 100%)",
              color: "#ffffff",
              display: "grid",
              placeItems: "center",
            }}
          >
            G
          </span>
          <span>Gimik AI · Free PDP Objection Auditor</span>
        </a>
        <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
          <a
            href="/"
            style={{ color: "#475569", textDecoration: "none", fontSize: "14px", fontWeight: 500 }}
          >
            Home
          </a>
          <a
            href="/connect"
            style={{
              padding: "8px 14px",
              borderRadius: "8px",
              background: "#4f46e5",
              color: "#ffffff",
              textDecoration: "none",
              fontSize: "13.5px",
              fontWeight: 600,
            }}
          >
            Start 14-Day Trial →
          </a>
        </div>
      </header>

      <main
        style={{
          maxWidth: "1080px",
          margin: "0 auto",
          padding: "36px 20px 64px",
          display: "flex",
          flexDirection: "column",
          gap: "28px",
        }}
      >
        <section style={{ textAlign: "center", maxWidth: "740px", margin: "0 auto" }}>
          <span
            style={{
              display: "inline-block",
              fontSize: "12px",
              fontWeight: 600,
              padding: "4px 12px",
              borderRadius: "999px",
              background: "#eef2ff",
              color: "#4338ca",
              border: "1px solid #c7d2fe",
              marginBottom: "12px",
            }}
          >
            Free Conversion Leak Scanner · Shopify &amp; WooCommerce
          </span>
          <h1 style={{ margin: "0 0 10px", fontSize: "clamp(26px, 3.6vw, 38px)", lineHeight: 1.15 }}>
            5 Buying Doubts Missing From Your Product Page
          </h1>
          <p style={{ margin: "0 0 20px", fontSize: "16px", color: "#475569", lineHeight: 1.5 }}>
            Paste any public product URL. Gimik AI scans the page copy and reveals the exact
            unanswered objections costing you Add-to-Cart conversions—plus a live widget preview.
          </p>

          <Form
            method="post"
            style={{
              display: "flex",
              gap: "8px",
              flexWrap: "wrap",
              background: "#ffffff",
              padding: "8px",
              borderRadius: "12px",
              border: "1px solid #cbd5e1",
              boxShadow: "0 4px 16px rgba(15, 23, 42, 0.06)",
            }}
          >
            <input
              type="url"
              name="url"
              defaultValue={targetUrl}
              required
              placeholder="https://store.com/products/your-bestseller"
              aria-label="Product URL"
              style={{
                flex: 1,
                minWidth: "220px",
                padding: "10px 12px",
                border: "none",
                outline: "none",
                fontSize: "14.5px",
              }}
            />
            <button
              type="submit"
              disabled={isAuditing}
              style={{
                padding: "10px 20px",
                borderRadius: "8px",
                background: "#4f46e5",
                color: "#ffffff",
                border: "none",
                fontSize: "14px",
                fontWeight: 600,
                cursor: isAuditing ? "wait" : "pointer",
              }}
            >
              {isAuditing ? "Scanning PDP..." : "Run Free Audit →"}
            </button>
          </Form>
        </section>

        {error && (
          <div
            style={{
              background: "#fef2f2",
              border: "1px solid #fecaca",
              color: "#991b1b",
              padding: "14px 18px",
              borderRadius: "10px",
              fontSize: "14px",
            }}
          >
            {error}
          </div>
        )}

        {report && (
          <>
            {/* Product Summary & Share Bar */}
            <section
              style={{
                background: "#ffffff",
                border: "1px solid #e2e8f0",
                borderRadius: "12px",
                padding: "20px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "16px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "16px", minWidth: "260px", flex: 1 }}>
                {report.product.imageUrl && (
                  <img
                    src={report.product.imageUrl}
                    alt={report.product.title}
                    style={{
                      width: "68px",
                      height: "68px",
                      objectFit: "cover",
                      borderRadius: "10px",
                      border: "1px solid #e2e8f0",
                    }}
                  />
                )}
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span
                      style={{
                        fontSize: "11.5px",
                        fontWeight: 600,
                        padding: "2px 8px",
                        borderRadius: "999px",
                        background: "#f1f5f9",
                        color: "#334155",
                      }}
                    >
                      {report.product.platformHint}
                    </span>
                    {report.product.price && (
                      <span style={{ fontSize: "13px", fontWeight: 600, color: "#0f172a" }}>
                        {report.product.currency ? `${report.product.currency} ` : ""}
                        {report.product.price}
                      </span>
                    )}
                  </div>
                  <h2 style={{ margin: "4px 0", fontSize: "19px" }}>{report.product.title}</h2>
                  <p style={{ margin: 0, fontSize: "13.5px", color: "#475569" }}>{report.summary}</p>
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" }}>
                <div
                  style={{
                    textAlign: "center",
                    padding: "10px 16px",
                    borderRadius: "10px",
                    background: report.overallScore >= 70 ? "#f0fdf4" : "#fffbeb",
                    border: `1px solid ${report.overallScore >= 70 ? "#bbf7d0" : "#fde68a"}`,
                  }}
                >
                  <div style={{ fontSize: "11px", fontWeight: 600, color: "#64748b", textTransform: "uppercase" }}>
                    PDP Clarity Score
                  </div>
                  <div style={{ fontSize: "24px", fontWeight: 800, color: "#0f172a" }}>
                    {report.overallScore}/100
                  </div>
                </div>
                <button
                  type="button"
                  onClick={copyShareLink}
                  style={{
                    padding: "10px 14px",
                    borderRadius: "8px",
                    border: "1px solid #cbd5e1",
                    background: "#ffffff",
                    fontSize: "13px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {copied ? "Shareable Link Copied ✓" : "Copy Shareable Report Link"}
                </button>
              </div>
            </section>

            {/* Two-Column Report + Live Interactive Widget Preview */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
                gap: "20px",
                alignItems: "start",
              }}
            >
              {/* Left: 5 Missing Buying Doubts */}
              <section style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                <h2 style={{ margin: 0, fontSize: "18px" }}>
                  5 Buying Doubts Missing From This Product Page
                </h2>
                {report.missingDoubts.map((item, idx) => (
                  <div
                    key={item.id}
                    style={{
                      background: "#ffffff",
                      border: "1px solid #e2e8f0",
                      borderRadius: "10px",
                      padding: "16px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                      <span
                        style={{
                          fontSize: "11.5px",
                          fontWeight: 700,
                          padding: "2px 9px",
                          borderRadius: "999px",
                          background: "#fef3c7",
                          color: "#92400e",
                        }}
                      >
                        #{idx + 1} · {item.category}
                      </span>
                      <button
                        type="button"
                        onClick={() => askLivePreview(item.doubt)}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "#4f46e5",
                          fontSize: "12.5px",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        Test in Live Widget →
                      </button>
                    </div>
                    <div style={{ fontSize: "15px", fontWeight: 700, color: "#0f172a" }}>
                      &ldquo;{item.doubt}&rdquo;
                    </div>
                    <div style={{ fontSize: "13px", color: "#475569", lineHeight: 1.45 }}>
                      <strong>Conversion impact:</strong> {item.whyItHurts}
                    </div>
                    <div
                      style={{
                        fontSize: "13px",
                        color: "#1e293b",
                        background: "#f8fafc",
                        borderLeft: "3px solid #4f46e5",
                        padding: "8px 10px",
                        borderRadius: "4px",
                      }}
                    >
                      <strong>Gimik Fix:</strong> {item.suggestedAnswer}
                    </div>
                  </div>
                ))}
              </section>

              {/* Right: Live Interactive Gimik AI PDP Widget Preview */}
              <section
                style={{
                  background: "#ffffff",
                  border: "2px solid #4f46e5",
                  borderRadius: "12px",
                  padding: "20px",
                  boxShadow: "0 8px 24px rgba(79, 70, 229, 0.1)",
                  position: "sticky",
                  top: "20px",
                }}
              >
                <div style={{ fontSize: "11.5px", fontWeight: 700, color: "#4f46e5", textTransform: "uppercase", marginBottom: "6px" }}>
                  Live Interactive PDP Preview
                </div>
                <h3 style={{ margin: "0 0 12px", fontSize: "16px" }}>
                  Have a question about {report.product.title}?
                </h3>

                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "12px" }}>
                  {report.missingDoubts.slice(0, 3).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => askLivePreview(d.doubt)}
                      style={{
                        padding: "6px 10px",
                        borderRadius: "999px",
                        border: "1px solid #e2e8f0",
                        background: "#f8fafc",
                        fontSize: "12px",
                        cursor: "pointer",
                        textAlign: "left",
                      }}
                    >
                      {d.category}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    askLivePreview(previewQuestion);
                  }}
                  style={{ display: "flex", gap: "8px", marginBottom: "14px" }}
                >
                  <input
                    type="text"
                    value={previewQuestion}
                    onChange={(e) => setPreviewQuestion(e.target.value)}
                    placeholder="Ask anything about this product..."
                    style={{
                      flex: 1,
                      padding: "10px 12px",
                      borderRadius: "8px",
                      border: "1px solid #cbd5e1",
                      fontSize: "13.5px",
                    }}
                  />
                  <button
                    type="submit"
                    disabled={previewLoading || !previewQuestion.trim()}
                    style={{
                      padding: "10px 16px",
                      borderRadius: "8px",
                      background: "#111827",
                      color: "#ffffff",
                      border: "none",
                      fontSize: "13.5px",
                      fontWeight: 600,
                      cursor: previewLoading ? "wait" : "pointer",
                    }}
                  >
                    {previewLoading ? "..." : "Ask"}
                  </button>
                </form>

                {previewAnswer && (
                  <div
                    style={{
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      borderRadius: "8px",
                      padding: "12px 14px",
                      fontSize: "13.5px",
                      lineHeight: 1.5,
                    }}
                  >
                    {previewMeta && (
                      <div style={{ fontSize: "11px", fontWeight: 600, color: "#4f46e5", marginBottom: "4px" }}>
                        {previewMeta}
                      </div>
                    )}
                    <p style={{ margin: 0 }}>{previewAnswer}</p>
                  </div>
                )}

                <div
                  style={{
                    marginTop: "16px",
                    paddingTop: "14px",
                    borderTop: "1px solid #f1f5f9",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                  }}
                >
                  <div style={{ fontSize: "12.5px", color: "#475569" }}>
                    Deploy this exact widget + FAQPage SEO schema on your store in 60 seconds.
                  </div>
                  <a
                    href="/connect"
                    style={{
                      display: "block",
                      textAlign: "center",
                      padding: "11px 16px",
                      borderRadius: "8px",
                      background: "#4f46e5",
                      color: "#ffffff",
                      textDecoration: "none",
                      fontSize: "14px",
                      fontWeight: 600,
                    }}
                  >
                    Fix These 5 Leaks Free (14-Day Trial) →
                  </a>
                </div>
              </section>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

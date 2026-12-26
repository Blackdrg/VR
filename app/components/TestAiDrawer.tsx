import { useEffect, useState } from "react";
import { Bot, CheckCircle2, Loader2, Pin, Sparkles, X, Zap } from "lucide-react";

interface DrawerProduct {
  id: string;
  shopifyProductId: string;
  title: string;
}

interface SandboxResponse {
  ok: boolean;
  message?: string;
  sandboxReply?: string;
  sandboxModel?: string;
  sandboxLatencyMs?: number;
  sandboxFallback?: boolean;
  sandboxProductId?: string;
  sandboxQuestion?: string;
}

export function TestAiDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [products, setProducts] = useState<DrawerProduct[]>([]);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [question, setQuestion] = useState("");
  const [bypassCache, setBypassCache] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pinning, setPinning] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [result, setResult] = useState<SandboxResponse | null>(null);

  useEffect(() => {
    if (!open || products.length > 0) return;
    fetch("/api/admin/sandbox")
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { products?: DrawerProduct[] } | null) => {
        if (json?.products && json.products.length > 0) {
          setProducts(json.products);
          setSelectedProductId(json.products[0].id);
        }
      })
      .catch(() => {});
  }, [open, products.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const runTest = async (qOverride?: string) => {
    const q = (qOverride ?? question).trim();
    if (!q || loading) return;
    setQuestion(q);
    setLoading(true);
    setPinned(false);
    try {
      const fd = new FormData();
      fd.set("intent", "testSandbox");
      fd.set("productId", selectedProductId);
      fd.set("question", q);
      if (bypassCache) fd.set("bypassCache", "on");
      const res = await fetch("/api/admin/sandbox", {
        method: "POST",
        headers: { Accept: "application/json" },
        body: fd,
      });
      const json = (await res.json()) as SandboxResponse;
      setResult(json);
    } catch {
      setResult({ ok: false, message: "Network error running AI test." });
    } finally {
      setLoading(false);
    }
  };

  const handlePin = async () => {
    if (!result?.sandboxReply || !result.sandboxQuestion || pinning || pinned) return;
    setPinning(true);
    try {
      const fd = new FormData();
      fd.set("intent", "pinAnswer");
      fd.set("shopifyProductId", result.sandboxProductId || "STOREWIDE");
      fd.set("question", result.sandboxQuestion);
      fd.set("answer", result.sandboxReply);
      const res = await fetch("/api/admin/sandbox", {
        method: "POST",
        headers: { Accept: "application/json" },
        body: fd,
      });
      if (res.ok) setPinned(true);
    } finally {
      setPinning(false);
    }
  };

  return (
    <div
      className="gimik-drawer-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="gimik-drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Test AI Drawer"
      >
        {/* Sleek AI Gradient Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "16px 20px",
            background: "linear-gradient(135deg, var(--p-color-bg-surface-info) 0%, var(--p-color-text) 60%, var(--p-color-bg-surface) 100%)",
            borderBottom: "1px solid rgba(99, 102, 241, 0.16)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span
              style={{
                width: "32px",
                height: "32px",
                borderRadius: "8px",
                background: "var(--p-color-bg-fill-brand)",
                color: "var(--p-color-bg-surface)",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Sparkles size={16} />
            </span>
            <div>
              <div style={{ fontSize: "15px", fontWeight: 700, color: "var(--p-color-text)" }}>
                Quick Test AI
              </div>
              <div style={{ fontSize: "12px", color: "var(--p-color-text-secondary)" }}>
                Live grounded simulator · Esc to close
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Test AI drawer"
            className="gimik-btn-secondary"
            style={{ padding: "6px", width: "32px", height: "32px" }}
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: "18px 20px", display: "flex", flexDirection: "column", gap: "14px", flex: 1 }}>
          <label style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--p-color-text)" }}>
            Product Context
            <select
              className="gimik-select"
              value={selectedProductId}
              onChange={(e) => setSelectedProductId(e.target.value)}
              style={{ marginTop: "6px" }}
            >
              {products.length === 0 ? (
                <option value="">Storewide Context</option>
              ) : (
                products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))
              )}
            </select>
          </label>

          {/* Full-Height Interactive Chat Response Stage */}
          <div
            className="gimik-inset-panel"
            style={{
              flex: 1,
              minHeight: "240px",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: "12px",
              background: "var(--p-color-bg-surface-secondary)",
            }}
          >
            {!result && !loading ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "12px", margin: "auto 0", textAlign: "center", padding: "12px" }}>
                <div
                  style={{
                    width: "40px",
                    height: "40px",
                    borderRadius: "10px",
                    background: "var(--p-color-bg-surface-info)",
                    color: "var(--p-color-bg-fill-brand)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    margin: "0 auto",
                  }}
                >
                  <Bot size={20} />
                </div>
                <div>
                  <div style={{ fontSize: "14px", fontWeight: 700, color: "var(--p-color-text)" }}>
                    Ready to simulate a shopper question
                  </div>
                  <div style={{ fontSize: "12.5px", color: "var(--p-color-text-secondary)", marginTop: "4px" }}>
                    Pick a prompt below or type any pre-purchase question.
                  </div>
                </div>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", justifyContent: "center" }}>
                  {["Is this waterproof?", "What is the return policy?", "Does it run true to size?"].map(
                    (chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => runTest(chip)}
                        className="gimik-btn-secondary"
                        style={{ borderRadius: "999px", padding: "5px 11px", fontSize: "12px" }}
                      >
                        {chip}
                      </button>
                    ),
                  )}
                </div>
              </div>
            ) : loading ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px", padding: "8px" }}>
                <div className="gimik-skeleton" style={{ height: "18px", width: "45%" }} />
                <div className="gimik-skeleton" style={{ height: "14px", width: "92%" }} />
                <div className="gimik-skeleton" style={{ height: "14px", width: "78%" }} />
              </div>
            ) : result?.ok && result.sandboxReply ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                <div
                  style={{
                    alignSelf: "flex-end",
                    maxWidth: "88%",
                    padding: "9px 13px",
                    borderRadius: "12px 12px 2px 12px",
                    background: "var(--p-color-bg-fill-brand)",
                    color: "var(--p-color-bg-surface)",
                    fontSize: "13px",
                    fontWeight: 500,
                  }}
                >
                  {result.sandboxQuestion || question}
                </div>
                <div
                  style={{
                    alignSelf: "flex-start",
                    maxWidth: "94%",
                    padding: "12px 14px",
                    borderRadius: "12px 12px 12px 2px",
                    background: "var(--p-color-bg-surface)",
                    border: "1px solid var(--g-border)",
                    boxShadow: "var(--g-shadow-sm)",
                    display: "flex",
                    flexDirection: "column",
                    gap: "10px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px" }}>
                    <span className={`gimik-pill-badge ${result.sandboxModel === "CACHE_HIT" ? "is-success" : "is-indigo"}`}>
                      <Zap size={11} />
                      {result.sandboxModel}
                    </span>
                    <span style={{ fontSize: "11.5px", color: "var(--p-color-text-secondary)", fontVariantNumeric: "tabular-nums" }}>
                      {result.sandboxLatencyMs} ms
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: "13.5px", lineHeight: 1.55, color: "var(--p-color-text)" }}>
                    {result.sandboxReply}
                  </p>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", paddingTop: "6px", borderTop: "1px solid var(--g-border)" }}>
                    <span className="gimik-pill-badge is-neutral">Grounded in Catalog</span>
                    <button
                      type="button"
                      disabled={pinned || pinning}
                      onClick={handlePin}
                      className="gimik-btn-secondary"
                      style={{
                        padding: "5px 10px",
                        fontSize: "12px",
                        borderColor: pinned ? "var(--p-color-text)" : undefined,
                        background: pinned ? "var(--p-color-text)" : undefined,
                        color: pinned ? "var(--p-color-text)" : undefined,
                      }}
                    >
                      {pinned ? <CheckCircle2 size={13} /> : <Pin size={13} />}
                      {pinned ? "Pinned ✓" : "Pin to FAQ"}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ color: "var(--p-color-text)", fontSize: "13px", padding: "8px" }}>
                {result?.message || "Unable to generate answer."}
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              runTest();
            }}
            style={{ display: "flex", flexDirection: "column", gap: "10px" }}
          >
            <textarea
              rows={2}
              className="gimik-textarea"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask any shopper question..."
              maxLength={500}
            />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
              <label className="gimik-switch-row" style={{ fontSize: "12px", fontWeight: 500, color: "var(--p-color-text-secondary)" }}>
                <span className="gimik-switch">
                  <input
                    type="checkbox"
                    checked={bypassCache}
                    onChange={(e) => setBypassCache(e.target.checked)}
                  />
                  <span className="gimik-switch-track">
                    <span className="gimik-switch-thumb" />
                  </span>
                </span>
                Bypass L1/L2 cache
              </label>
              <button
                type="submit"
                disabled={loading || !question.trim()}
                className="gimik-btn-primary"
              >
                {loading ? <Loader2 size={14} className="gimik-spin" /> : <Sparkles size={14} />}
                {loading ? "Thinking..." : "Ask AI"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

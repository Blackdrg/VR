import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Pin, Sparkles, X, Zap } from "lucide-react";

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
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "16px 20px",
            borderBottom: "1px solid var(--g-border)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Sparkles size={16} color="#0f766e" />
            <div>
              <div style={{ fontSize: "15px", fontWeight: 700, color: "#0f172a" }}>
                Quick Test AI
              </div>
              <div style={{ fontSize: "12px", color: "#64748b" }}>
                Test live grounded answers from anywhere (Esc to close)
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Test AI drawer"
            style={{
              width: "32px",
              height: "32px",
              borderRadius: "8px",
              border: "1px solid #e2e8f0",
              background: "#ffffff",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "14px", flex: 1 }}>
          <label style={{ fontSize: "12.5px", fontWeight: 600, color: "#0f172a" }}>
            Product Context
            <select
              value={selectedProductId}
              onChange={(e) => setSelectedProductId(e.target.value)}
              style={{
                width: "100%",
                marginTop: "6px",
                padding: "9px 10px",
                borderRadius: "8px",
                border: "1px solid #d1d5db",
                background: "#ffffff",
                fontSize: "13px",
              }}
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

          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            {["Is this waterproof?", "What is the return policy?", "Does it run true to size?"].map(
              (chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => runTest(chip)}
                  style={{
                    padding: "5px 10px",
                    borderRadius: "999px",
                    border: "1px solid #e2e8f0",
                    background: "#f8fafc",
                    fontSize: "12px",
                    color: "#334155",
                    cursor: "pointer",
                  }}
                >
                  {chip}
                </button>
              ),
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
              rows={3}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask any shopper question..."
              maxLength={500}
              style={{
                width: "100%",
                padding: "10px",
                borderRadius: "8px",
                border: "1px solid #d1d5db",
                fontSize: "13px",
                boxSizing: "border-box",
                resize: "vertical",
              }}
            />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "#475569" }}>
                <input
                  type="checkbox"
                  checked={bypassCache}
                  onChange={(e) => setBypassCache(e.target.checked)}
                />
                Bypass L1/L2 cache (fresh LLM)
              </label>
              <button
                type="submit"
                disabled={loading || !question.trim()}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "9px 16px",
                  borderRadius: "8px",
                  border: "none",
                  background: "#0f172a",
                  color: "#ffffff",
                  fontSize: "13px",
                  fontWeight: 600,
                  cursor: loading ? "wait" : "pointer",
                  opacity: loading || !question.trim() ? 0.65 : 1,
                }}
              >
                {loading ? <Loader2 size={14} className="gimik-spin" /> : <Sparkles size={14} />}
                {loading ? "Thinking..." : "Ask AI"}
              </button>
            </div>
          </form>

          {result && (
            <div className="gimik-inset-panel" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {result.ok && result.sandboxReply ? (
                <>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px" }}>
                    <span className={`gimik-pill-badge ${result.sandboxModel === "CACHE_HIT" ? "is-success" : "is-neutral"}`}>
                      <Zap size={11} />
                      {result.sandboxModel}
                    </span>
                    <span style={{ fontSize: "11.5px", color: "#64748b", fontVariantNumeric: "tabular-nums" }}>
                      {result.sandboxLatencyMs} ms
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: "13.5px", lineHeight: 1.55, color: "#0f172a" }}>
                    {result.sandboxReply}
                  </p>
                  <div style={{ display: "flex", justifyContent: "flex-end" }}>
                    <button
                      type="button"
                      disabled={pinned || pinning}
                      onClick={handlePin}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        padding: "6px 10px",
                        borderRadius: "6px",
                        border: pinned ? "1px solid #86efac" : "1px solid #d1d5db",
                        background: pinned ? "#f0fdf4" : "#ffffff",
                        color: pinned ? "#166534" : "#0f172a",
                        fontSize: "12px",
                        fontWeight: 600,
                        cursor: pinned ? "default" : "pointer",
                      }}
                    >
                      {pinned ? <CheckCircle2 size={13} /> : <Pin size={13} />}
                      {pinned ? "Pinned ✓" : "Pin to FAQ"}
                    </button>
                  </div>
                </>
              ) : (
                <div style={{ color: "#991b1b", fontSize: "13px" }}>
                  {result.message || "Unable to generate answer."}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

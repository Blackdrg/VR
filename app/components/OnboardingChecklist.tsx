import { Link } from "react-router";

export interface OnboardingState {
  storeConnected: boolean;
  catalogSynced: boolean;
  widgetEnabled: boolean;
  testedFirstQuestion: boolean;
  themeEditorUrl?: string;
}

export function OnboardingChecklist({ state }: { state: OnboardingState }) {
  const steps = [
    {
      id: "connect",
      title: "Connect your store",
      done: state.storeConnected,
      ctaLabel: "Manage connection",
      to: "/connect",
      external: false,
    },
    {
      id: "sync",
      title: "Sync product catalog & policies",
      done: state.catalogSynced,
      ctaLabel: "Run initial sync",
      to: "/app?sync=1",
      external: false,
    },
    {
      id: "test",
      title: "Test a question in the AI Sandbox",
      done: state.testedFirstQuestion,
      ctaLabel: "Open Sandbox",
      to: "/app/sandbox",
      external: false,
    },
    {
      id: "publish",
      title: "Enable widget on your storefront",
      done: state.widgetEnabled,
      ctaLabel: state.themeEditorUrl ? "Open Theme Editor" : "Customize Widget",
      to: state.themeEditorUrl ?? "/app/customize",
      external: Boolean(state.themeEditorUrl),
    },
  ];

  const completed = steps.filter((s) => s.done).length;
  if (completed === steps.length) return null;

  return (
    <section
      style={{
        borderRadius: "10px",
        border: "1px solid #e5e7eb",
        background: "#fff",
        padding: "16px",
        marginBottom: "16px",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: "10px",
        }}
      >
        <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 600 }}>
          Launch Checklist
        </h2>
        <span style={{ fontSize: "12px", color: "#6b7280", fontWeight: 600 }}>
          {completed} of {steps.length} complete
        </span>
      </div>
      <div
        style={{
          height: "8px",
          width: "100%",
          background: "#f3f4f6",
          borderRadius: "999px",
          overflow: "hidden",
          marginBottom: "12px",
        }}
      >
        <div
          style={{
            height: "100%",
            width: `${(completed / steps.length) * 100}%`,
            background: "#059669",
          }}
        />
      </div>
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {steps.map((step) => (
          <li
            key={step.id}
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "8px 0",
              borderTop: "1px solid #f3f4f6",
            }}
          >
            <span
              style={{
                fontSize: "14px",
                color: step.done ? "#9ca3af" : "#111827",
                textDecoration: step.done ? "line-through" : "none",
              }}
            >
              {step.done ? "✓ " : "○ "}
              {step.title}
            </span>
            {!step.done &&
              (step.external ? (
                <a
                  href={step.to}
                  target="_blank"
                  rel="noreferrer"
                  style={{ fontSize: "13px", fontWeight: 600, color: "#4f46e5" }}
                >
                  {step.ctaLabel} →
                </a>
              ) : (
                <Link
                  to={step.to}
                  style={{ fontSize: "13px", fontWeight: 600, color: "#4f46e5" }}
                >
                  {step.ctaLabel} →
                </Link>
              ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

import { useState } from "react";

export interface SetupStep {
  id: string;
  label: string;
  done: boolean;
  href: string;
}

export function SetupGuide({ steps }: { steps: SetupStep[] }) {
  const [dismissed, setDismissed] = useState(false);
  const allDone = steps.every((s) => s.done);

  if (dismissed || allDone) return null;

  const completed = steps.filter((s) => s.done).length;

  return (
    <section
      style={{
        background: "var(--gimik-surface)",
        border: "1px solid var(--gimik-border)",
        borderRadius: "var(--gimik-radius-lg)",
        padding: "16px 20px",
        marginBottom: "16px",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "16px", color: "var(--gimik-ink)" }}>
            Setup guide ({completed}/{steps.length} complete)
          </h2>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          style={{
            background: "transparent",
            border: "1px solid var(--gimik-border)",
            borderRadius: "var(--gimik-radius-sm)",
            padding: "4px 10px",
            fontSize: "12px",
            color: "var(--gimik-muted)",
            cursor: "pointer",
          }}
        >
          Dismiss
        </button>
      </div>
      <ol style={{ margin: 0, paddingLeft: "20px", display: "grid", gap: "8px" }}>
        {steps.map((step) => (
          <li key={step.id} style={{ fontSize: "14px", color: step.done ? "var(--gimik-muted)" : "var(--gimik-ink)" }}>
            <a href={step.href} style={{ color: step.done ? "var(--gimik-muted)" : "var(--gimik-accent)", textDecoration: step.done ? "line-through" : "none" }}>
              {step.label}
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}

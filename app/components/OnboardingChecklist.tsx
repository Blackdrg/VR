import { useState } from "react";
import { Link } from "react-router";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Rocket,
} from "lucide-react";

export interface OnboardingState {
  storeConnected: boolean;
  catalogSynced: boolean;
  widgetEnabled: boolean;
  testedFirstQuestion: boolean;
  storefrontPingVerified?: boolean;
  themeEditorUrl?: string;
  floatingLauncherUrl?: string;
}

export function OnboardingChecklist({ state }: { state: OnboardingState }) {
  const [collapsed, setCollapsed] = useState(false);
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
      ctaLabel: "Sync catalog",
      to: "/app/knowledge",
      external: false,
    },
    {
      id: "test",
      title: "Test a question in AI Studio",
      done: state.testedFirstQuestion,
      ctaLabel: "Open AI Studio",
      to: "/app/knowledge?tab=ai",
      external: false,
    },
    {
      id: "publish",
      title: state.storefrontPingVerified
        ? "Enable widget on your storefront (Live ping verified)"
        : "Enable widget on your storefront",
      done: Boolean(state.storefrontPingVerified),
      ctaLabel: state.floatingLauncherUrl
        ? "Activate 1-Click in Theme Editor"
        : state.themeEditorUrl
          ? "Open Theme Editor"
          : "Configure Widget",
      to: state.floatingLauncherUrl ?? state.themeEditorUrl ?? "/app/channels",
      external: Boolean(state.floatingLauncherUrl ?? state.themeEditorUrl),
    },
  ];

  const completed = steps.filter((s) => s.done).length;
  if (completed === steps.length) return null;

  return (
    <section
      style={{
        borderRadius: "10px",
        border: "1px solid var(--p-color-border)",
        background: "var(--p-color-bg-surface)",
        padding: "16px",
        marginBottom: "16px",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: collapsed ? 0 : "10px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Rocket size={16} color="var(--p-color-text)" />
          <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 600 }}>
            Launch Checklist
          </h2>
          <span
            style={{
              fontSize: "12px",
              color: "var(--p-color-text-secondary)",
              background: "var(--p-color-bg-surface-secondary)",
              padding: "2px 8px",
              borderRadius: "999px",
              fontWeight: 600,
            }}
          >
            {completed} of {steps.length} complete
          </span>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          aria-expanded={!collapsed}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            background: "transparent",
            border: "1px solid var(--p-color-border)",
            borderRadius: "6px",
            padding: "4px 8px",
            fontSize: "12px",
            color: "var(--p-color-text)",
            cursor: "pointer",
          }}
        >
          {collapsed ? "Expand" : "Collapse"}
          {collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
      </div>

      {!collapsed && (
        <>
          <div
            style={{
              height: "6px",
              width: "100%",
              background: "var(--p-color-bg-surface-secondary)",
              borderRadius: "999px",
              overflow: "hidden",
              marginBottom: "12px",
            }}
          >
            <div
              style={{
                height: "100%",
                width: `${(completed / steps.length) * 100}%`,
                background: "var(--p-color-text)",
                transition: "width 0.2s ease",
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
                  borderTop: "1px solid var(--p-color-bg-surface-secondary)",
                }}
              >
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "8px",
                    fontSize: "14px",
                    color: step.done ? "var(--p-color-text)" : "var(--p-color-text)",
                    textDecoration: step.done ? "line-through" : "none",
                  }}
                >
                  {step.done ? (
                    <CheckCircle2 size={16} color="var(--p-color-text)" />
                  ) : (
                    <Circle size={16} color="var(--p-color-text)" />
                  )}
                  {step.title}
                </span>
                {!step.done &&
                  (step.external ? (
                    <a
                      href={step.to}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        fontSize: "13px",
                        fontWeight: 600,
                        color: "var(--p-color-text)",
                        textDecoration: "none",
                        border: "1px solid var(--p-color-border-strong)",
                        borderRadius: "6px",
                        padding: "4px 10px",
                      }}
                    >
                      {step.ctaLabel}
                    </a>
                  ) : (
                    <Link
                      to={step.to}
                      style={{
                        fontSize: "13px",
                        fontWeight: 600,
                        color: "var(--p-color-text)",
                        textDecoration: "none",
                        border: "1px solid var(--p-color-border-strong)",
                        borderRadius: "6px",
                        padding: "4px 10px",
                      }}
                    >
                      {step.ctaLabel}
                    </Link>
                  ))}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

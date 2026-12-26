import { createElement, useEffect } from "react";
import { useBlocker } from "react-router";
import type { AppShellMode } from "./ui";

export function SaveBar({
  shell,
  dirty,
  saving,
  onSave,
  onDiscard,
}: {
  shell: AppShellMode;
  dirty: boolean;
  saving?: boolean;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const blocker = useBlocker(dirty);

  useEffect(() => {
    if (shell !== "SHOPIFY" || typeof window === "undefined") return;
    const sb = (window as unknown as { shopify?: { saveBar?: { show: (id: string) => void; hide: (id: string) => void } } }).shopify?.saveBar;
    if (!sb) return;
    if (dirty) sb.show("gimik-save-bar");
    else sb.hide("gimik-save-bar");
  }, [shell, dirty]);

  useEffect(() => {
    if (blocker.state === "blocked") {
      const leave = window.confirm("You have unsaved changes. Leave without saving?");
      if (leave) blocker.proceed();
      else blocker.reset();
    }
  }, [blocker]);

  useEffect(() => {
    if (!dirty || typeof window === "undefined") return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  if (shell === "SHOPIFY") {
    return createElement(
      "ui-save-bar",
      { id: "gimik-save-bar" },
      createElement(
        "button",
        { variant: "primary", onClick: onSave, disabled: saving } as Record<string, unknown>,
        saving ? "Saving..." : "Save",
      ),
      createElement("button", { onClick: onDiscard, disabled: saving }, "Discard"),
    );
  }

  if (!dirty) return null;

  return (
    <div
      role="region"
      aria-label="Unsaved changes"
      style={{
        position: "sticky",
        bottom: "16px",
        background: "var(--gimik-ink)",
        color: "var(--gimik-surface)",
        padding: "12px 16px",
        borderRadius: "var(--gimik-radius-md)",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: "12px",
        zIndex: 50,
      }}
    >
      <span style={{ fontSize: "14px" }}>You have unsaved changes</span>
      <div style={{ display: "flex", gap: "8px" }}>
        <button
          type="button"
          onClick={onDiscard}
          disabled={saving}
          style={{
            padding: "6px 12px",
            borderRadius: "var(--gimik-radius-sm)",
            border: "1px solid var(--gimik-border)",
            background: "transparent",
            color: "var(--gimik-surface)",
            cursor: "pointer",
          }}
        >
          Discard
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={saving}
          style={{
            padding: "6px 12px",
            borderRadius: "var(--gimik-radius-sm)",
            border: 0,
            background: "var(--gimik-accent)",
            color: "var(--gimik-surface)",
            cursor: "pointer",
            fontWeight: 600,
          }}
        >
          {saving ? "Saving..." : "Save"}
        </button>
      </div>
    </div>
  );
}

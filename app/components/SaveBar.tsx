import { useEffect } from "react";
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
  useEffect(() => {
    if (!dirty || typeof window === "undefined") return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  if (!dirty) return null;

  if (shell === "SHOPIFY") {
    return (
      <ui-save-bar id="gimik-save-bar" open>
        <button variant="primary" onClick={onSave} disabled={saving}>
          {saving ? "Saving..." : "Save"}
        </button>
        <button onClick={onDiscard} disabled={saving}>
          Discard
        </button>
      </ui-save-bar>
    );
  }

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

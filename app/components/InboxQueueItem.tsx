import { StatusBadge, type AppShellMode } from "./ui";

export interface InboxItem {
  id: string;
  productTitle: string;
  question: string;
  answer: string | null;
  sourceLabel?: string | null;
  status: "UNANSWERED" | "ANSWERED" | "PINNED";
}

export function InboxQueueItem({
  shell,
  item,
  onApprove,
  onPin,
}: {
  shell: AppShellMode;
  item: InboxItem;
  onApprove?: (id: string) => void;
  onPin?: (id: string) => void;
}) {
  const tone =
    item.status === "UNANSWERED"
      ? "warning"
      : item.status === "PINNED"
        ? "success"
        : "neutral";

  return (
    <article
      style={{
        background: "var(--gimik-surface)",
        border: "1px solid var(--gimik-border)",
        borderRadius: "var(--gimik-radius-md)",
        padding: "16px",
        display: "grid",
        gap: "8px",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
        <strong style={{ fontSize: "14px", color: "var(--gimik-ink)" }}>{item.productTitle}</strong>
        <StatusBadge shell={shell} tone={tone}>
          {item.status}
        </StatusBadge>
      </div>
      <p style={{ margin: 0, fontSize: "14px", color: "var(--gimik-ink)" }}>{item.question}</p>
      {item.answer ? (
        <p style={{ margin: 0, fontSize: "13px", color: "var(--gimik-muted)" }}>{item.answer}</p>
      ) : null}
      <p style={{ margin: 0, fontSize: "12px", color: "var(--gimik-muted)" }}>
        Source: {item.sourceLabel || "Not recorded"}
      </p>
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        {onApprove ? (
          <button
            type="button"
            onClick={() => onApprove(item.id)}
            style={{
              padding: "6px 12px",
              borderRadius: "var(--gimik-radius-sm)",
              border: "1px solid var(--gimik-border)",
              background: "var(--gimik-surface)",
              color: "var(--gimik-ink)",
              cursor: "pointer",
            }}
          >
            Approve for storefront
          </button>
        ) : null}
        {onPin ? (
          <button
            type="button"
            onClick={() => onPin(item.id)}
            style={{
              padding: "6px 12px",
              borderRadius: "var(--gimik-radius-sm)",
              border: 0,
              background: "var(--gimik-accent)",
              color: "var(--gimik-surface)",
              cursor: "pointer",
            }}
          >
            Pin FAQ
          </button>
        ) : null}
      </div>
    </article>
  );
}

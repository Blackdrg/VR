import type { ReactNode } from "react";
import { useOutletContext } from "react-router";

export type AppShellMode = "SHOPIFY" | "STANDALONE";

export function useShellMode(): AppShellMode {
  const ctx = useOutletContext<{ shellMode?: AppShellMode } | null>();
  return ctx?.shellMode ?? "STANDALONE";
}

export function PageHeader({
  shell,
  title,
  subtitle,
  backHref,
  primaryAction,
}: {
  shell: AppShellMode;
  title: string;
  subtitle?: string;
  backHref?: string;
  primaryAction?: ReactNode;
}) {
  if (shell === "SHOPIFY") {
    return (
      <s-section>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
          <div>
            {backHref ? <s-link href={backHref}>Back</s-link> : null}
            <s-heading>{title}</s-heading>
            {subtitle ? <s-text tone="neutral">{subtitle}</s-text> : null}
          </div>
          {primaryAction}
        </div>
      </s-section>
    );
  }

  return (
    <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "16px", marginBottom: "24px" }}>
      <div>
        {backHref ? (
          <a href={backHref} style={{ color: "var(--gimik-accent)", textDecoration: "none", fontSize: "14px" }}>
            ← Back
          </a>
        ) : null}
        <h1 style={{ margin: "4px 0 0", fontSize: "24px", color: "var(--gimik-ink)" }}>{title}</h1>
        {subtitle ? <p style={{ margin: "4px 0 0", color: "var(--gimik-muted)" }}>{subtitle}</p> : null}
      </div>
      {primaryAction}
    </header>
  );
}

export function StatusBadge({
  shell,
  tone = "neutral",
  children,
}: {
  shell: AppShellMode;
  tone?: "success" | "warning" | "critical" | "neutral";
  children: ReactNode;
}) {
  if (shell === "SHOPIFY") {
    const shopifyTone = tone === "neutral" ? "info" : tone;
    return <s-badge tone={shopifyTone}>{children}</s-badge>;
  }

  const bg =
    tone === "critical"
      ? "var(--gimik-danger)"
      : tone === "success"
        ? "var(--gimik-accent)"
        : "var(--gimik-muted)";

  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 8px",
        borderRadius: "var(--gimik-radius-sm)",
        background: bg,
        color: "var(--gimik-surface)",
        fontSize: "12px",
        fontWeight: 600,
      }}
    >
      {children}
    </span>
  );
}

export function EmptyState({
  shell,
  title,
  description,
  action,
}: {
  shell: AppShellMode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  if (shell === "SHOPIFY") {
    return (
      <s-section>
        <s-heading>{title}</s-heading>
        <s-text tone="neutral">{description}</s-text>
        {action}
      </s-section>
    );
  }

  return (
    <section
      style={{
        background: "var(--gimik-surface)",
        border: "1px solid var(--gimik-border)",
        borderRadius: "var(--gimik-radius-lg)",
        padding: "32px 24px",
        textAlign: "center",
      }}
    >
      <h2 style={{ margin: "0 0 8px", fontSize: "18px", color: "var(--gimik-ink)" }}>{title}</h2>
      <p style={{ margin: "0 0 16px", color: "var(--gimik-muted)" }}>{description}</p>
      {action}
    </section>
  );
}

export function ErrorState({
  shell,
  title = "Something went wrong",
  message,
}: {
  shell: AppShellMode;
  title?: string;
  message: string;
}) {
  if (shell === "SHOPIFY") {
    return (
      <s-banner tone="critical" heading={title}>
        {message}
      </s-banner>
    );
  }

  return (
    <div
      role="alert"
      style={{
        background: "var(--gimik-surface)",
        border: "1px solid var(--gimik-danger)",
        borderRadius: "var(--gimik-radius-md)",
        padding: "12px 16px",
        color: "var(--gimik-danger)",
      }}
    >
      <strong>{title}:</strong> {message}
    </div>
  );
}

export function UsageMeter({
  shell,
  used,
  cap,
  label = "Monthly AI credits",
}: {
  shell: AppShellMode;
  used: number;
  cap: number;
  label?: string;
}) {
  const pct = cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0;

  if (shell === "SHOPIFY") {
    return (
      <s-section heading={label}>
        <s-text>
          {used.toLocaleString()} / {cap.toLocaleString()} ({pct}%)
        </s-text>
      </s-section>
    );
  }

  return (
    <div style={{ background: "var(--gimik-surface)", border: "1px solid var(--gimik-border)", borderRadius: "var(--gimik-radius-md)", padding: "16px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px", fontSize: "14px", color: "var(--gimik-ink)" }}>
        <span>{label}</span>
        <span>
          {used.toLocaleString()} / {cap.toLocaleString()} ({pct}%)
        </span>
      </div>
      <div style={{ height: "8px", background: "var(--gimik-canvas)", borderRadius: "999px", overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, height: "100%", background: pct >= 100 ? "var(--gimik-danger)" : "var(--gimik-accent)" }} />
      </div>
    </div>
  );
}

export function PlanLock({
  shell,
  requiredPlan,
  featureName,
  upgradeHref = "/app/pricing",
}: {
  shell: AppShellMode;
  requiredPlan: "PRO" | "GROWTH";
  featureName: string;
  upgradeHref?: string;
}) {
  const msg = `${featureName} requires the ${requiredPlan} plan.`;
  if (shell === "SHOPIFY") {
    return (
      <s-banner tone="info" heading={`${requiredPlan} plan required`}>
        {msg} <s-link href={upgradeHref}>View plans</s-link>
      </s-banner>
    );
  }

  return (
    <div
      style={{
        background: "var(--gimik-canvas)",
        border: "1px solid var(--gimik-border)",
        borderRadius: "var(--gimik-radius-md)",
        padding: "12px 16px",
        color: "var(--gimik-ink)",
        fontSize: "14px",
      }}
    >
      {msg}{" "}
      <a href={upgradeHref} style={{ color: "var(--gimik-accent)", fontWeight: 600 }}>
        View plans
      </a>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(20, 24, 31, 0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        zIndex: 1000,
      }}
    >
      <div
        style={{
          background: "var(--gimik-surface)",
          borderRadius: "var(--gimik-radius-lg)",
          padding: "24px",
          maxWidth: "420px",
          width: "100%",
        }}
      >
        <h2 style={{ margin: "0 0 8px", fontSize: "18px", color: "var(--gimik-ink)" }}>{title}</h2>
        <p style={{ margin: "0 0 20px", color: "var(--gimik-muted)", fontSize: "14px" }}>{description}</p>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
          <button type="button" onClick={onCancel} style={{ padding: "8px 14px", borderRadius: "var(--gimik-radius-sm)", border: "1px solid var(--gimik-border)", background: "var(--gimik-surface)", color: "var(--gimik-ink)" }}>
            Cancel
          </button>
          <button type="button" onClick={onConfirm} style={{ padding: "8px 14px", borderRadius: "var(--gimik-radius-sm)", border: 0, background: "var(--gimik-danger)", color: "var(--gimik-surface)" }}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function DataTable({
  headers,
  rows,
}: {
  headers: string[];
  rows: ReactNode[][];
}) {
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "14px" }}>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h} style={{ textAlign: "left", padding: "10px 12px", borderBottom: "1px solid var(--gimik-border)", color: "var(--gimik-muted)" }}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={idx}>
              {row.map((cell, cIdx) => (
                <td key={cIdx} style={{ padding: "10px 12px", borderBottom: "1px solid var(--gimik-border)", color: "var(--gimik-ink)" }}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AppButton({
  shell,
  variant = "secondary",
  tone,
  type = "button",
  disabled,
  onClick,
  children,
}: {
  shell: AppShellMode;
  variant?: "primary" | "secondary" | "tertiary";
  tone?: "critical";
  type?: "button" | "submit";
  disabled?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  if (shell === "SHOPIFY") {
    return (
      <s-button
        variant={variant}
        tone={tone}
        type={type}
        disabled={disabled || undefined}
        onClick={onClick}
      >
        {children}
      </s-button>
    );
  }
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      style={{
        padding: "8px 14px",
        borderRadius: "8px",
        border:
          variant === "primary"
            ? "none"
            : "1px solid var(--p-color-border)",
        background:
          tone === "critical"
            ? "var(--p-color-bg-fill-critical)"
            : variant === "primary"
              ? "var(--p-color-text)"
              : "var(--p-color-bg-surface)",
        color:
          variant === "primary" || tone === "critical"
            ? "var(--p-color-bg-surface)"
            : "var(--p-color-text)",
        fontSize: "13px",
        fontWeight: 600,
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.6 : 1,
      }}
    >
      {children}
    </button>
  );
}

export function AppBanner({
  shell,
  tone = "info",
  title,
  children,
}: {
  shell: AppShellMode;
  tone?: "info" | "success" | "warning" | "critical";
  title?: string;
  children: ReactNode;
}) {
  if (shell === "SHOPIFY") {
    return (
      <s-banner tone={tone} heading={title}>
        {children}
      </s-banner>
    );
  }
  return (
    <div
      style={{
        padding: "12px 14px",
        borderRadius: "8px",
        border: "1px solid var(--p-color-border)",
        background: "var(--p-color-bg-surface-secondary)",
        color: "var(--p-color-text)",
        fontSize: "13px",
      }}
    >
      {title ? <strong style={{ display: "block", marginBottom: "4px" }}>{title}</strong> : null}
      {children}
    </div>
  );
}

export function AppTextField({
  shell,
  label,
  name,
  value,
  defaultValue,
  placeholder,
  type = "text",
  required,
  onChange,
}: {
  shell: AppShellMode;
  label?: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  type?: string;
  required?: boolean;
  onChange?: (val: string) => void;
}) {
  if (shell === "SHOPIFY") {
    return (
      <s-text-field
        label={label}
        name={name}
        value={value}
        defaultValue={defaultValue}
        placeholder={placeholder}
        required={required}
        onInput={(e: Event) => onChange?.((e.target as HTMLInputElement).value)}
      />
    );
  }
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "13px" }}>
      {label ? <span style={{ fontWeight: 600 }}>{label}</span> : null}
      <input
        name={name}
        type={type}
        value={value}
        defaultValue={defaultValue}
        placeholder={placeholder}
        required={required}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        style={{
          padding: "8px 10px",
          borderRadius: "6px",
          border: "1px solid var(--p-color-border, #ccc)",
          fontSize: "13px",
        }}
      />
    </label>
  );
}

export function AppSelect({
  shell,
  label,
  name,
  value,
  defaultValue,
  options,
  onChange,
}: {
  shell: AppShellMode;
  label?: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  options: Array<{ label: string; value: string }>;
  onChange?: (val: string) => void;
}) {
  if (shell === "SHOPIFY") {
    return (
      <s-select
        label={label}
        name={name}
        value={value}
        onChange={(e: Event) => onChange?.((e.target as HTMLSelectElement).value)}
      >
        {options.map((o) => (
          <s-option key={o.value} value={o.value}>
            {o.label}
          </s-option>
        ))}
      </s-select>
    );
  }
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "13px" }}>
      {label ? <span style={{ fontWeight: 600 }}>{label}</span> : null}
      <select
        name={name}
        value={value}
        defaultValue={defaultValue}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        style={{
          padding: "8px 10px",
          borderRadius: "6px",
          border: "1px solid var(--p-color-border, #ccc)",
          fontSize: "13px",
        }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function AppTextArea({
  shell,
  label,
  name,
  value,
  defaultValue,
  placeholder,
  rows = 3,
  onChange,
}: {
  shell: AppShellMode;
  label?: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  rows?: number;
  onChange?: (val: string) => void;
}) {
  if (shell === "SHOPIFY") {
    return (
      <s-text-area
        label={label}
        name={name}
        value={value}
        placeholder={placeholder}
        rows={rows}
        onInput={(e: Event) => onChange?.((e.target as HTMLTextAreaElement).value)}
      />
    );
  }
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "13px" }}>
      {label ? <span style={{ fontWeight: 600 }}>{label}</span> : null}
      <textarea
        name={name}
        value={value}
        defaultValue={defaultValue}
        placeholder={placeholder}
        rows={rows}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        style={{
          padding: "8px 10px",
          borderRadius: "6px",
          border: "1px solid var(--p-color-border, #ccc)",
          fontSize: "13px",
        }}
      />
    </label>
  );
}

export function AppCheckbox({
  shell,
  label,
  name,
  checked,
  onChange,
}: {
  shell: AppShellMode;
  label: string;
  name?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  if (shell === "SHOPIFY") {
    return (
      <s-checkbox
        label={label}
        name={name}
        checked={checked}
        onChange={(e: Event) => onChange(Boolean((e.target as HTMLInputElement).checked))}
      />
    );
  }
  return (
    <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "13px", cursor: "pointer" }}>
      <input
        type="checkbox"
        name={name}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

export function AppChoiceList({
  shell,
  label,
  name,
  value,
  options,
  onChange,
}: {
  shell: AppShellMode;
  label: string;
  name?: string;
  value: string;
  options: Array<{ label: string; value: string; description?: string }>;
  onChange: (val: string) => void;
}) {
  if (shell === "SHOPIFY") {
    return (
      <s-choice-list
        label={label}
        name={name}
        values={[value]}
        onChange={(e: Event) => {
          const target = e.target as HTMLElement & { values?: string[] };
          if (target.values?.[0]) onChange(target.values[0]);
        }}
      >
        {options.map((o) => (
          <s-choice key={o.value} value={o.value}>
            {o.label}
            {o.description ? <s-text slot="details" tone="neutral">{o.description}</s-text> : null}
          </s-choice>
        ))}
      </s-choice-list>
    );
  }
  return (
    <fieldset style={{ border: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "8px" }}>
      <legend style={{ fontSize: "13px", fontWeight: 600, marginBottom: "4px" }}>{label}</legend>
      {options.map((o) => (
        <label key={o.value} style={{ display: "flex", alignItems: "flex-start", gap: "8px", fontSize: "13px", cursor: "pointer" }}>
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
          />
          <span>
            <strong>{o.label}</strong>
            {o.description ? <span style={{ display: "block", fontSize: "12px", color: "var(--p-color-text-secondary)" }}>{o.description}</span> : null}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

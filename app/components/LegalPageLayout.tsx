import type { ReactNode } from "react";
import { LEGAL_NAV_LINKS, PRODUCT_NAME } from "../utils/legal";

interface LegalPageLayoutProps {
  title: string;
  version?: string;
  updatedAt: string;
  children: ReactNode;
}

export function LegalPageLayout({
  title,
  version,
  updatedAt,
  children,
}: LegalPageLayoutProps) {
  return (
    <main
      style={{
        maxWidth: 800,
        margin: "40px auto",
        padding: "0 20px 60px",
        fontFamily: "system-ui, -apple-system, sans-serif",
        lineHeight: 1.65,
        color: "var(--p-color-text, #1a1a1a)",
      }}
    >
      <header style={{ marginBottom: 24, borderBottom: "1px solid #e5e7eb", paddingBottom: 16 }}>
        <div style={{ fontSize: 14, marginBottom: 8 }}>
          <a href="/" style={{ color: "inherit", textDecoration: "none", fontWeight: 600 }}>
            ← {PRODUCT_NAME}
          </a>
        </div>
        <h1 style={{ margin: "0 0 8px", fontSize: 28 }}>{title}</h1>
        <p style={{ margin: 0, color: "var(--p-color-text-secondary, #555)", fontSize: 14 }}>
          Effective Date: {updatedAt} · Last Updated: {updatedAt}
          {version ? ` · Version: ${version}` : ""}
        </p>
      </header>

      <div
        role="note"
        style={{
          background: "#fffbeb",
          border: "1px solid #fde68a",
          borderRadius: 6,
          padding: "10px 14px",
          marginBottom: 24,
          fontSize: 14,
          color: "#92400e",
        }}
      >
        <strong>DRAFT — FOR LAWYER REVIEW:</strong> This document is a draft
        aligned with the current {PRODUCT_NAME} codebase and must be reviewed by
        qualified legal counsel. All <code>[OWNER: ...]</code> placeholders must
        be completed before production release.
      </div>

      {children}

      <footer
        style={{
          marginTop: 48,
          paddingTop: 20,
          borderTop: "1px solid #e5e7eb",
          fontSize: 14,
          color: "var(--p-color-text-secondary, #555)",
        }}
      >
        <nav aria-label="Legal and support navigation" style={{ display: "flex", flexWrap: "wrap", gap: "12px 18px" }}>
          {LEGAL_NAV_LINKS.map((link) => (
            <a key={link.href} href={link.href} style={{ color: "inherit" }}>
              {link.label}
            </a>
          ))}
        </nav>
      </footer>
    </main>
  );
}

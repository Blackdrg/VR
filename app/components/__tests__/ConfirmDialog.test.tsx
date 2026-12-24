import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ConfirmDialog } from "../ui";

describe("ConfirmDialog", () => {
  it("renders nothing when closed", () => {
    const html = renderToStaticMarkup(
      <ConfirmDialog
        open={false}
        title="Rotate key?"
        description="Old key stops working after 24h."
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(html).toBe("");
  });

  it("renders accessible dialog with Cancel and Confirm buttons when open", () => {
    const html = renderToStaticMarkup(
      <ConfirmDialog
        open={true}
        title="Rotate publishable key?"
        description="Your old key will stop working after the 24-hour grace period."
        confirmLabel="Rotate key"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("Rotate publishable key?");
    expect(html).toContain("24-hour grace period");
    expect(html).toContain("Cancel");
    expect(html).toContain("Rotate key");
  });
});

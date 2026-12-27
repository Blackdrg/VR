import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AppButton, AppSelect, AppTextArea, AppTextField } from "../index";

describe("Polaris/Shopify-mode form primitives", () => {
  it("renders s-text-field, s-select, s-text-area, and s-button with preserved names and values", () => {
    const html = renderToStaticMarkup(
      <form>
        <AppTextField
          shell="SHOPIFY"
          label="Support Email"
          name="supportEmail"
          value="help@store.com"
        />
        <AppSelect
          shell="SHOPIFY"
          label="Retention"
          name="retentionDays"
          value="90"
          options={[
            { label: "30 days", value: "30" },
            { label: "90 days", value: "90" },
          ]}
        />
        <AppTextArea
          shell="SHOPIFY"
          label="Instructions"
          name="customInstructions"
          value="Be concise"
        />
        <AppButton shell="SHOPIFY" type="submit" variant="primary" onClick={vi.fn()}>
          Save
        </AppButton>
      </form>,
    );

    expect(html).toContain("<s-text-field");
    expect(html).toContain('name="supportEmail"');
    expect(html).toContain('value="help@store.com"');
    expect(html).toContain("<s-select");
    expect(html).toContain('name="retentionDays"');
    expect(html).toContain("<s-text-area");
    expect(html).toContain('name="customInstructions"');
    expect(html).toContain("<s-button");
    expect(html).toContain('type="submit"');
  });
});

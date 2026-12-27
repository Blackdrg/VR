import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AppButton, AppCheckbox, AppChoiceList, AppSelect, AppTextArea, AppTextField } from "../index";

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

  it("renders AppChoiceList and AppCheckbox (checked and unchecked) in SHOPIFY mode", () => {
    const checkedHtml = renderToStaticMarkup(
      <form>
        <AppChoiceList
          shell="SHOPIFY"
          label="Assistant Tone"
          name="tone"
          value="concise"
          onChange={vi.fn()}
          options={[
            { label: "Concise", value: "concise", description: "Short answers" },
            { label: "Friendly", value: "friendly", description: "Warm answers" },
          ]}
        />
        <AppCheckbox
          shell="SHOPIFY"
          label="Bypass cache"
          name="bypassCache"
          checked={true}
          onChange={vi.fn()}
        />
      </form>,
    );
    expect(checkedHtml).toContain("<s-choice-list");
    expect(checkedHtml).toContain("<s-choice");
    expect(checkedHtml).toContain("Short answers");
    expect(checkedHtml).toContain("<s-checkbox");
    expect(checkedHtml).toContain('name="bypassCache"');
    expect(checkedHtml).toContain("checked");

    const uncheckedHtml = renderToStaticMarkup(
      <AppCheckbox
        shell="SHOPIFY"
        label="Bypass cache"
        name="bypassCache"
        checked={false}
        onChange={vi.fn()}
      />,
    );
    expect(uncheckedHtml).toContain("<s-checkbox");
    expect(uncheckedHtml).not.toContain('checked=""');
  });
});

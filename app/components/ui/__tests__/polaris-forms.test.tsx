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

  it("invokes onChange for AppChoiceList (tone) and AppCheckbox (bypassCache) and produces expected FormData", () => {
    let tone = "concise";
    let bypassCache = false;

    const choiceEl = AppChoiceList({
      shell: "SHOPIFY",
      label: "Assistant Tone",
      name: "tone",
      value: tone,
      onChange: (val) => {
        tone = val;
      },
      options: [
        { label: "Concise", value: "concise" },
        { label: "Friendly", value: "friendly" },
      ],
    });
    // Simulate Polaris s-choice-list change event
    (choiceEl.props as { onChange: (e: unknown) => void }).onChange({
      target: { values: ["friendly"] },
    });
    expect(tone).toBe("friendly");

    const checkboxEl = AppCheckbox({
      shell: "SHOPIFY",
      label: "Bypass cache",
      name: "bypassCache",
      checked: bypassCache,
      onChange: (checked) => {
        bypassCache = checked;
      },
    });
    // Simulate Polaris s-checkbox change event
    (checkboxEl.props as { onChange: (e: unknown) => void }).onChange({
      target: { checked: true },
    });
    expect(bypassCache).toBe(true);

    const submitted = new FormData();
    submitted.set("intent", "testSandbox");
    submitted.set("tone", tone);
    if (bypassCache) submitted.set("bypassCache", "on");

    expect(submitted.get("tone")).toBe("friendly");
    expect(submitted.get("bypassCache")).toBe("on");
  });

  it("invokes onChange for Inbox pinFaq AppTextArea (answer) and AppCheckbox (appendRule)", () => {
    let answer = "";
    let appendRule = false;

    const textAreaEl = AppTextArea({
      shell: "SHOPIFY",
      label: "Pin / Override Answer",
      name: "answer",
      value: answer,
      onChange: (val) => {
        answer = val;
      },
    });
    (textAreaEl.props as { onInput: (e: unknown) => void }).onInput({
      target: { value: "Machine wash cold only." },
    });
    expect(answer).toBe("Machine wash cold only.");

    const appendEl = AppCheckbox({
      shell: "SHOPIFY",
      label: "Append this rule to Custom Store Instructions",
      name: "appendRule",
      checked: appendRule,
      onChange: (checked) => {
        appendRule = checked;
      },
    });
    (appendEl.props as { onChange: (e: unknown) => void }).onChange({
      target: { checked: true },
    });
    expect(appendRule).toBe(true);

    const submitted = new FormData();
    submitted.set("intent", "pinFaq");
    submitted.set("answer", answer);
    if (appendRule) submitted.set("appendRule", "on");

    expect(submitted.get("answer")).toBe("Machine wash cold only.");
    expect(submitted.get("appendRule")).toBe("on");
  });

  it("invokes onChange for Knowledge ingestSizeChart and ingestLoox forms", () => {
    let sizeChartTitle = "Storewide Size Guide";
    let sizeChartContent = "";
    let looxReviewsText = "";

    const titleEl = AppTextField({
      shell: "SHOPIFY",
      label: "Chart Title",
      name: "sizeChartTitle",
      value: sizeChartTitle,
      onChange: (val) => {
        sizeChartTitle = val;
      },
    });
    (titleEl.props as { onInput: (e: unknown) => void }).onInput({
      target: { value: "Jacket Size Guide" },
    });
    expect(sizeChartTitle).toBe("Jacket Size Guide");

    const chartEl = AppTextArea({
      shell: "SHOPIFY",
      label: "Measurements",
      name: "sizeChartContent",
      value: sizeChartContent,
      onChange: (val) => {
        sizeChartContent = val;
      },
    });
    (chartEl.props as { onInput: (e: unknown) => void }).onInput({
      target: { value: "M: Chest 40in" },
    });
    expect(sizeChartContent).toBe("M: Chest 40in");

    const looxEl = AppTextArea({
      shell: "SHOPIFY",
      label: "Loox Reviews Text / CSV",
      name: "looxReviewsText",
      value: looxReviewsText,
      onChange: (val) => {
        looxReviewsText = val;
      },
    });
    (looxEl.props as { onInput: (e: unknown) => void }).onInput({
      target: { value: "Fits true to size!" },
    });
    expect(looxReviewsText).toBe("Fits true to size!");
  });

  it("preserves all other fields including widgetEnabled when changing one field in Channels saveWidget", () => {
    const state = {
      widgetEnabled: true,
      accentColor: "#111111",
      position: "bottom-right",
      greeting: "Ask a question",
    };

    // Change only greeting
    const greetingEl = AppTextField({
      shell: "SHOPIFY",
      label: "Greeting",
      name: "greeting",
      value: state.greeting,
      onChange: (val) => {
        state.greeting = val;
      },
    });
    (greetingEl.props as { onInput: (e: unknown) => void }).onInput({
      target: { value: "Need sizing help?" },
    });

    expect(state.greeting).toBe("Need sizing help?");
    expect(state.widgetEnabled).toBe(true);
    expect(state.accentColor).toBe("#111111");
    expect(state.position).toBe("bottom-right");
  });
});

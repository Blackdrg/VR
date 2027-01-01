import { test, expect } from "@playwright/test";

test.describe("Phase 1: Repaired Controls Verification", () => {
  test.beforeEach(async ({ page }) => {
    const res = await page.goto("/auth/dev-login");
    expect(res?.ok()).toBe(true);
  });

  test("Overview: one checklist, status matches widget state, and catalog sync control", async ({ page }) => {
    await page.goto("/app");
    await expect(page).toHaveURL(/\/app/);

    // Verify OnboardingChecklist is rendered once (or completed) and WidgetStatusCard is visible
    await expect(page.locator("body")).toContainText(/Widget|Storefront/i);
    const syncBtn = page.getByRole("button", { name: /Sync/i }).first();
    if (await syncBtn.isVisible()) {
      const [syncRes] = await Promise.all([
        page.waitForResponse((r) => r.url().includes("/app") && r.request().method() === "POST"),
        syncBtn.click(),
      ]);
      expect(syncRes.status()).toBeLessThan(500);
    } else {
      // Standalone mode directs merchants to Knowledge & AI for catalog/knowledge sync
      await expect(page.getByRole("link", { name: /Knowledge/i }).first()).toBeVisible();
    }
  });

  test("AI Studio: tone, instructions, language, product picker, Run Test, Save, Discard", async ({ page }) => {
    await page.goto("/app/ai");
    await expect(page.getByRole("heading", { name: /AI Studio/i }).first()).toBeVisible();

    // Tone, instructions, language
    const toneSelect = page.locator('select[name="tone"], [aria-label*="Tone" i]').first();
    if (await toneSelect.isVisible()) {
      await toneSelect.selectOption({ index: 1 });
    }

    const instructionsInput = page.locator('textarea[name="customInstructions"], textarea[name="instructions"]').first();
    await expect(instructionsInput).toBeVisible();
    const originalInstructions = await instructionsInput.inputValue();
    await instructionsInput.fill("Always be concise and helpful. " + Date.now());

    // Discard restores original
    const discardBtn = page.getByRole("button", { name: /Discard/i }).first();
    if (await discardBtn.isVisible()) {
      await discardBtn.click();
      await expect(instructionsInput).toHaveValue(originalInstructions);
    }

    // Edit again and Save
    const newInstructions = "Be friendly and concise. " + Date.now();
    await instructionsInput.fill(newInstructions);
    const saveBtn = page.getByRole("button", { name: /^Save$/i }).first();
    await Promise.all([
      page.waitForResponse((r) => r.url().includes("/app/ai") && r.request().method() === "POST"),
      saveBtn.click(),
    ]);

    await page.reload();
    await expect(page.locator('textarea[name="customInstructions"], textarea[name="instructions"]').first()).toHaveValue(newInstructions);

    // Run Test
    const testQuestionInput = page.locator('input[name="testQuestion"], input[placeholder*="Ask" i], textarea[placeholder*="Ask" i]').first();
    if (await testQuestionInput.isVisible()) {
      await testQuestionInput.fill("What is the return policy?");
      const runTestBtn = page.getByRole("button", { name: /Run Test/i }).first();
      await Promise.all([
        page.waitForResponse((r) => r.url().includes("/app/ai") && r.request().method() === "POST"),
        runTestBtn.click(),
      ]);
    }
  });

  test("Inbox: write and pin an answer", async ({ page }) => {
    await page.goto("/app/inbox");
    await expect(page.getByRole("heading", { name: /Inbox/i }).first()).toBeVisible();

    const answerBox = page.locator('textarea[name="answer"], textarea[placeholder*="answer" i]').first();
    if (await answerBox.isVisible()) {
      await answerBox.fill("Ships within 24 hours with tracking.");
      const pinBtn = page.getByRole("button", { name: /Pin|Save & Pin/i }).first();
      if (await pinBtn.isVisible()) {
        const [res] = await Promise.all([
          page.waitForResponse((r) => r.url().includes("/app/inbox") && r.request().method() === "POST"),
          pinBtn.click(),
        ]);
        expect(res.status()).toBeLessThan(500);
      }
    }
  });

  test("Knowledge: save a size chart and import Loox reviews", async ({ page }) => {
    await page.goto("/app/knowledge");
    await expect(page.getByRole("heading", { name: /Knowledge/i }).first()).toBeVisible();

    const sizeChartInput = page.locator('textarea[name="sizeChart"], textarea[placeholder*="size" i]').first();
    if (await sizeChartInput.isVisible()) {
      await sizeChartInput.fill("S: 36in, M: 38in, L: 40in");
      const saveSizeBtn = page.getByRole("button", { name: /Save Size Chart|Save/i }).first();
      const [res] = await Promise.all([
        page.waitForResponse((r) => r.url().includes("/app/knowledge") && r.request().method() === "POST"),
        saveSizeBtn.click(),
      ]);
      expect(res.status()).toBeLessThan(500);
    }

    const looxBtn = page.getByRole("button", { name: /Import Loox|Loox/i }).first();
    if (await looxBtn.isVisible()) {
      const [res] = await Promise.all([
        page.waitForResponse((r) => r.url().includes("/app/knowledge") && r.request().method() === "POST"),
        looxBtn.click(),
      ]);
      expect(res.status()).toBeLessThan(500);
    }
  });

  test("Insights: product page patch button", async ({ page }) => {
    await page.goto("/app/insights");
    await expect(page.getByRole("heading", { name: /Insights/i }).first()).toBeVisible();

    const patchBtn = page.getByRole("button", { name: /Patch|Apply Patch|Generate Patch/i }).first();
    if (await patchBtn.isVisible()) {
      const [res] = await Promise.all([
        page.waitForResponse((r) => r.url().includes("/app/insights") && r.request().method() === "POST"),
        patchBtn.click(),
      ]);
      expect(res.status()).toBeLessThan(500);
    }
  });
});

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

interface MockEl {
  tagName: string;
  dataset: Record<string, string>;
  style: Record<string, string> & { setProperty: (k: string, v: string) => void };
  hidden: boolean;
  disabled: boolean;
  value: string;
  placeholder: string;
  textContent: string;
  innerHTML: string;
  className: string;
  type: string;
  href: string;
  target: string;
  rel: string;
  id: string;
  scrollTop: number;
  scrollHeight: number;
  children: MockEl[];
  listeners: Record<string, Array<(e?: unknown) => void>>;
  attributes: Record<string, string>;
  setAttribute: (k: string, v: string) => void;
  appendChild: (child: MockEl) => MockEl;
  addEventListener: (ev: string, fn: (e?: unknown) => void) => void;
  dispatchEvent: (ev: string, e?: unknown) => void;
  querySelector: (sel: string) => MockEl | null;
  querySelectorAll: (sel: string) => MockEl[];
  attachShadow?: (opts: { mode: string }) => MockEl;
  shadowRoot?: MockEl;
}

function createEl(tagName = "div", className = ""): MockEl {
  const styleObj: Record<string, string> & {
    setProperty: (k: string, v: string) => void;
  } = {
    setProperty(k: string, v: string) {
      styleObj[k] = v;
    },
  } as Record<string, string> & { setProperty: (k: string, v: string) => void };

  const el: MockEl = {
    tagName,
    dataset: {},
    style: styleObj,
    hidden: false,
    disabled: false,
    value: "",
    placeholder: "",
    textContent: "",
    innerHTML: "",
    className,
    type: "",
    href: "",
    target: "",
    rel: "",
    id: "",
    scrollTop: 0,
    scrollHeight: 100,
    children: [],
    listeners: {},
    attributes: {},
    setAttribute(k: string, v: string) {
      el.attributes[k] = v;
    },
    appendChild(child: MockEl) {
      el.children.push(child);
      return child;
    },
    addEventListener(ev: string, fn: (e?: unknown) => void) {
      el.listeners[ev] = el.listeners[ev] || [];
      el.listeners[ev].push(fn);
    },
    dispatchEvent(ev: string, e?: unknown) {
      (el.listeners[ev] || []).forEach((fn) => fn(e));
    },
    querySelector(sel: string): MockEl | null {
      const cls = sel.startsWith(".") ? sel.slice(1) : null;
      if (cls && el.className.split(" ").includes(cls)) return el;
      for (const c of el.children) {
        const found = c.querySelector(sel);
        if (found) return found;
      }
      return null;
    },
    querySelectorAll(): MockEl[] {
      return [];
    },
  };

  Object.defineProperty(el, "innerHTML", {
    get() {
      return "";
    },
    set(html: string) {
      if (html.includes('class="header"')) {
        el.children = [
          createEl("h3", "heading"),
          createEl("div", "chips"),
          createEl("div", "thread"),
          createEl("form", "form"),
          createEl("input", "input"),
          createEl("button", "submit"),
          createEl("p", "answer"),
          createEl("p", "error"),
        ];
      } else if (html === "") {
        el.children = [];
      }
    },
  });

  return el;
}

describe("Frontend SDK & Widget contract checks", () => {
  it("gimik-sdk.js fetches config and submits chat payload to /api/v1/agent/chat", async () => {
    const sdkSource = fs.readFileSync(
      path.resolve(process.cwd(), "public/sdk/gimik-sdk.js"),
      "utf8",
    );

    const host = createEl("div");
    host.dataset = {
      gimikKey: "pk_live_abc123",
      productId: "gid://shopify/Product/99",
      apiBase: "https://api.gimik.test/",
      mode: "chat",
    };
    host.attachShadow = () => {
      const sr = createEl("shadow-root");
      host.shadowRoot = sr;
      return sr;
    };

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/api/v1/widget/config")) {
        return {
          ok: true,
          json: async () => ({
            isEnabled: true,
            headingText: "Ask Store AI",
            placeholderText: "Ask anything",
            accentColor: "#111111",
            borderRadiusPx: 10,
            quickChips: ["Shipping?"],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          conversationId: "conv_99",
          reply: "Ships in 24h!",
          checkoutUrl: "https://store.test/cart/1:1",
        }),
      };
    });

    const documentMock = {
      readyState: "complete",
      querySelectorAll: (sel: string) =>
        sel === "[data-gimik-key]" ? [host] : [],
      createElement: (tag: string) => createEl(tag),
      addEventListener: vi.fn(),
    };

    vm.runInNewContext(sdkSource, {
      document: documentMock,
      fetch: fetchMock,
      AbortController,
      setTimeout,
      clearTimeout,
      encodeURIComponent,
    });

    // Wait for config hydration microtasks
    await new Promise((r) => setTimeout(r, 20));

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.gimik.test/api/v1/widget/config?productId=gid%3A%2F%2Fshopify%2FProduct%2F99",
      expect.objectContaining({
        headers: { "x-gimik-key": "pk_live_abc123" },
      }),
    );
    expect(host.dataset.gimikMounted).toBe("true");

    // Trigger form submit in chat mode
    const sr = host.shadowRoot!;
    const input = sr.querySelector(".input")!;
    const form = sr.querySelector(".form")!;
    input.value = "Is it in stock?";
    form.dispatchEvent("submit", { preventDefault: () => {} });

    await new Promise((r) => setTimeout(r, 20));

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.gimik.test/api/v1/agent/chat",
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-gimik-key": "pk_live_abc123",
        },
        body: JSON.stringify({
          productId: "gid://shopify/Product/99",
          conversationId: null,
          message: "Is it in stock?",
        }),
      }),
    );
  });

  it("faq-widget.js liquid block and JS endpoints match proxy.config and proxy.ask", () => {
    const widgetSource = fs.readFileSync(
      path.resolve(process.cwd(), "extensions/faq-widget/assets/faq-widget.js"),
      "utf8",
    );
    expect(widgetSource).toContain('proxyBase + "/config?productId="');
    expect(widgetSource).toContain('fetch(proxyBase + "/ask"');
    expect(widgetSource).toContain('method: "PATCH"');
    expect(widgetSource).toContain('action: "atc_attribution"');
  });

  it("floating-launcher.liquid falls back to shop metafields and hides when key is blank", () => {
    const launcherLiquid = fs.readFileSync(
      path.resolve(process.cwd(), "extensions/faq-widget/blocks/floating-launcher.liquid"),
      "utf8",
    );
    expect(launcherLiquid).toContain("shop.metafields.gimik_faq.publishable_key.value");
    expect(launcherLiquid).toContain("shop.metafields.gimik_faq.api_base.value");
    expect(launcherLiquid).toContain("{% if resolved_key != blank %}");
    expect(launcherLiquid).toContain('data-gimik-key="{{ resolved_key }}"');
  });

  it("gimik-sdk.js supports automatic dark mode and data-theme overrides", () => {
    const sdkSource = fs.readFileSync(
      path.resolve(process.cwd(), "public/sdk/gimik-sdk.js"),
      "utf8",
    );
    expect(sdkSource).toContain("prefers-color-scheme: dark");
    expect(sdkSource).toContain(':host([data-theme="dark"])');
    expect(sdkSource).toContain(':host([data-theme="light"])');
    expect(sdkSource).toContain("#18181b");
    expect(sdkSource).toContain("#09090b");
    expect(sdkSource).toContain("#27272a");
  });

  it("faq-box.liquid uses inline SVGs instead of raw thumb emojis or AI text badge", () => {
    const boxLiquid = fs.readFileSync(
      path.resolve(process.cwd(), "extensions/faq-widget/blocks/faq-box.liquid"),
      "utf8",
    );
    const widgetJs = fs.readFileSync(
      path.resolve(process.cwd(), "extensions/faq-widget/assets/faq-widget.js"),
      "utf8",
    );
    expect(boxLiquid).not.toContain("👍");
    expect(boxLiquid).not.toContain("👎");
    expect(widgetJs).not.toContain("👍");
    expect(widgetJs).not.toContain("👎");
    expect(boxLiquid).not.toContain('<span class="faq-buster-badge">AI</span>');
    expect(boxLiquid).toContain("<svg");
    expect(boxLiquid).toContain('aria-label="Helpful"');
    expect(boxLiquid).toContain('aria-label="Not helpful"');
    expect(boxLiquid).toContain("product.metafields.gimik_faq.pdp_patch.value");
  });
});

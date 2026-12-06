(function () {
  "use strict";

  var RTL_LOCALES = { ar: 1, he: 1, fa: 1, ur: 1, ps: 1, dv: 1 };
  var STYLES = [
    ":host { display: block; font-family: system-ui, -apple-system, sans-serif; }",
    ".card { border: 1px solid #e5e7eb; padding-block: 16px; padding-inline: 16px; border-radius: var(--gimik-radius, 8px); background: #fff; color: #111827; text-align: start; }",
    ".header { display: flex; align-items: center; gap: 8px; margin-block-end: 10px; }",
    ".badge { background: var(--gimik-accent, #111827); color: #fff; font-size: 11px; font-weight: 700; padding-block: 2px; padding-inline: 6px; border-radius: 4px; }",
    ".heading { margin: 0; font-size: 15px; font-weight: 600; }",
    ".chips { display: flex; flex-wrap: wrap; gap: 6px; margin-block-end: 10px; }",
    ".chip { min-height: 36px; border: 1px solid #d1d5db; background: #f9fafb; padding-block: 5px; padding-inline: 10px; border-radius: 999px; font-size: 12px; cursor: pointer; }",
    ".chip:hover { background: #f3f4f6; }",
    ".thread { display: flex; flex-direction: column; gap: 8px; max-height: 260px; overflow-y: auto; margin-block-end: 10px; }",
    ".msg { padding-block: 8px; padding-inline: 12px; border-radius: 8px; font-size: 13px; line-height: 1.45; max-width: 85%; }",
    ".msg-user { align-self: flex-end; background: var(--gimik-accent, #111827); color: #fff; }",
    ".msg-bot { align-self: flex-start; background: #f3f4f6; color: #111827; }",
    ".checkout-card { margin-block-start: 6px; display: inline-block; background: var(--gimik-accent, #111827); color: #fff; text-decoration: none; padding-block: 8px; padding-inline: 12px; border-radius: 6px; font-size: 12px; font-weight: 600; min-height: 36px; }",
    ".form { display: flex; gap: 8px; }",
    ".input { flex: 1; min-height: 44px; padding-block: 8px; padding-inline: 10px; border: 1px solid #d1d5db; border-radius: var(--gimik-radius, 8px); font-size: 14px; }",
    ".submit { min-height: 44px; background: var(--gimik-accent, #111827); color: #fff; border: 0; padding-block: 8px; padding-inline: 14px; border-radius: var(--gimik-radius, 8px); font-size: 14px; font-weight: 600; cursor: pointer; }",
    ".submit:disabled { opacity: 0.6; cursor: wait; }",
    ".submit:focus-visible, .input:focus-visible, .chip:focus-visible { outline: 2px solid var(--gimik-accent, #111827); outline-offset: 2px; }",
    ".answer { margin-block-start: 12px; font-size: 14px; line-height: 1.5; color: #1f2937; }",
    ".error { margin-block-start: 10px; font-size: 13px; color: #6b7280; }",
    "@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }",
  ].join("\n");

  function mountWidget(host) {
    if (!host || host.dataset.gimikMounted === "true") return;
    var key = host.dataset.gimikKey;
    var productId = host.dataset.productId;
    var apiBase = (host.dataset.apiBase || "").replace(/\/$/, "");
    var isChatMode = host.dataset.mode === "chat";
    if (!key || !productId || !apiBase) return;
    host.dataset.gimikMounted = "true";

    var lang = (
      host.dataset.locale ||
      (document.documentElement && document.documentElement.lang) ||
      "en"
    )
      .toLowerCase()
      .slice(0, 2);
    var isRtl =
      (document.documentElement && document.documentElement.dir === "rtl") ||
      Boolean(RTL_LOCALES[lang]);

    var conversationId = null;
    var widgetToken = null;
    var shadow = host.attachShadow({ mode: "open", delegatesFocus: true });
    var style = document.createElement("style");
    style.textContent = STYLES;
    shadow.appendChild(style);

    var card = document.createElement("div");
    card.className = "card";
    card.setAttribute("dir", isRtl ? "rtl" : "auto");
    card.setAttribute("role", "region");
    card.setAttribute("aria-label", "Product Questions and Answers");
    card.innerHTML =
      '<div class="header"><span class="badge">AI</span><h3 class="heading">Have a question about this product?</h3></div>' +
      '<div class="chips" role="group" aria-label="Quick questions"></div>' +
      '<div class="thread" role="log" aria-live="polite" dir="auto" hidden></div>' +
      '<form class="form"><input class="input" type="text" dir="auto" maxlength="500" aria-label="Ask a product question" placeholder="Ask about sizing, shipping, returns..." required /><button class="submit" type="submit">Ask</button></form>' +
      '<p class="answer" dir="auto" role="status" aria-live="polite" hidden></p>' +
      '<p class="error" role="alert" hidden></p>';
    shadow.appendChild(card);

    var headingEl = card.querySelector(".heading");
    var chipsEl = card.querySelector(".chips");
    var threadEl = card.querySelector(".thread");
    var formEl = card.querySelector(".form");
    var inputEl = card.querySelector(".input");
    var submitEl = card.querySelector(".submit");
    var answerEl = card.querySelector(".answer");
    var errorEl = card.querySelector(".error");

    shadow.addEventListener("keydown", function (e) {
      if (!isChatMode) return;
      if (e.key === "Escape") {
        host.dispatchEvent(
          new CustomEvent("gimik:close", { bubbles: true, composed: true }),
        );
        return;
      }
      if (e.key !== "Tab") return;
      var focusables = Array.prototype.slice
        .call(
          shadow.querySelectorAll(
            'button, input, a[href], [tabindex]:not([tabindex="-1"])',
          ),
        )
        .filter(function (el) {
          return !el.disabled;
        });
      if (!focusables.length) return;
      var first = focusables[0];
      var last = focusables[focusables.length - 1];
      if (e.shiftKey && shadow.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && shadow.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });

    function appendMessage(role, text, checkoutUrl) {
      threadEl.hidden = false;
      var bubble = document.createElement("div");
      bubble.className = "msg " + (role === "user" ? "msg-user" : "msg-bot");
      bubble.textContent = text;
      if (checkoutUrl && /^https?:\/\//i.test(checkoutUrl)) {
        var wrap = document.createElement("div");
        var cta = document.createElement("a");
        cta.className = "checkout-card";
        cta.href = checkoutUrl;
        cta.target = "_blank";
        cta.rel = "noopener noreferrer";
        cta.textContent = "Complete Checkout →";
        wrap.appendChild(cta);
        bubble.appendChild(wrap);
      }
      threadEl.appendChild(bubble);
      threadEl.scrollTop = threadEl.scrollHeight;
    }

    function ask(question) {
      var q = (question || "").trim();
      if (!q) return;
      inputEl.value = isChatMode ? "" : q;
      submitEl.disabled = true;
      answerEl.hidden = true;
      errorEl.hidden = true;

      if (isChatMode) {
        appendMessage("user", q, null);
      }

      var endpoint = isChatMode ? "/api/v1/agent/chat" : "/api/v1/widget/ask";
      var payload = isChatMode
        ? {
            productId: productId,
            conversationId: conversationId,
            message: q,
          }
        : {
            productId: productId,
            variantId: host.dataset.variantId || null,
            question: q,
          };

      var headers = {
        "Content-Type": "application/json",
        "x-gimik-key": key,
      };
      if (widgetToken) {
        headers["x-gimik-widget-token"] = widgetToken;
      }

      fetch(apiBase + endpoint, {
        method: "POST",
        headers: headers,
        body: JSON.stringify(payload),
      })
        .then(function (r) {
          return r.json().then(function (d) {
            return { ok: r.ok, data: d };
          });
        })
        .then(function (res) {
          submitEl.disabled = false;
          var replyText = res.data.reply || res.data.answer;
          if (!res.ok || !replyText) {
            errorEl.textContent =
              res.data.error || "Unable to answer right now.";
            errorEl.hidden = false;
            return;
          }
          if (isChatMode) {
            if (res.data.conversationId) conversationId = res.data.conversationId;
            appendMessage("bot", replyText, res.data.checkoutUrl || null);
          } else {
            answerEl.textContent = replyText;
            answerEl.hidden = false;
          }
        })
        .catch(function () {
          submitEl.disabled = false;
          errorEl.textContent = "Unable to connect right now.";
          errorEl.hidden = false;
        });
    }

    formEl.addEventListener("submit", function (e) {
      e.preventDefault();
      ask(inputEl.value);
    });

    function hydrate() {
      fetch(apiBase + "/api/v1/widget/init", {
        method: "POST",
        headers: { "x-gimik-key": key },
      })
        .then(function (r) {
          return r.ok ? r.json() : null;
        })
        .then(function (initData) {
          if (initData && initData.token) {
            widgetToken = initData.token;
          }
        })
        .catch(function () {});

      var controller =
        typeof AbortController !== "undefined" ? new AbortController() : null;
      var timer = controller
        ? setTimeout(function () {
            controller.abort();
          }, 4000)
        : null;

      fetch(
        apiBase +
          "/api/v1/widget/config?productId=" +
          encodeURIComponent(productId),
        {
          headers: { "x-gimik-key": key },
          signal: controller ? controller.signal : undefined,
        },
      )
        .then(function (r) {
          if (timer) clearTimeout(timer);
          return r.ok ? r.json() : null;
        })
        .then(function (cfg) {
          if (!cfg || cfg.isEnabled === false) {
            host.style.display = "none";
            return;
          }
          if (cfg.headingText) headingEl.textContent = cfg.headingText;
          if (cfg.placeholderText) inputEl.placeholder = cfg.placeholderText;
          if (cfg.accentColor)
            card.style.setProperty("--gimik-accent", cfg.accentColor);
          if (typeof cfg.borderRadiusPx === "number")
            card.style.setProperty("--gimik-radius", cfg.borderRadiusPx + "px");
          if (Array.isArray(cfg.quickChips)) {
            chipsEl.innerHTML = "";
            cfg.quickChips.slice(0, 3).forEach(function (label) {
              var btn = document.createElement("button");
              btn.type = "button";
              btn.className = "chip";
              btn.textContent = label;
              btn.addEventListener("click", function () {
                ask(label);
              });
              chipsEl.appendChild(btn);
            });
          }
        })
        .catch(function () {
          if (timer) clearTimeout(timer);
          host.style.display = "none";
        });
    }

    if (typeof IntersectionObserver !== "undefined") {
      var io = new IntersectionObserver(
        function (entries) {
          if (
            entries.some(function (e) {
              return e.isIntersecting;
            })
          ) {
            io.disconnect();
            hydrate();
          }
        },
        { rootMargin: "250px" },
      );
      io.observe(host);
    } else {
      hydrate();
    }
  }

  function boot() {
    document.querySelectorAll("[data-gimik-key]").forEach(mountWidget);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();

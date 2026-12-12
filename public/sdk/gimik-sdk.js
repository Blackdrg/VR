(function () {
  "use strict";

  var RTL_LOCALES = { ar: 1, he: 1, fa: 1, ur: 1, ps: 1, dv: 1 };
  var STYLES = [
    "[hidden] { display: none !important; }",
    "*, *::before, *::after { box-sizing: border-box; }",
    ":host { display: block; width: 100%; max-width: 100%; box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }",
    ".card { width: 100%; max-width: 100%; border: 1px solid rgba(0, 0, 0, 0.08); box-shadow: 0 2px 10px rgba(0, 0, 0, 0.04); padding-block: 16px; padding-inline: 16px; border-radius: var(--gimik-radius, 10px); background: #fff; color: #111827; text-align: start; overflow-wrap: anywhere; }",
    ".header { display: flex; align-items: center; gap: 8px; margin-block-end: 10px; }",
    ".sparkle { display: inline-flex; align-items: center; color: var(--gimik-accent, #111827); flex-shrink: 0; }",
    ".heading { margin: 0; font-size: 15px; font-weight: 600; min-width: 0; }",
    ".chips { display: flex; flex-wrap: nowrap; overflow-x: auto; max-width: 100%; scrollbar-width: none; gap: 6px; margin-block-end: 10px; padding-block-end: 2px; }",
    ".chips::-webkit-scrollbar { display: none; }",
    ".chip { flex-shrink: 0; white-space: nowrap; min-height: 34px; border: 1px solid #e5e7eb; background: #f9fafb; padding-block: 5px; padding-inline: 11px; border-radius: 999px; font-size: 12px; cursor: pointer; }",
    ".chip:hover { background: #f3f4f6; }",
    ".thread { display: flex; flex-direction: column; gap: 8px; max-height: min(280px, 45vh); overflow-y: auto; margin-block-end: 10px; }",
    ".msg { padding-block: 8px; padding-inline: 12px; border-radius: 8px; font-size: 13px; line-height: 1.45; max-width: 88%; overflow-wrap: anywhere; word-break: break-word; }",
    ".msg-user { align-self: flex-end; background: var(--gimik-accent, #111827); color: #fff; }",
    ".msg-bot { align-self: flex-start; background: #f3f4f6; color: #111827; }",
    ".product-cards { display: flex; gap: 8px; overflow-x: auto; max-width: 100%; margin-block-start: 8px; }",
    ".p-card { min-width: 150px; max-width: 220px; flex-shrink: 0; background: #fff; border: 1px solid #e5e7eb; border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 4px; }",
    ".p-title { font-size: 12.5px; font-weight: 600; color: #111827; }",
    ".p-meta { font-size: 11.5px; color: #6b7280; }",
    ".p-btn { margin-block-start: 4px; padding: 5px 8px; border-radius: 6px; border: 0; background: var(--gimik-accent, #111827); color: #fff; font-size: 11.5px; font-weight: 600; cursor: pointer; }",
    ".checkout-card { margin-block-start: 6px; display: inline-block; background: var(--gimik-accent, #111827); color: #fff; text-decoration: none; padding-block: 8px; padding-inline: 12px; border-radius: 6px; font-size: 12px; font-weight: 600; min-height: 36px; }",
    ".form { display: flex; gap: 8px; width: 100%; }",
    ".input { flex: 1; min-width: 0; width: 100%; min-height: 44px; padding-block: 8px; padding-inline: 10px; border: 1px solid #d1d5db; border-radius: var(--gimik-radius, 8px); font-size: 14px; }",
    ".submit { flex-shrink: 0; min-height: 44px; background: var(--gimik-accent, #111827); color: #fff; border: 0; padding-block: 8px; padding-inline: 14px; border-radius: var(--gimik-radius, 8px); font-size: 14px; font-weight: 600; cursor: pointer; }",
    ".submit:disabled { opacity: 0.6; cursor: wait; }",
    ".submit:focus-visible, .input:focus-visible, .chip:focus-visible { outline: 2px solid var(--gimik-accent, #111827); outline-offset: 2px; }",
    ".answer { margin-block-start: 12px; font-size: 14px; line-height: 1.5; color: #1f2937; overflow-wrap: anywhere; word-break: break-word; }",
    ".answer-footer { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-block-start: 6px; flex-wrap: wrap; }",
    ".citations { display: flex; gap: 6px; flex-wrap: wrap; }",
    ".pill { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: #f3f4f6; color: #4b5563; }",
    ".feedback { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: #6b7280; }",
    ".vote-btn { background: transparent; border: 1px solid #e5e7eb; border-radius: 6px; padding: 2px 7px; cursor: pointer; font-size: 12px; }",
    ".popular { margin-block-start: 10px; font-size: 13px; color: #374151; }",
    ".nudge { margin-block-start: 8px; font-size: 12px; color: #4b5563; background: #f9fafb; border-radius: 6px; padding: 6px 10px; display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }",
    ".error { margin-block-start: 10px; font-size: 13px; color: #6b7280; }",
    "@media (max-width: 480px) { .card { padding-block: 12px; padding-inline: 12px; } .form { flex-wrap: wrap; } .input { flex: 1 1 180px; } .submit { flex: 1 1 auto; } }",
    "@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }",
  ].join("\n");

  function reportClientError(tag, err) {
    try {
      var dsn =
        (typeof window !== "undefined" && window.__GIMIK_SENTRY_DSN__) || "";
      if (!dsn) return;
      var parsed = new URL(dsn);
      var key = parsed.username;
      var projectId = parsed.pathname.replace(/^\/+/, "");
      if (!key || !projectId) return;
      fetch(parsed.protocol + "//" + parsed.host + "/api/" + projectId + "/store/", {
        method: "POST",
        keepalive: true,
        headers: {
          "Content-Type": "application/json",
          "X-Sentry-Auth":
            "Sentry sentry_version=7, sentry_key=" + key + ", sentry_client=gimik-sdk/1.0",
        },
        body: JSON.stringify({
          platform: "javascript",
          level: "error",
          logger: tag,
          message: tag + ": " + (err && err.message ? err.message : String(err || "unknown")),
        }),
      }).catch(function () {});
    } catch (e) {
      // Never throw from optional telemetry
    }
  }

  function mountWidget(host) {
    if (!host || host.dataset.gimikMounted === "true") return;
    var key = host.dataset.gimikKey;
    var productId = host.dataset.productId || "STOREWIDE";
    var apiBase = (host.dataset.apiBase || "").replace(/\/$/, "");
    var isChatMode = host.dataset.mode === "chat";
    if (!key || !apiBase) return;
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

    var CONV_STORAGE_KEY = "gimik_conv_" + key;
    var CONV_TTL_MS = 24 * 60 * 60 * 1000;

    function loadConversationId() {
      try {
        if (typeof sessionStorage === "undefined") return null;
        var raw = sessionStorage.getItem(CONV_STORAGE_KEY);
        if (!raw) return null;
        var parsed = JSON.parse(raw);
        if (
          parsed &&
          typeof parsed.id === "string" &&
          typeof parsed.expiresAt === "number" &&
          Date.now() < parsed.expiresAt
        ) {
          return parsed.id;
        }
        sessionStorage.removeItem(CONV_STORAGE_KEY);
      } catch (e) {
        // ignore storage errors
      }
      return null;
    }

    function saveConversationId(id) {
      conversationId = id;
      try {
        if (typeof sessionStorage === "undefined" || !id) return;
        sessionStorage.setItem(
          CONV_STORAGE_KEY,
          JSON.stringify({ id: id, expiresAt: Date.now() + CONV_TTL_MS }),
        );
      } catch (e) {
        // ignore storage errors
      }
    }

    var conversationId = loadConversationId();
    var widgetToken = null;
    var currentLogId = null;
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
      '<div class="header">' +
      '<span class="sparkle" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3z"/></svg></span>' +
      '<h3 class="heading">Have a question about this product?</h3></div>' +
      '<div class="chips" role="group" aria-label="Quick questions"></div>' +
      '<div class="thread" role="log" aria-live="polite" dir="auto" hidden></div>' +
      '<form class="form"><input class="input" type="text" dir="auto" maxlength="500" aria-label="Ask a product question" placeholder="Ask about sizing, shipping, returns..." required /><button class="submit" type="submit">Ask</button></form>' +
      '<p class="answer" dir="auto" role="status" aria-live="polite" hidden></p>' +
      '<div class="answer-footer" hidden><div class="citations"></div><div class="feedback"><button type="button" class="vote-btn" data-vote="1" aria-label="Helpful">Helpful</button><button type="button" class="vote-btn" data-vote="-1" aria-label="Not helpful">Not helpful</button></div></div>' +
      '<details class="popular" hidden><summary>Popular questions</summary><div class="popular-list"></div></details>' +
      '<div class="nudge" hidden><span>Need help with sizing or shipping? Ask above!</span><button type="button" class="vote-btn nudge-close">Dismiss</button></div>' +
      '<p class="error" role="alert" hidden></p>';
    shadow.appendChild(card);

    var headingEl = card.querySelector(".heading");
    var chipsEl = card.querySelector(".chips");
    var threadEl = card.querySelector(".thread");
    var formEl = card.querySelector(".form");
    var inputEl = card.querySelector(".input");
    var submitEl = card.querySelector(".submit");
    var answerEl = card.querySelector(".answer");
    var footerEl = card.querySelector(".answer-footer");
    var citationsEl = card.querySelector(".citations");
    var feedbackEl = card.querySelector(".feedback");
    var popularEl = card.querySelector(".popular");
    var popularListEl = card.querySelector(".popular-list");
    var nudgeEl = card.querySelector(".nudge");
    var errorEl = card.querySelector(".error");

    if (nudgeEl) {
      var closeBtn = nudgeEl.querySelector(".nudge-close");
      if (closeBtn) {
        closeBtn.addEventListener("click", function () {
          nudgeEl.hidden = true;
        });
      }
      if (host.dataset.nudge === "true") {
        setTimeout(function () {
          if (answerEl.hidden && (!threadEl || threadEl.hidden)) {
            nudgeEl.hidden = false;
          }
        }, 20000);
      }
    }

    if (feedbackEl) {
      shadow.querySelectorAll("[data-vote]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          if (!currentLogId) return;
          var vote = Number(btn.dataset.vote);
          fetch(apiBase + "/api/v1/widget/ask", {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              "x-gimik-key": key,
            },
            body: JSON.stringify({ logId: currentLogId, helpfulVote: vote }),
          }).catch(function () {});
          feedbackEl.textContent = "Thanks for your feedback!";
        });
      });
    }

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

    function appendMessage(role, text, checkoutUrl, ajaxAdd, products) {
      threadEl.hidden = false;
      var bubble = document.createElement("div");
      bubble.className = "msg " + (role === "user" ? "msg-user" : "msg-bot");
      bubble.textContent = text;

      if (Array.isArray(products) && products.length > 0) {
        var cardsWrap = document.createElement("div");
        cardsWrap.className = "product-cards";
        products.slice(0, 3).forEach(function (p) {
          var pc = document.createElement("div");
          pc.className = "p-card";
          var title = document.createElement("div");
          title.className = "p-title";
          title.textContent = p.title || "Product";
          var meta = document.createElement("div");
          meta.className = "p-meta";
          meta.textContent = (p.variantsSummary || "").slice(0, 60);
          pc.appendChild(title);
          pc.appendChild(meta);
          cardsWrap.appendChild(pc);
        });
        bubble.appendChild(cardsWrap);
      }

      if (checkoutUrl && /^https?:\/\//i.test(checkoutUrl)) {
        var wrap = document.createElement("div");
        var cta = document.createElement("a");
        cta.className = "checkout-card";
        cta.href = checkoutUrl;
        cta.target = "_blank";
        cta.rel = "noopener noreferrer";
        cta.textContent = "Complete Checkout →";
        if (
          typeof window !== "undefined" &&
          window.Shopify &&
          ajaxAdd &&
          ajaxAdd.endpoint &&
          Array.isArray(ajaxAdd.items) &&
          ajaxAdd.items.length
        ) {
          cta.addEventListener("click", function (e) {
            e.preventDefault();
            fetch(ajaxAdd.endpoint, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ items: ajaxAdd.items }),
            })
              .then(function (r) {
                if (r.ok && typeof window !== "undefined") {
                  window.location.href = "/cart";
                } else if (typeof window !== "undefined") {
                  window.open(checkoutUrl, "_blank", "noopener,noreferrer");
                }
              })
              .catch(function () {
                if (typeof window !== "undefined") {
                  window.open(checkoutUrl, "_blank", "noopener,noreferrer");
                }
              });
          });
        }
        wrap.appendChild(cta);
        bubble.appendChild(wrap);
      }
      threadEl.appendChild(bubble);
      threadEl.scrollTop = threadEl.scrollHeight;
    }

    function renderCitations(citations) {
      if (!footerEl || !citationsEl) return;
      citationsEl.innerHTML = "";
      if (Array.isArray(citations)) {
        citations.slice(0, 2).forEach(function (c) {
          var pill = document.createElement("span");
          pill.className = "pill";
          pill.textContent = c;
          citationsEl.appendChild(pill);
        });
      }
      footerEl.hidden = false;
    }

    function ask(question) {
      var q = (question || "").trim();
      if (!q) return;
      inputEl.value = isChatMode ? "" : q;
      submitEl.disabled = true;
      answerEl.hidden = true;
      if (footerEl) footerEl.hidden = true;
      if (nudgeEl) nudgeEl.hidden = true;
      errorEl.hidden = true;

      if (isChatMode) {
        appendMessage("user", q, null, null, null);
      }

      var useStream = !isChatMode && host.dataset.stream === "true";
      var endpoint = isChatMode
        ? "/api/v1/agent/chat"
        : useStream
          ? "/api/v1/widget/ask/stream"
          : "/api/v1/widget/ask";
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
            locale: lang,
          };

      function sendAskRequest(allowRefresh) {
        var headers = {
          "Content-Type": "application/json",
          "x-gimik-key": key,
        };
        if (widgetToken) {
          headers["x-gimik-widget-token"] = widgetToken;
        }

        return fetch(apiBase + endpoint, {
          method: "POST",
          headers: headers,
          body: JSON.stringify(payload),
        }).then(function (r) {
          if ((r.status === 401 || r.status === 403) && allowRefresh) {
            return fetch(apiBase + "/api/v1/widget/init", {
              method: "POST",
              headers: { "x-gimik-key": key },
            })
              .then(function (ir) {
                return ir.ok ? ir.json() : null;
              })
              .then(function (initData) {
                if (initData && initData.token) {
                  widgetToken = initData.token;
                  return sendAskRequest(false);
                }
                return r.json().then(function (d) {
                  return { ok: r.ok, data: d };
                });
              });
          }

          var ctype = r.headers && r.headers.get ? r.headers.get("content-type") || "" : "";
          if (useStream && r.ok && ctype.indexOf("text/event-stream") !== -1 && r.body && r.body.getReader) {
            var reader = r.body.getReader();
            var decoder = new TextDecoder();
            var buf = "";
            var streamed = "";
            answerEl.textContent = "";
            answerEl.hidden = false;

            var pump = function () {
              return reader.read().then(function (chunk) {
                if (chunk.done) {
                  return { ok: true, data: { answer: streamed }, streamed: true };
                }
                buf += decoder.decode(chunk.value, { stream: true });
                var lines = buf.split("\n\n");
                buf = lines.pop() || "";
                for (var i = 0; i < lines.length; i++) {
                  var line = lines[i].replace(/^data:\s*/, "");
                  if (!line) continue;
                  try {
                    var ev = JSON.parse(line);
                    if (ev.type === "chunk" && ev.text) {
                      streamed += ev.text;
                      answerEl.textContent = streamed;
                    } else if (ev.type === "done") {
                      currentLogId = ev.logId || null;
                      answerEl.textContent = ev.answer || streamed;
                      renderCitations(ev.citations || []);
                    }
                  } catch (e) {
                    // ignore partial JSON
                  }
                }
                return pump();
              });
            };
            return pump();
          }

          return r.json().then(function (d) {
            return { ok: r.ok, data: d };
          });
        });
      }

      sendAskRequest(true)
        .then(function (res) {
          submitEl.disabled = false;
          if (res.streamed) return;
          var replyText = res.data.reply || res.data.answer;
          if (!res.ok || !replyText) {
            errorEl.textContent =
              res.data.error || "Unable to answer right now.";
            errorEl.hidden = false;
            return;
          }
          if (isChatMode) {
            if (res.data.conversationId) saveConversationId(res.data.conversationId);
            appendMessage(
              "bot",
              replyText,
              res.data.checkoutUrl || null,
              res.data.ajaxAdd || null,
              res.data.products || null,
            );
          } else {
            currentLogId = res.data.logId || null;
            answerEl.textContent = replyText;
            answerEl.hidden = false;
            renderCitations(res.data.citations || []);
          }
        })
        .catch(function (err) {
          reportClientError("gimik_sdk_ask_failed", err);
          submitEl.disabled = false;
          errorEl.textContent = "Unable to connect right now.";
          errorEl.hidden = false;
        });
    }

    formEl.addEventListener("submit", function (e) {
      e.preventDefault();
      ask(inputEl.value);
    });

    function recordImpression() {
      try {
        fetch(apiBase + "/api/v1/widget/impression", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-gimik-key": key },
          body: JSON.stringify({ count: 1, productId: productId }),
          keepalive: true,
        }).catch(function () {});
      } catch (e) {
        // ignore
      }
    }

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
          if (
            popularEl &&
            popularListEl &&
            Array.isArray(cfg.topFaqs) &&
            cfg.topFaqs.length > 0
          ) {
            popularListEl.innerHTML = "";
            cfg.topFaqs.forEach(function (faq) {
              var row = document.createElement("div");
              row.style.marginTop = "8px";
              var q = document.createElement("strong");
              q.textContent = faq.originalQuestion;
              var a = document.createElement("div");
              a.textContent = faq.answerText;
              row.appendChild(q);
              row.appendChild(a);
              popularListEl.appendChild(row);
            });
            popularEl.hidden = false;
          }
        })
        .catch(function (err) {
          reportClientError("gimik_sdk_config_failed", err);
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
            recordImpression();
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

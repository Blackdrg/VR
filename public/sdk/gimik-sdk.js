(function () {
  "use strict";

  var UNAVAILABLE_I18N = {
    en: "Answers are unavailable right now.",
    es: "Las respuestas no están disponibles en este momento.",
    fr: "Les réponses ne sont pas disponibles pour le moment.",
    de: "Antworten sind derzeit nicht verfügbar.",
    hi: "अभी उत्तर उपलब्ध नहीं हैं।",
    ar: "الإجابات غير متاحة حاليًا.",
  };

  var AI_LABEL_I18N = {
    en: "AI-generated answer",
    fr: "Réponse générée par IA",
    de: "KI-generierte Antwort",
    es: "Respuesta generada por IA",
    hi: "AI द्वारा जनित उत्तर",
    ar: "إجابة مُنشأة بالذكاء الاصطناعي",
  };

  var APPROVED_LABEL_I18N = {
    en: "Store-approved answer",
    fr: "Réponse approuvée par la boutique",
    de: "Vom Shop bestätigte Antwort",
    es: "Respuesta aprobada por la tienda",
    hi: "स्टोर द्वारा अनुमोदित उत्तर",
    ar: "إجابة معتمدة من المتجر",
  };

  function getAiLabel(locale, isApproved) {
    var code = String(locale || "en").slice(0, 2).toLowerCase();
    if (isApproved) return APPROVED_LABEL_I18N[code] || APPROVED_LABEL_I18N.en;
    return AI_LABEL_I18N[code] || AI_LABEL_I18N.en;
  }

  function getUnavailableText(locale, fallbackEmail) {
    var code = String(locale || "en").slice(0, 2).toLowerCase();
    var msg = UNAVAILABLE_I18N[code] || UNAVAILABLE_I18N.en;
    if (fallbackEmail) msg += " (" + fallbackEmail + ")";
    return msg;
  }

  var RTL_LOCALES = { ar: 1, he: 1, fa: 1, ur: 1, ps: 1, dv: 1 };
  var UI_STRINGS = {
    en: {
      heading: "Have a question about this product?",
      placeholder: "Ask about sizing, shipping, returns...",
      ask: "Ask",
      helpful: "Helpful",
      notHelpful: "Not helpful",
      thanks: "Thanks for your feedback!",
      popular: "Popular questions",
      checkout: "Complete Checkout →",
      nudge: "Need help with sizing or shipping? Ask above!",
      dismiss: "Dismiss",
      errGeneric: "Unable to answer right now.",
      errConnect: "Unable to connect right now.",
    },
    fr: {
      heading: "Une question sur ce produit ?",
      placeholder: "Taille, livraison, retours...",
      ask: "Demander",
      helpful: "Utile",
      notHelpful: "Pas utile",
      thanks: "Merci pour votre avis !",
      popular: "Questions fréquentes",
      checkout: "Finaliser la commande →",
      nudge: "Besoin d'aide sur la taille ou la livraison ?",
      dismiss: "Fermer",
      errGeneric: "Impossible de répondre pour le moment.",
      errConnect: "Connexion impossible pour le moment.",
    },
    de: {
      heading: "Frage zu diesem Produkt?",
      placeholder: "Fragen zu Größe, Versand, Rückgabe...",
      ask: "Fragen",
      helpful: "Hilfreich",
      notHelpful: "Nicht hilfreich",
      thanks: "Danke für Ihr Feedback!",
      popular: "Häufige Fragen",
      checkout: "Zur Kasse →",
      nudge: "Hilfe bei Größe oder Versand?",
      dismiss: "Schließen",
      errGeneric: "Derzeit keine Antwort möglich.",
      errConnect: "Verbindung derzeit nicht möglich.",
    },
    es: {
      heading: "¿Tienes una pregunta sobre este producto?",
      placeholder: "Pregunta sobre talla, envío, devoluciones...",
      ask: "Preguntar",
      helpful: "Útil",
      notHelpful: "No útil",
      thanks: "¡Gracias por tu opinión!",
      popular: "Preguntas frecuentes",
      checkout: "Completar compra →",
      nudge: "¿Necesitas ayuda con la talla o el envío?",
      dismiss: "Cerrar",
      errGeneric: "No se puede responder en este momento.",
      errConnect: "No se puede conectar en este momento.",
    },
    hi: {
      heading: "इस उत्पाद के बारे में कोई प्रश्न है?",
      placeholder: "साइज़, शिपिंग या रिटर्न के बारे में पूछें...",
      ask: "पूछें",
      helpful: "मददगार",
      notHelpful: "मददगार नहीं",
      thanks: "आपकी प्रतिक्रिया के लिए धन्यवाद!",
      popular: "लोकप्रिय प्रश्न",
      checkout: "चेकआउट पूरा करें →",
      nudge: "साइज़ या शिपिंग में मदद चाहिए?",
      dismiss: "बंद करें",
      errGeneric: "अभी उत्तर देने में असमर्थ।",
      errConnect: "अभी कनेक्ट करने में असमर्थ।",
    },
    ar: {
      heading: "هل لديك سؤال حول هذا المنتج؟",
      placeholder: "اسأل عن المقاس، الشحن، الإرجاع...",
      ask: "اسأل",
      helpful: "مفيد",
      notHelpful: "غير مفيد",
      thanks: "شكراً لملاحظاتك!",
      popular: "الأسئلة الشائعة",
      checkout: "إتمام الطلب ←",
      nudge: "هل تحتاج مساعدة في المقاس أو الشحن؟",
      dismiss: "إغلاق",
      errGeneric: "تعذر الرد حالياً.",
      errConnect: "تعذر الاتصال حالياً.",
    },
  };
  var STYLES = [
    "[hidden] { display: none !important; }",
    "*, *::before, *::after { box-sizing: border-box; }",
    ":host { display: block; width: 100%; max-width: 100%; box-sizing: border-box; font-family: inherit; --g-card-bg: #ffffff; --g-input-bg: #ffffff; --g-chip-bg: #f9fafb; --g-chip-hover: color-mix(in srgb, var(--gimik-accent, #111827) 8%, #f3f4f6); --g-text: #111827; --g-muted: #4b5563; --g-border: #e5e7eb; --g-input-border: #d1d5db; --g-bot-bubble: #f3f4f6; --g-user-bubble: var(--gimik-accent, #111827); --g-answer-text: #1f2937; }",
    ':host([data-theme="light"]) { --g-card-bg: #ffffff; --g-input-bg: #ffffff; --g-chip-bg: #f9fafb; --g-chip-hover: #f3f4f6; --g-text: #111827; --g-muted: #4b5563; --g-border: #e5e7eb; --g-input-border: #d1d5db; --g-bot-bubble: #f3f4f6; --g-user-bubble: var(--gimik-accent, #111827); --g-answer-text: #1f2937; }',
    ':host([data-theme="dark"]) { --g-card-bg: #18181b; --g-input-bg: #09090b; --g-chip-bg: #27272a; --g-chip-hover: #3f3f46; --g-text: #f4f4f5; --g-muted: #a1a1aa; --g-border: #3f3f46; --g-input-border: #3f3f46; --g-bot-bubble: #27272a; --g-user-bubble: var(--gimik-accent, #111827); --g-answer-text: #e4e4e7; }',
    '@media (prefers-color-scheme: dark) { :host(:not([data-theme="light"])) { --g-card-bg: #18181b; --g-input-bg: #09090b; --g-chip-bg: #27272a; --g-chip-hover: #3f3f46; --g-text: #f4f4f5; --g-muted: #a1a1aa; --g-border: #3f3f46; --g-input-border: #3f3f46; --g-bot-bubble: #27272a; --g-user-bubble: var(--gimik-accent, #111827); --g-answer-text: #e4e4e7; } }',
    ".card { width: 100%; max-width: 100%; border: 1px solid var(--g-border); box-shadow: 0 2px 10px rgba(0, 0, 0, 0.04); padding-block: 16px; padding-inline: 16px; border-radius: var(--gimik-radius, 10px); background: var(--g-card-bg); color: var(--g-text); text-align: start; overflow-wrap: anywhere; }",
    ".header { display: flex; align-items: center; gap: 8px; margin-block-end: 10px; }",
    ".sparkle { display: inline-flex; align-items: center; color: var(--gimik-accent, #111827); flex-shrink: 0; }",
    ".heading { margin: 0; font-size: 15px; font-weight: 600; min-width: 0; color: var(--g-text); }",
    ".chips { display: flex; flex-wrap: nowrap; overflow-x: auto; max-width: 100%; scrollbar-width: none; gap: 6px; margin-block-end: 10px; padding-block-end: 2px; }",
    ".chips::-webkit-scrollbar { display: none; }",
    ".chip { flex-shrink: 0; white-space: nowrap; min-height: 34px; border: 1px solid var(--g-border); background: var(--g-chip-bg); color: var(--g-text); padding-block: 5px; padding-inline: 11px; border-radius: 999px; font-size: 12px; cursor: pointer; }",
    ".chip:hover { background: var(--g-chip-hover); }",
    ".thread { display: flex; flex-direction: column; gap: 8px; max-height: min(280px, 45vh); overflow-y: auto; margin-block-end: 10px; }",
    ".msg { padding-block: 8px; padding-inline: 12px; border-radius: 8px; font-size: 13px; line-height: 1.45; max-width: 88%; overflow-wrap: anywhere; word-break: break-word; }",
    ".msg-user { align-self: flex-end; background: var(--g-user-bubble); color: #fff; }",
    ".msg-bot { align-self: flex-start; background: var(--g-bot-bubble); color: var(--g-text); }",
    ".product-cards { display: flex; gap: 8px; overflow-x: auto; max-width: 100%; margin-block-start: 8px; }",
    ".p-card { min-width: 150px; max-width: 220px; flex-shrink: 0; background: var(--g-card-bg); border: 1px solid var(--g-border); border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 4px; }",
    ".p-title { font-size: 12.5px; font-weight: 600; color: var(--g-text); }",
    ".p-meta { font-size: 11.5px; color: var(--g-muted); }",
    ".p-btn { margin-block-start: 4px; padding: 5px 8px; border-radius: 6px; border: 0; background: var(--gimik-accent, #111827); color: #fff; font-size: 11.5px; font-weight: 600; cursor: pointer; }",
    ".checkout-card { margin-block-start: 6px; display: inline-block; background: var(--gimik-accent, #111827); color: #fff; text-decoration: none; padding-block: 8px; padding-inline: 12px; border-radius: 6px; font-size: 12px; font-weight: 600; min-height: 36px; }",
    ".form { display: flex; gap: 8px; width: 100%; }",
    ".input { flex: 1; min-width: 0; width: 100%; min-height: 44px; padding-block: 8px; padding-inline: 10px; border: 1px solid var(--g-input-border); border-radius: var(--gimik-radius, 8px); font-size: 14px; background: var(--g-input-bg); color: var(--g-text); }",
    ".input::placeholder { color: var(--g-muted); }",
    ".submit { flex-shrink: 0; min-height: 44px; background: var(--gimik-accent, #111827); color: #fff; border: 0; padding-block: 8px; padding-inline: 14px; border-radius: var(--gimik-radius, 8px); font-size: 14px; font-weight: 600; cursor: pointer; }",
    ".submit:disabled { opacity: 0.6; cursor: wait; }",
    ".submit:focus-visible, .input:focus-visible, .chip:focus-visible, .vote-btn:focus-visible { outline: 2px solid var(--gimik-accent, #111827); outline-offset: 2px; }",
    ".answer { margin-block-start: 12px; font-size: 14px; line-height: 1.5; color: var(--g-answer-text); overflow-wrap: anywhere; word-break: break-word; animation: gimik-fade-in 0.2s ease-out; }",
    "@keyframes gimik-fade-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }",
    ".answer-footer { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-block-start: 6px; flex-wrap: wrap; }",
    ".citations { display: flex; gap: 6px; flex-wrap: wrap; }",
    ".pill { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: color-mix(in srgb, var(--gimik-accent, #111827) 6%, var(--g-chip-bg)); color: var(--g-muted); border: 1px solid var(--g-border); }",
    ".feedback { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--g-muted); }",
    ".vote-btn { background: transparent; color: var(--g-text); border: 1px solid var(--g-border); border-radius: 6px; padding: 4px 9px; min-height: 32px; cursor: pointer; font-size: 12px; transition: background 0.15s ease; }",
    ".vote-btn:hover { background: var(--g-chip-hover); }",
    ".popular { margin-block-start: 10px; font-size: 13px; color: var(--g-answer-text); }",
    ".nudge { margin-block-start: 8px; font-size: 12px; color: var(--g-muted); background: color-mix(in srgb, var(--gimik-accent, #111827) 6%, var(--g-chip-bg)); border: 1px solid var(--g-border); border-radius: 6px; padding: 6px 10px; display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }",
    ".error { margin-block-start: 10px; font-size: 13px; color: var(--g-muted); }",
    "@media (max-width: 480px) { .card { padding-block: 12px; padding-inline: 12px; } .form { flex-wrap: wrap; } .input { flex: 1 1 180px; } .submit { flex: 1 1 auto; } .vote-btn { min-width: 44px; min-height: 44px; display: inline-flex; align-items: center; justify-content: center; } }",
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
    var t = UI_STRINGS[lang] || UI_STRINGS.en;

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
      '<h3 class="heading">' + t.heading + '</h3></div>' +
      '<div class="chips" role="group" aria-label="Quick questions"></div>' +
      '<div class="thread" role="log" aria-live="polite" dir="auto" hidden></div>' +
      '<form class="form"><input class="input" type="text" dir="auto" maxlength="500" aria-label="Ask a product question" placeholder="' + t.placeholder + '" required /><button class="submit" type="submit">' + t.ask + '</button></form>' +
      '<p class="answer" dir="auto" role="status" aria-live="polite" hidden></p>' +
      '<div class="answer-footer" hidden><div class="citations"></div><div class="feedback"><button type="button" class="vote-btn" data-vote="1" aria-label="Helpful">' + t.helpful + '</button><button type="button" class="vote-btn" data-vote="-1" aria-label="Not helpful">' + t.notHelpful + '</button></div></div>' +
      '<details class="popular" hidden><summary>' + t.popular + '</summary><div class="popular-list"></div></details>' +
      '<div class="nudge" hidden><span>' + t.nudge + '</span><button type="button" class="vote-btn nudge-close">' + t.dismiss + '</button></div>' +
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
          var voteHeaders = {
            "Content-Type": "application/json",
            "x-gimik-key": key,
          };
          if (widgetToken) {
            voteHeaders["x-gimik-widget-token"] = widgetToken;
          }
          fetch(apiBase + "/api/v1/widget/ask", {
            method: "PATCH",
            headers: voteHeaders,
            body: JSON.stringify({ logId: currentLogId, helpfulVote: vote }),
          }).catch(function () {});
          feedbackEl.textContent = t.thanks;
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
        cta.textContent = t.checkout;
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

    function renderAlternatives(alternatives) {
      var existing = card.querySelector(".gimik-alt-cards");
      if (existing) existing.remove();
      if (!Array.isArray(alternatives) || alternatives.length === 0) return;
      var wrap = document.createElement("div");
      wrap.className = "product-cards gimik-alt-cards";
      alternatives.forEach(function (alt) {
        var pCard = document.createElement("div");
        pCard.className = "p-card";
        var titleEl = document.createElement("div");
        titleEl.className = "p-title";
        titleEl.textContent = alt.title || "Alternative product";
        pCard.appendChild(titleEl);
        var metaEl = document.createElement("div");
        metaEl.className = "p-meta";
        metaEl.textContent = [alt.reason || "In stock", alt.price].filter(Boolean).join(" · ");
        pCard.appendChild(metaEl);
        if (alt.canAjaxCart && alt.variantId) {
          var btn = document.createElement("button");
          btn.type = "button";
          btn.className = "p-btn";
          btn.textContent = "Add to Cart";
          btn.addEventListener("click", function () {
            btn.disabled = true;
            btn.textContent = "Adding...";
            fetch("/cart/add.js", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ id: Number(alt.variantId), quantity: 1 }),
            })
              .then(function (r) {
                if (r.ok) btn.textContent = "Added ✓";
                else if (alt.url) window.location.href = alt.url;
              })
              .catch(function () {
                if (alt.url) window.location.href = alt.url;
              });
          });
          pCard.appendChild(btn);
        } else if (alt.url) {
          var link = document.createElement("a");
          link.className = "p-btn";
          link.href = alt.url;
          link.style.textDecoration = "none";
          link.style.textAlign = "center";
          link.textContent = "View Option →";
          pCard.appendChild(link);
        }
        wrap.appendChild(pCard);
      });
      answerEl.insertAdjacentElement("afterend", wrap);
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
                      renderAlternatives(ev.alternatives || []);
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
            errorEl.textContent = getUnavailableText(
              document.documentElement.lang,
              res.data && res.data.fallbackEmail,
            );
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
            answerEl.textContent = "";
            var aiBadge = document.createElement("div");
            aiBadge.setAttribute("data-gimik-ai-label", "true");
            aiBadge.style.cssText = "font-size:11px;opacity:0.75;margin-bottom:4px;";
            var baseAiLabel = getAiLabel(document.documentElement.lang, Boolean(res.data && res.data.isMerchantApproved));
            aiBadge.textContent =
              res.data && res.data.source && !res.data.wasFallback
                ? baseAiLabel + " · " + res.data.source
                : baseAiLabel;
            var answerBody = document.createElement("div");
            answerBody.textContent = replyText;
            answerEl.appendChild(aiBadge);
            answerEl.appendChild(answerBody);
            answerEl.hidden = false;
            renderCitations(res.data.citations || []);
            renderAlternatives(res.data.alternatives || []);
          }
        })
        .catch(function (err) {
          reportClientError("gimik_sdk_ask_failed", err);
          submitEl.disabled = false;
          errorEl.textContent = t.errConnect;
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
          if (cfg.canUseAgentChat === false && isChatMode) {
            isChatMode = false;
          }
          if (cfg.headingText && lang === "en") headingEl.textContent = cfg.headingText;
          if (cfg.placeholderText && lang === "en") inputEl.placeholder = cfg.placeholderText;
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
          if (Array.isArray(cfg.topFaqs) && cfg.topFaqs.length > 0) {
            var pinnedFaqs = cfg.topFaqs.filter(function (f) {
              return Boolean(f && f.isPinned);
            });
            var schemaFaqs = (pinnedFaqs.length ? pinnedFaqs : cfg.topFaqs).slice(0, 10);
            var jsonLdId = "gimik-faq-jsonld-" + (productId || "default");
            if (!document.getElementById(jsonLdId)) {
              var ldScript = document.createElement("script");
              ldScript.type = "application/ld+json";
              ldScript.id = jsonLdId;
              ldScript.textContent = JSON.stringify({
                "@context": "https://schema.org",
                "@type": "FAQPage",
                mainEntity: schemaFaqs.map(function (faq) {
                  return {
                    "@type": "Question",
                    name: faq.originalQuestion,
                    acceptedAnswer: {
                      "@type": "Answer",
                      text: faq.answerText,
                    },
                  };
                }),
              });
              document.head.appendChild(ldScript);
            }
          }
          if (
            popularEl &&
            popularListEl &&
            Array.isArray(cfg.topFaqs) &&
            cfg.topFaqs.length > 0
          ) {
            popularListEl.innerHTML = "";
            cfg.topFaqs.slice(0, 5).forEach(function (faq) {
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
    if (typeof window !== "undefined" && !window.__gimikErrorBound) {
      window.__gimikErrorBound = true;
      window.addEventListener("error", function (ev) {
        if (ev && ev.filename && ev.filename.indexOf("gimik-sdk") !== -1) {
          reportClientError("gimik_sdk_unhandled", ev.error || ev.message);
        }
      });
    }
    document.querySelectorAll("[data-gimik-key]").forEach(function (el) {
      try {
        mountWidget(el);
      } catch (err) {
        reportClientError("gimik_sdk_mount_failed", err);
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
  if (typeof window !== "undefined") {
    window.GimikHoldout = window.GimikHoldout || {
      isHeldOut: function (el) {
        return Boolean(
          window.__GIMIK_HOLDOUT__ === true ||
            (el && el.getAttribute && el.getAttribute("data-gimik-holdout") === "off")
        );
      },
    };
  }
  if (typeof window !== "undefined") {
    window.GimikVoice = window.GimikVoice || {
      isEnabled: function (el) {
        return Boolean(
          window.__GIMIK_VOICE_ENABLED__ === true ||
            (el && el.getAttribute && el.getAttribute("data-voice-enabled") === "true")
        );
      },
      isSupported: function () {
        return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
      },
      attach: function (opts) {
        if (!opts || !opts.input || !this.isEnabled(opts.root) || !this.isSupported()) return;
        var SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
        var lang = opts.lang === "hi-IN" ? "hi-IN" : "en-IN";
        var micBtn = document.createElement("button");
        micBtn.type = "button";
        micBtn.textContent = "🎤";
        micBtn.setAttribute("aria-label", "Speak your question (" + lang + ")");
        var note = document.createElement("div");
        note.style.cssText = "font-size:11px;opacity:0.75;margin-top:4px;";
        note.textContent = "Voice is processed by your browser speech service. Edit transcript before sending.";
        micBtn.addEventListener("click", function () {
          var rec = new SpeechRec();
          rec.lang = lang;
          rec.interimResults = false;
          rec.maxAlternatives = 1;
          rec.onresult = function (ev) {
            var t = ev && ev.results && ev.results[0] && ev.results[0][0] ? ev.results[0][0].transcript : "";
            if (t) {
              opts.input.value = t;
              opts.input.focus();
            }
          };
          rec.start();
        });
        if (opts.container) {
          opts.container.appendChild(micBtn);
          opts.container.appendChild(note);
        }
      },
      speak: function (text, lang) {
        if (!("speechSynthesis" in window) || !text) return;
        var u = new SpeechSynthesisUtterance(text);
        u.lang = lang === "hi-IN" ? "hi-IN" : "en-IN";
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
      },
    };
  }
})();

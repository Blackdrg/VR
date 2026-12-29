(function () {
  "use strict";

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

  var UNAVAILABLE_I18N = {
    en: "Answers are unavailable right now.",
    es: "Las respuestas no están disponibles en este momento.",
    fr: "Les réponses ne sont pas disponibles pour le moment.",
    de: "Antworten sind derzeit nicht verfügbar.",
    hi: "अभी उत्तर उपलब्ध नहीं हैं।",
    ar: "الإجابات غير متاحة حاليًا.",
  };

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
            "Sentry sentry_version=7, sentry_key=" + key + ", sentry_client=gimik-widget/1.0",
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

  function initWidget(root) {
    if (!root || root.dataset.faqBound === "true") return;
    root.dataset.faqBound = "true";

    var productId = root.dataset.productId;
    var proxyBase = root.dataset.proxyBase || "/apps/faq-buster";

    // Encapsulate widget markup inside Shadow DOM when supported so merchant CSS cannot break styling
    var domRoot = root;
    if (root.attachShadow && !root.shadowRoot) {
      try {
        var shadow = root.attachShadow({ mode: "open" });
        var sheetLink = document.querySelector('link[href*="faq-widget.css"]');
        if (sheetLink) {
          var clonedLink = document.createElement("link");
          clonedLink.rel = "stylesheet";
          clonedLink.href = sheetLink.href;
          shadow.appendChild(clonedLink);
        }
        var wrapper = document.createElement("div");
        wrapper.className = root.className;
        if (root.getAttribute("style")) {
          wrapper.setAttribute("style", root.getAttribute("style"));
        }
        while (root.firstChild) {
          wrapper.appendChild(root.firstChild);
        }
        shadow.appendChild(wrapper);
        domRoot = wrapper;
      } catch (e) {
        domRoot = root;
      }
    }

    var headingEl = domRoot.querySelector("[data-faq-heading]");
    var chipsEl = domRoot.querySelector("[data-faq-chips]");
    var formEl = domRoot.querySelector("[data-faq-form]");
    var inputEl = domRoot.querySelector("[data-faq-input]");
    var submitEl = domRoot.querySelector("[data-faq-submit]");
    var loadingEl = domRoot.querySelector("[data-faq-loading]");
    var answerWrapEl = domRoot.querySelector("[data-faq-answer-wrap]");
    var answerEl = domRoot.querySelector("[data-faq-answer]");
    var alternativesEl = domRoot.querySelector("[data-faq-alternatives]");
    var feedbackEl = domRoot.querySelector("[data-faq-feedback]");
    var thanksEl = domRoot.querySelector("[data-vote-thanks]");
    var fallbackEl = domRoot.querySelector("[data-faq-fallback]");
    var popularEl = domRoot.querySelector("[data-faq-popular]");
    var popularListEl = domRoot.querySelector("[data-faq-popular-list]");

    var currentLogId = null;

    function getSelectedVariantId() {
      try {
        var variantInput = document.querySelector(
          'form[action*="/cart/add"] input[name="id"], form[action*="/cart/add"] select[name="id"]',
        );
        if (variantInput && variantInput.value) {
          return String(variantInput.value).trim();
        }
        var params = new URLSearchParams(window.location.search);
        var qp = params.get("variant");
        return qp ? qp.trim() : null;
      } catch (e) {
        return null;
      }
    }

    function hydrateConfig() {
      var isDesignMode = Boolean(window.Shopify && window.Shopify.designMode);
      var url =
        proxyBase + "/config?productId=" + encodeURIComponent(productId || "");
      var controller =
        typeof AbortController !== "undefined" ? new AbortController() : null;
      var timeoutId = controller
        ? setTimeout(function () {
            controller.abort();
          }, 4000)
        : null;

      fetch(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller ? controller.signal : undefined,
      })
        .then(function (res) {
          if (timeoutId) clearTimeout(timeoutId);
          return res.ok ? res.json() : null;
        })
        .then(function (cfg) {
          if (!cfg) {
            if (!isDesignMode) {
              root.style.display = "none";
            }
            return;
          }
          if (cfg.isEnabled === false) {
            if (!isDesignMode) {
              root.style.display = "none";
            }
            return;
          }
          if (cfg.headingText && headingEl) {
            headingEl.textContent = cfg.headingText;
          }
          if (cfg.placeholderText && inputEl) {
            inputEl.placeholder = cfg.placeholderText;
          }
          if (cfg.accentColor) {
            root.style.setProperty("--faq-accent", cfg.accentColor);
            domRoot.style.setProperty("--faq-accent", cfg.accentColor);
          }
          if (typeof cfg.borderRadiusPx === "number") {
            root.style.setProperty("--faq-radius", cfg.borderRadiusPx + "px");
            domRoot.style.setProperty("--faq-radius", cfg.borderRadiusPx + "px");
          }
          if (chipsEl && Array.isArray(cfg.quickChips)) {
            var cleanChips = cfg.quickChips
              .map(function (label) {
                return (label || "").trim();
              })
              .filter(Boolean)
              .slice(0, 3);
            if (cleanChips.length) {
              chipsEl.innerHTML = "";
              cleanChips.forEach(function (label) {
                var btn = document.createElement("button");
                btn.type = "button";
                btn.className = "faq-buster-chip";
                btn.textContent = label;
                btn.addEventListener("click", function () {
                  submitQuestion(label);
                });
                chipsEl.appendChild(btn);
              });
            }
          }
          if (Array.isArray(cfg.topFaqs) && cfg.topFaqs.length) {
            var pinnedFaqs = cfg.topFaqs.filter(function (item) {
              return Boolean(item && item.isPinned);
            });
            var schemaFaqs = (pinnedFaqs.length ? pinnedFaqs : cfg.topFaqs).slice(0, 10);
            var liquidLdId = "faq-buster-jsonld-liquid-" + (productId || "default");
            var jsonLdId = "faq-buster-jsonld-" + (productId || "default");
            if (!document.getElementById(liquidLdId) && !document.getElementById(jsonLdId)) {
              var ldScript = document.createElement("script");
              ldScript.type = "application/ld+json";
              ldScript.id = jsonLdId;
              ldScript.textContent = JSON.stringify({
                "@context": "https://schema.org",
                "@type": "FAQPage",
                mainEntity: schemaFaqs.map(function (item) {
                  return {
                    "@type": "Question",
                    name: item.originalQuestion,
                    acceptedAnswer: {
                      "@type": "Answer",
                      text: item.answerText,
                    },
                  };
                }),
              });
              document.head.appendChild(ldScript);
            }
            if (popularEl && popularListEl) {
              popularListEl.innerHTML = "";
              cfg.topFaqs.slice(0, 3).forEach(function (item) {
                var wrap = document.createElement("div");
                wrap.className = "faq-buster-popular-item";
                var qEl = document.createElement("strong");
                qEl.textContent = item.originalQuestion;
                var aEl = document.createElement("p");
                aEl.textContent = item.answerText;
                wrap.appendChild(qEl);
                wrap.appendChild(aEl);
                popularListEl.appendChild(wrap);
              });
              popularEl.hidden = false;
            }
          }
        })
        .catch(function (err) {
          reportClientError("gimik_widget_config_failed", err);
          if (timeoutId) clearTimeout(timeoutId);
          // Graceful outage mode: hide widget cleanly if App Proxy times out or fails (never hide in Theme Editor)
          if (!isDesignMode) {
            root.style.display = "none";
          }
        });
    }

    function submitQuestion(questionText) {
      var q = (questionText || "").trim();
      if (!q || !productId) return;

      if (inputEl) inputEl.value = q;
      if (submitEl) submitEl.disabled = true;
      if (loadingEl) loadingEl.hidden = false;
      if (answerWrapEl) answerWrapEl.hidden = true;
      if (fallbackEl) fallbackEl.hidden = true;
      if (thanksEl) thanksEl.hidden = true;
      if (feedbackEl) {
        feedbackEl.querySelectorAll("[data-vote]").forEach(function (b) {
          b.disabled = false;
        });
      }
      currentLogId = null;

      fetch(proxyBase + "/ask", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          productId: productId,
          variantId: getSelectedVariantId(),
          question: q,
        }),
      })
        .then(function (res) {
          return res.json().then(function (data) {
            return { ok: res.ok, data: data };
          });
        })
        .then(function (result) {
          if (loadingEl) loadingEl.hidden = true;
          if (submitEl) submitEl.disabled = false;

          var data = result.data || {};
          if (data.limitReached) {
            if (formEl) formEl.style.display = "none";
            if (chipsEl) chipsEl.style.display = "none";
            if (fallbackEl) {
              var lang = (document.documentElement.lang || "en").slice(0, 2).toLowerCase();
              var msg = UNAVAILABLE_I18N[lang] || UNAVAILABLE_I18N.en;
              if (data.fallbackEmail) msg += " (" + data.fallbackEmail + ")";
              fallbackEl.textContent = msg;
              fallbackEl.hidden = false;
            }
            return;
          }

          if (!result.ok || !data.answer) {
            var errLang = (document.documentElement.lang || "en").slice(0, 2).toLowerCase();
            if (fallbackEl) {
              var errMsg = UNAVAILABLE_I18N[errLang] || UNAVAILABLE_I18N.en;
              if (data.fallbackEmail) errMsg += " (" + data.fallbackEmail + ")";
              fallbackEl.textContent = errMsg;
              fallbackEl.hidden = false;
            }
            return;
          }

          currentLogId = data.logId || null;
          if (answerEl) {
            var aiLang = (document.documentElement.lang || "en").slice(0, 2).toLowerCase();
            var existingBadge = answerEl.parentNode && answerEl.parentNode.querySelector("[data-gimik-ai-label='true']");
            if (existingBadge && existingBadge.parentNode) existingBadge.parentNode.removeChild(existingBadge);
            var aiBadge = document.createElement("div");
            aiBadge.setAttribute("data-gimik-ai-label", "true");
            aiBadge.style.cssText = "font-size:11px;opacity:0.75;margin-bottom:4px;";
            var baseAiLabel = data.isMerchantApproved
              ? (APPROVED_LABEL_I18N[aiLang] || APPROVED_LABEL_I18N.en)
              : (AI_LABEL_I18N[aiLang] || AI_LABEL_I18N.en);
            aiBadge.textContent =
              data.source && !data.wasFallback
                ? baseAiLabel + " · " + data.source
                : baseAiLabel;
            if (answerEl.parentNode) answerEl.parentNode.insertBefore(aiBadge, answerEl);
            answerEl.textContent = data.answer;
          }
          if (alternativesEl) {
            alternativesEl.innerHTML = "";
            if (Array.isArray(data.alternatives) && data.alternatives.length > 0) {
              data.alternatives.forEach(function (alt) {
                var card = document.createElement("div");
                card.className = "faq-buster-alt-card";

                var badge = document.createElement("span");
                badge.className = "faq-buster-alt-badge";
                badge.textContent = alt.reason || "Recommended alternative";
                card.appendChild(badge);

                var title = document.createElement("div");
                title.className = "faq-buster-alt-title";
                title.textContent = alt.title || "Alternative product";
                card.appendChild(title);

                if (alt.price || alt.variantTitle) {
                  var meta = document.createElement("div");
                  meta.className = "faq-buster-alt-meta";
                  meta.textContent = [alt.variantTitle, alt.price].filter(Boolean).join(" · ");
                  card.appendChild(meta);
                }

                if (alt.variantId) {
                  var atcBtn = document.createElement("button");
                  atcBtn.type = "button";
                  atcBtn.className = "faq-buster-alt-btn";
                  atcBtn.textContent = "Add Alternative to Cart";
                  atcBtn.addEventListener("click", function () {
                    atcBtn.disabled = true;
                    atcBtn.textContent = "Adding...";
                    fetch("/cart/add.js", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        id: Number(alt.variantId),
                        quantity: 1,
                        properties: { _gimik_session_id: (window.sessionStorage && (sessionStorage.getItem("gimik_session_id") || (function () { var id = "gs_" + Math.random().toString(36).slice(2, 12); sessionStorage.setItem("gimik_session_id", id); return id; })())) || "gs_anon" },
                      }),
                    })
                      .then(function (r) {
                        if (r.ok) {
                          atcBtn.textContent = "Added to Cart ✓";
                          var sid = window.sessionStorage && sessionStorage.getItem("gimik_session_id");
                          if (sid) {
                            fetch("/cart/update.js", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ attributes: { gimik_session_id: sid } }),
                            }).catch(function () {});
                          }
                        } else if (alt.url) {
                          window.location.href = alt.url;
                        }
                      })
                      .catch(function () {
                        if (alt.url) window.location.href = alt.url;
                      });
                  });
                  card.appendChild(atcBtn);
                } else if (alt.url) {
                  var link = document.createElement("a");
                  link.className = "faq-buster-alt-btn";
                  link.href = alt.url;
                  link.textContent = "View Alternative →";
                  card.appendChild(link);
                }

                alternativesEl.appendChild(card);
              });
              alternativesEl.hidden = false;
            } else {
              alternativesEl.hidden = true;
            }
          }
          if (answerWrapEl) answerWrapEl.hidden = false;
          if (feedbackEl) feedbackEl.hidden = !currentLogId;
          try {
            localStorage.setItem(
              "faq_buster_asked_" + productId,
              String(Date.now()),
            );
          } catch (e) {
            // ignore storage errors in private browsing
          }
        })
        .catch(function (err) {
          reportClientError("gimik_widget_ask_failed", err);
          if (loadingEl) loadingEl.hidden = true;
          if (submitEl) submitEl.disabled = false;
          if (fallbackEl) {
            fallbackEl.textContent =
              "Unable to connect right now. Please try again.";
            fallbackEl.hidden = false;
          }
        });
    }

    if (chipsEl) {
      chipsEl.querySelectorAll("[data-chip]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          submitQuestion(btn.textContent);
        });
      });
    }

    if (formEl) {
      formEl.addEventListener("submit", function (e) {
        e.preventDefault();
        submitQuestion(inputEl ? inputEl.value : "");
      });
    }

    if (feedbackEl) {
      var voteBtns = feedbackEl.querySelectorAll("[data-vote]");
      voteBtns.forEach(function (btn) {
        btn.addEventListener("click", function () {
          if (!currentLogId || btn.disabled) return;
          voteBtns.forEach(function (b) {
            b.disabled = true;
          });
          btn.classList.add("is-selected");
          var vote = Number(btn.dataset.vote);
          fetch(proxyBase + "/ask", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ logId: currentLogId, helpfulVote: vote }),
          }).catch(function () {});
          if (thanksEl) thanksEl.hidden = false;
        });
      });
    }

    function recordAtcAttribution() {
      if (!productId) return;
      var key = "faq_buster_asked_" + productId;
      try {
        var ts = Number(localStorage.getItem(key) || "0");
        if (!ts || Date.now() - ts > 24 * 60 * 60 * 1000) return;
        localStorage.removeItem(key);
        var payload = JSON.stringify({
          action: "atc_attribution",
          productId: productId,
        });
        if (navigator.sendBeacon) {
          var blob = new Blob([payload], { type: "application/json" });
          navigator.sendBeacon(proxyBase + "/ask", blob);
        } else {
          fetch(proxyBase + "/ask", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: payload,
            keepalive: true,
          }).catch(function () {});
        }
      } catch (e) {
        // ignore storage errors in private browsing
      }
    }

    document.addEventListener("submit", function (e) {
      var form = e.target;
      if (form && form.action && form.action.indexOf("/cart/add") !== -1) {
        recordAtcAttribution();
      }
    });

    // Non-invasive fallback for AJAX/XHR cart apps (e.g. Rebuy, UpCart, Klaviyo) without monkeypatching window.fetch
    if (typeof PerformanceObserver !== "undefined" && !root.__faqBusterPerfBound) {
      root.__faqBusterPerfBound = true;
      try {
        var perfObserver = new PerformanceObserver(function (list) {
          var entries = list.getEntries();
          for (var i = 0; i < entries.length; i++) {
            if (entries[i].name && entries[i].name.indexOf("/cart/add") !== -1) {
              recordAtcAttribution();
              break;
            }
          }
        });
        perfObserver.observe({ entryTypes: ["resource"] });
      } catch (e) {
        // Ignore PerformanceObserver errors in unsupported environments
      }
    }

    document.addEventListener("click", function (e) {
      var target = e.target && e.target.closest
        ? e.target.closest('button[name="add"], [type="submit"][name="add"], .product-form__submit, [data-add-to-cart]')
        : null;
      if (target) {
        recordAtcAttribution();
      }
    });

    hydrateConfig();
  }

  function mountFaqWidgets(root) {
    var scope = root && root.querySelectorAll ? root : document;
    scope.querySelectorAll(".faq-buster-card").forEach(function (el) {
      if (el.shadowRoot || el.dataset.faqBound === "true") return;
      try {
        initWidget(el);
      } catch (err) {
        reportClientError("gimik_widget_mount_failed", err);
      }
    });
  }

  document.addEventListener("shopify:section:load", function (e) {
    mountFaqWidgets((e && e.target) || document);
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      mountFaqWidgets(document);
    });
  } else {
    mountFaqWidgets(document);
  }
  if (typeof window !== "undefined") {
    window.GimikHoldout = {
      isHeldOut: function (el) {
        return Boolean(
          window.__GIMIK_HOLDOUT__ === true ||
            (el && el.getAttribute && el.getAttribute("data-gimik-holdout") === "off")
        );
      },
    };
  }
  if (typeof window !== "undefined") {
    window.GimikVoice = {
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

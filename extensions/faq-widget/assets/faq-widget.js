(function () {
  "use strict";

  function initWidget(root) {
    if (!root || root.dataset.faqBound === "true") return;
    root.dataset.faqBound = "true";

    var productId = root.dataset.productId;
    var proxyBase = root.dataset.proxyBase || "/apps/faq-buster";
    var headingEl = root.querySelector("[data-faq-heading]");
    var chipsEl = root.querySelector("[data-faq-chips]");
    var formEl = root.querySelector("[data-faq-form]");
    var inputEl = root.querySelector("[data-faq-input]");
    var submitEl = root.querySelector("[data-faq-submit]");
    var loadingEl = root.querySelector("[data-faq-loading]");
    var answerWrapEl = root.querySelector("[data-faq-answer-wrap]");
    var answerEl = root.querySelector("[data-faq-answer]");
    var feedbackEl = root.querySelector("[data-faq-feedback]");
    var thanksEl = root.querySelector("[data-vote-thanks]");
    var fallbackEl = root.querySelector("[data-faq-fallback]");
    var popularEl = root.querySelector("[data-faq-popular]");
    var popularListEl = root.querySelector("[data-faq-popular-list]");

    var currentLogId = null;

    function hydrateConfig() {
      var url =
        proxyBase + "/config?productId=" + encodeURIComponent(productId || "");
      fetch(url, { method: "GET", headers: { Accept: "application/json" } })
        .then(function (res) {
          return res.ok ? res.json() : null;
        })
        .then(function (cfg) {
          if (!cfg) return;
          if (cfg.isEnabled === false) {
            root.style.display = "none";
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
          }
          if (typeof cfg.borderRadiusPx === "number") {
            root.style.setProperty("--faq-radius", cfg.borderRadiusPx + "px");
          }
          if (chipsEl) {
            var productChips = Array.isArray(cfg.topFaqs)
              ? cfg.topFaqs.slice(0, 2).map(function (f) {
                  return f.originalQuestion;
                })
              : [];
            var fallbackChips = Array.isArray(cfg.quickChips)
              ? cfg.quickChips
              : [];
            var mergedChips = [];
            productChips.concat(fallbackChips).forEach(function (label) {
              var clean = (label || "").trim();
              if (
                clean &&
                mergedChips.indexOf(clean) === -1 &&
                mergedChips.length < 3
              ) {
                mergedChips.push(clean);
              }
            });
            if (mergedChips.length) {
              chipsEl.innerHTML = "";
              mergedChips.forEach(function (label) {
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
            var jsonLdId = "faq-buster-jsonld-" + (productId || "default");
            if (!document.getElementById(jsonLdId)) {
              var ldScript = document.createElement("script");
              ldScript.type = "application/ld+json";
              ldScript.id = jsonLdId;
              ldScript.textContent = JSON.stringify({
                "@context": "https://schema.org",
                "@type": "FAQPage",
                mainEntity: cfg.topFaqs.slice(0, 3).map(function (item) {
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
        .catch(function () {
          // Keep Liquid defaults silently on network error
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
      currentLogId = null;

      fetch(proxyBase + "/ask", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ productId: productId, question: q }),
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
              fallbackEl.textContent =
                "Have a question? Contact us at " +
                (data.fallbackEmail || "support") +
                ".";
              fallbackEl.hidden = false;
            }
            return;
          }

          if (!result.ok || !data.answer) {
            if (fallbackEl) {
              fallbackEl.textContent =
                data.error || "Unable to answer right now. Please try again.";
              fallbackEl.hidden = false;
            }
            return;
          }

          currentLogId = data.logId || null;
          if (answerEl) answerEl.textContent = data.answer;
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
        .catch(function () {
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
      feedbackEl.querySelectorAll("[data-vote]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          if (!currentLogId) return;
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

    hydrateConfig();
  }

  function boot() {
    document
      .querySelectorAll(".faq-buster-card")
      .forEach(function (el) {
        initWidget(el);
      });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();

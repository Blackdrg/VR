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
          if (Array.isArray(cfg.quickChips) && cfg.quickChips.length && chipsEl) {
            chipsEl.innerHTML = "";
            cfg.quickChips.slice(0, 3).forEach(function (label) {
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

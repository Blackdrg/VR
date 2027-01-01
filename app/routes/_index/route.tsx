import { useState } from "react";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { Form, redirect, useLoaderData } from "react-router";

export const meta: MetaFunction = () => [
  { title: "Gimik AI — Product Page (PDP) Conversion & Return-Prevention Engine" },
  {
    name: "description",
    content:
      "Plug conversion leaks right below your Add to Cart button. Inline PDP Q&A, auto-injected FAQPage SEO schema, and alternative product rescue alongside Shopify Inbox or Gorgias.",
  },
];

import { login } from "../../shopify.server";
import { SAAS_PLAN_DETAILS } from "../../services/billing.server";

import styles from "./styles.module.css";

const DEMO_QA: Record<string, { answer: string; citations: string[] }> = {
  "Is this jacket waterproof?": {
    answer:
      "Yes — the Monsoon Trail Jacket uses a 3-layer 20,000mm waterproof shell with sealed seams. Machine wash cold and air dry (do not tumble dry).",
    citations: ["Product Spec", "Care Instructions"],
  },
  "What is the return policy?": {
    answer:
      "Unused items with original tags can be returned or exchanged within 14 days of delivery. Orders ship within 24 hours.",
    citations: ["Refund Policy", "Shipping Policy"],
  },
  "Does it run true to size?": {
    answer:
      "Yes, verified customer reviews confirm it runs true to size with room for a mid-layer. Chest 42–44in fits Size Large.",
    citations: ["Size Chart", "Verified Reviews"],
  },
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);

  if (url.searchParams.get("shop")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }

  return {
    showForm: Boolean(login),
    plans: SAAS_PLAN_DETAILS,
  };
};

export default function LandingPage() {
  const { showForm, plans } = useLoaderData<typeof loader>();
  const [demoQuestion, setDemoQuestion] = useState("Is this jacket waterproof?");
  const [demoReply, setDemoReply] = useState(DEMO_QA["Is this jacket waterproof?"]);
  const [monthlyTraffic, setMonthlyTraffic] = useState(25000);
  const [ticketCost, setTicketCost] = useState(6);
  const [questionRatePct, setQuestionRatePct] = useState(3.5);
  const [deflectionRatePct, setDeflectionRatePct] = useState(72);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const estimatedQuestions = Math.round(monthlyTraffic * (questionRatePct / 100));
  const deflectedTickets = Math.round(estimatedQuestions * (deflectionRatePct / 100));
  const monthlySavings = deflectedTickets * ticketCost;

  const runDemo = (q: string) => {
    setDemoQuestion(q);
    const match =
      DEMO_QA[q] ?? {
        answer:
          "Grounded strictly in your synced catalog, size charts, and store policies — repeated questions resolve from L1/L2 cache in under 80ms at $0 AI cost.",
        citations: ["Product Context", "Store Policies"],
      };
    setDemoReply(match);
  };

  return (
    <div className={styles.page}>
      <header className={styles.nav}>
        <div className={styles.brand}>
          <span className={styles.brandMark}>G</span>
          <span>Gimik AI</span>
        </div>
        <button
          type="button"
          className={styles.mobileMenuBtn}
          aria-expanded={mobileMenuOpen}
          aria-controls="gimik-public-nav"
          onClick={() => setMobileMenuOpen((v) => !v)}
        >
          {mobileMenuOpen ? "Close" : "Menu"}
        </button>
        <nav
          id="gimik-public-nav"
          className={`${styles.navLinks} ${mobileMenuOpen ? styles.navLinksOpen : ""}`}
        >
          <a href="/audit">Free PDP Auditor</a>
          <a href="#compare">vs. Chatbots</a>
          <a href="#demo">Live Demo</a>
          <a href="#roi">ROI Calculator</a>
          <a href="#pricing">Pricing</a>
          <a href="/login">Sign in</a>
          <a href="/connect" className={styles.navCta}>
            Start 14-Day Trial
          </a>
        </nav>
      </header>

      <main className={styles.main}>
        {/* Hero */}
        <section className={styles.hero}>
          <div className={styles.pill}>
            PDP Conversion &amp; Return-Prevention Engine · Complements Shopify Inbox &amp; Gorgias
          </div>
          <h1 className={styles.heading}>
            Plug the conversion leak right below your Add to Cart button
          </h1>
          <p className={styles.lead}>
            Corner chat bubbles are often ignored on product pages and create support tickets. Gimik AI
            sits inline on your Product Page—answering sizing, compatibility &amp; shipping doubts,
            injecting FAQPage SEO schema, and rescuing disqualifying questions with alternative
            products.
          </p>

          <form className={styles.auditHeroForm} method="get" action="/audit">
            <input
              className={styles.input}
              type="url"
              name="url"
              required
              placeholder="Paste any Shopify or WooCommerce product URL for a free 5-doubt audit..."
              aria-label="Product URL to audit"
            />
            <button className={styles.primaryBtn} type="submit">
              Audit Product Page Free →
            </button>
          </form>

          <div className={styles.heroActions}>
            <a href="/connect" className={styles.secondaryBtn}>
              Connect Store (14-Day Trial)
            </a>
            <a href="/demo.html" className={styles.secondaryBtn}>
              Open Full SDK Sandbox
            </a>
          </div>

          {showForm && (
            <Form className={styles.shopifyForm} method="post" action="/auth/login">
              <label className={styles.shopifyLabel}>
                <span>Shopify merchant? Enter your store domain</span>
                <div className={styles.shopifyRow}>
                  <input
                    className={styles.input}
                    type="text"
                    name="shop"
                    placeholder="my-store.myshopify.com"
                  />
                  <button className={styles.primaryBtn} type="submit">
                    Log in with Shopify
                  </button>
                </div>
              </label>
            </Form>
          )}
        </section>

        {/* Complement Chatbots, Don't Compete With Them */}
        <section id="compare" className={styles.section}>
          <div className={styles.sectionHeader}>
            <h2>Why Merchants Run Gimik AI Alongside Shopify Inbox &amp; Gorgias</h2>
            <p>
              Keep your free corner chat for post-purchase support. Deploy Gimik AI as the
              pre-purchase conversion &amp; return-prevention layer on every product page.
            </p>
          </div>
          <div className={styles.compareWrap}>
            <table className={styles.compareTable}>
              <thead>
                <tr>
                  <th>Capability</th>
                  <th>Shopify Inbox (Free) / Tidio / Gorgias</th>
                  <th className={styles.compareHighlight}>Gimik AI (PDP Conversion Engine)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>Where it lives</strong></td>
                  <td>Floating corner chat bubble (post-purchase / support vibe)</td>
                  <td className={styles.compareHighlight}>
                    Inline on the Product Page right beside sizing, specs, and Buy buttons
                  </td>
                </tr>
                <tr>
                  <td><strong>SEO &amp; AI Search value</strong></td>
                  <td>Zero (locked inside JS chat iframes)</td>
                  <td className={styles.compareHighlight}>
                    Indexed FAQPage JSON-LD schema directly on every product page
                  </td>
                </tr>
                <tr>
                  <td><strong>Product page improvement</strong></td>
                  <td>Never improves the product page; answers the same question 1,000 times</td>
                  <td className={styles.compareHighlight}>
                    Self-healing PDP: clusters recurring doubts and patches the product page in 1 click
                  </td>
                </tr>
                <tr>
                  <td><strong>Return prevention</strong></td>
                  <td>Reactive (answers after the customer asks)</td>
                  <td className={styles.compareHighlight}>
                    Proactive: surfaces sizing/compatibility answers from Judge.me/Loox reviews before checkout
                  </td>
                </tr>
                <tr>
                  <td><strong>Disqualifying questions</strong></td>
                  <td>Says &ldquo;No, it won&apos;t fit&rdquo; and loses the customer</td>
                  <td className={styles.compareHighlight}>
                    Alternative Product Rescue: 1-click recommended alternative card inside the answer
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Interactive Live Widget Demo */}
        <section id="demo" className={styles.section}>
          <div className={styles.sectionHeader}>
              <h2>Example Widget Preview</h2>
            <p>
              Click any chip or ask a question to see grounded, policy-cited answers with Shadow DOM
              isolation.
            </p>
          </div>
          <div className={styles.demoCard}>
            <div className={styles.demoHeader}>
              <span className={styles.demoSparkle}>✦</span>
              <strong>Have a question about Monsoon Trail Jacket?</strong>
            </div>
            <div className={styles.chips}>
              {Object.keys(DEMO_QA).map((q) => (
                <button
                  key={q}
                  type="button"
                  className={styles.chip}
                  onClick={() => runDemo(q)}
                >
                  {q}
                </button>
              ))}
            </div>
            <form
              className={styles.demoForm}
              onSubmit={(e) => {
                e.preventDefault();
                runDemo(demoQuestion);
              }}
            >
              <input
                type="text"
                className={styles.input}
                value={demoQuestion}
                onChange={(e) => setDemoQuestion(e.target.value)}
                aria-label="Try a product question"
              />
              <button type="submit" className={styles.primaryBtn}>
                Ask
              </button>
            </form>
            <div className={styles.demoAnswer}>
              <p>{demoReply.answer}</p>
              <div className={styles.citations}>
                {demoReply.citations.map((c) => (
                  <span key={c} className={styles.citationPill}>
                    {c}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ROI Calculator */}
        <section id="roi" className={styles.section}>
          <div className={styles.sectionHeader}>
            <h2>Support Deflection &amp; ROI Calculator</h2>
            <p>Estimate how many pre-purchase tickets Gimik deflects every month.</p>
          </div>
          <div className={styles.roiGrid}>
            <div className={styles.roiControls}>
              <label className={styles.sliderField}>
                <span>Question rate assumption (%): <strong>{questionRatePct}%</strong></span>
                <input
                  type="number"
                  min={0.5}
                  max={25}
                  step={0.5}
                  value={questionRatePct}
                  onChange={(e) => setQuestionRatePct(Number(e.target.value) || 0)}
                />
              </label>
              <label className={styles.sliderField}>
                <span>Deflection rate assumption (%): <strong>{deflectionRatePct}%</strong></span>
                <input
                  type="number"
                  min={10}
                  max={100}
                  step={1}
                  value={deflectionRatePct}
                  onChange={(e) => setDeflectionRatePct(Number(e.target.value) || 0)}
                />
              </label>
              <label className={styles.sliderField}>
                <span>
                  Monthly PDP Visitors: <strong>{monthlyTraffic.toLocaleString()}</strong>
                </span>
                <input
                  type="range"
                  min={2000}
                  max={200000}
                  step={1000}
                  value={monthlyTraffic}
                  onChange={(e) => setMonthlyTraffic(Number(e.target.value))}
                />
              </label>
              <label className={styles.sliderField}>
                <span>
                  Avg. Support Ticket Cost: <strong>${ticketCost}</strong>
                </span>
                <input
                  type="range"
                  min={2}
                  max={25}
                  step={1}
                  value={ticketCost}
                  onChange={(e) => setTicketCost(Number(e.target.value))}
                />
              </label>
            </div>
            <div className={styles.roiStats}>
              <div className={styles.statBox}>
                <span>Deflected Tickets / mo</span>
                <strong>{deflectedTickets.toLocaleString()}</strong>
              </div>
              <div className={styles.statBox}>
                <span>Est. Support Savings / mo</span>
                <strong>${monthlySavings.toLocaleString()}</strong>
              </div>
            </div>
          </div>
        </section>

        {/* Pro vs Growth Matrix */}
        <section id="pricing" className={styles.section}>
          <div className={styles.sectionHeader}>
            <h2>Simple, Paid-Only Plans (14-Day Free Trial)</h2>
            <p>Start free for 14 days on Pro or Growth. Zero revenue share.</p>
          </div>
          <div className={styles.pricingGrid}>
            {(["PRO", "GROWTH"] as const).map((tier) => {
              const plan = plans[tier];
              return (
                <div
                  key={tier}
                  className={tier === "GROWTH" ? styles.planCardFeatured : styles.planCard}
                >
                  <div>
                    <div className={styles.planTop}>
                      <h3>{plan.name}</h3>
                      {tier === "GROWTH" && <span className={styles.badge}>Most Popular</span>}
                    </div>
                    <p className={styles.planPrice}>{plan.priceLabel}</p>
                    <ul className={styles.featureList}>
                      {plan.features.map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                  </div>
                  <a href="/pricing" className={styles.primaryBtn}>
                    Start {plan.name} Trial →
                  </a>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <span>Gimik</span>
        <div className={styles.footerLinks}>
          <a href="/pricing">Pricing</a>
          <a href="/support">Support</a>
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <a href="/cookies">Cookies</a>
          <a href="/dpa">DPA</a>
          <a href="/subprocessors">Subprocessors</a>
          <a href="/security">Security</a>
        </div>
      </footer>
    </div>
  );
}

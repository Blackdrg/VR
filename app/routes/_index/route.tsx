import { useState } from "react";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { Form, redirect, useLoaderData } from "react-router";

export const meta: MetaFunction = () => [
  { title: "Gimik AI — Pre-Purchase Product FAQ & Objection Buster" },
  {
    name: "description",
    content:
      "Turn pre-purchase shopper doubts into Add-to-Cart conversions with grounded AI product Q&A.",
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

  const estimatedQuestions = Math.round(monthlyTraffic * 0.035);
  const deflectedTickets = Math.round(estimatedQuestions * 0.72);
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
          <span>Gimik AI Product FAQ</span>
        </div>
        <nav className={styles.navLinks}>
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
          <div className={styles.pill}>14-Day Free Trial · Shopify, WooCommerce &amp; Custom</div>
          <h1 className={styles.heading}>
            Turn pre-purchase shopper doubts into Add-to-Cart conversions
          </h1>
          <p className={styles.lead}>
            A fast, grounded AI Q&amp;A widget and omnichannel shopping assistant right below your
            Add to Cart button. 55–65% of questions resolve from semantic cache in under 80ms.
          </p>

          <div className={styles.heroActions}>
            <a href="/connect" className={styles.primaryBtn}>
              Connect Store (14-Day Trial) →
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

        {/* Interactive Live Widget Demo */}
        <section id="demo" className={styles.section}>
          <div className={styles.sectionHeader}>
            <h2>Interactive PDP Widget Preview</h2>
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
        <span>Gimik AI Product FAQ</span>
        <div className={styles.footerLinks}>
          <a href="/pricing">Pricing</a>
          <a href="/support">Support</a>
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
        </div>
      </footer>
    </div>
  );
}

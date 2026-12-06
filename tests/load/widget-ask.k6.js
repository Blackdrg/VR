/* eslint-disable */
import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

// Custom metrics for cache hit ratio & latency breakdown
const cacheHits = new Counter("gimik_cache_hits");
const cacheMisses = new Counter("gimik_cache_misses");
const cacheHitRate = new Rate("gimik_cache_hit_rate");
const cacheHitLatency = new Trend("gimik_cache_hit_ms", true);
const llmLatency = new Trend("gimik_llm_fresh_ms", true);

export const options = {
  scenarios: {
    flash_sale_spike: {
      executor: "ramping-arrival-rate",
      startRate: 5,
      timeUnit: "1s",
      preAllocatedVUs: 50,
      maxVUs: 250,
      stages: [
        { duration: "1m", target: 25 },  // Warm up PgBouncer & Cloud Run instances
        { duration: "3m", target: 80 },  // Sustained flash-sale load (~4,800 req/min)
        { duration: "1m", target: 150 }, // Peak burst to test autoscaling & pool limits
        { duration: "1m", target: 0 },   // Cool down
      ],
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],        // Less than 1% errors (catches P2024 pool timeouts)
    gimik_cache_hit_ms: ["p(95)<150"],     // L1/L2 cache p95 under 150ms
    gimik_llm_fresh_ms: ["p(95)<2500"],    // Gemini fresh call p95 under 2.5s
    gimik_cache_hit_rate: ["rate>0.60"],   // At least 60% served from FaqCache
  },
};

const BASE_URL = __ENV.TARGET_URL || "https://staging-gimik-api.a.run.app";
const WIDGET_JWT = __ENV.STAGING_WIDGET_JWT; // Mint via /api/v1/widget/init for load-test origin
const ORIGIN = __ENV.STAGING_ORIGIN || "https://loadtest.gimik.app";
const PRODUCT_ID = __ENV.PRODUCT_ID || "gid://shopify/Product/1001";

const CACHED_QUESTIONS = [
  "Is this jacket waterproof?",
  "Can I machine wash this?",
  "What is the return policy?",
  "Does this run true to size?",
  "How long does shipping take?",
];

export default function () {
  const isCachedQuery = Math.random() < 0.7;
  const question = isCachedQuery
    ? CACHED_QUESTIONS[Math.floor(Math.random() * CACHED_QUESTIONS.length)]
    : `Unique sizing check for height ${155 + (__ITER % 40)}cm and weight ${50 + (__VU % 45)}kg?`;

  const payload = JSON.stringify({
    productId: PRODUCT_ID,
    variantId: "gid://shopify/ProductVariant/2001",
    question,
    locale: "en",
  });

  const params = {
    headers: {
      "Content-Type": "application/json",
      Origin: ORIGIN,
      Authorization: `Bearer ${WIDGET_JWT}`,
    },
    timeout: "10s",
  };

  const res = http.post(`${BASE_URL}/api/v1/widget/ask`, payload, params);

  const ok = check(res, {
    "status is 200": (r) => r.status === 200,
    "no Prisma pool exhaustion": (r) => !String(r.body).includes("P2024"),
    "has answer body": (r) => {
      try {
        return Boolean(r.json("answer"));
      } catch {
        return false;
      }
    },
  });

  if (ok) {
    const status = res.json("cacheStatus");
    if (status === "L1_HIT" || status === "L2_HIT") {
      cacheHits.add(1);
      cacheHitRate.add(true);
      cacheHitLatency.add(res.timings.duration);
    } else {
      cacheMisses.add(1);
      cacheHitRate.add(false);
      llmLatency.add(res.timings.duration);
    }
  }

  sleep(0.2);
}

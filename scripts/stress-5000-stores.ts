import { execSync, spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const STAGES = [
  { stores: 50, concurrency: 25 },
  { stores: 250, concurrency: 50 },
  { stores: 1000, concurrency: 75 },
  { stores: 2500, concurrency: 100 },
  { stores: 5000, concurrency: 100 },
] as const;

const STAGE_SECONDS = Number(process.env.STRESS_STAGE_SECONDS ?? 20);
const PORT = Number(process.env.STRESS_PORT ?? 3000);
const BASE_URL = `http://localhost:${PORT}`;
const ORIGIN = BASE_URL;
const CRON_SECRET = "stress_cron_secret_local";
const WIDGET_JWT_SECRET = "stress_widget_jwt_secret_local";
const ENC_KEY =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const CACHED_QUESTIONS = [
  "Is this waterproof?",
  "What is the return policy?",
  "How long does shipping take?",
];

function padStore(n: number): string {
  return String(n).padStart(4, "0");
}

function normalizeQuestion(q: string): string {
  return q
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ");
}

function hashQuestion(normalized: string): string {
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return Math.round(sorted[idx]);
}

function readEnvFileUrl(): string {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return "";
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("DATABASE_URL=")) {
      return trimmed.slice("DATABASE_URL=".length).trim().replace(/^["']|["']$/g, "");
    }
  }
  return "";
}

async function resolveWorkingDbUrl(): Promise<{ url: string; hasVector: boolean }> {
  const candidates: string[] = [];
  if (process.env.STRESS_DATABASE_URL) {
    candidates.push(process.env.STRESS_DATABASE_URL);
  }
  const envUrl = readEnvFileUrl();
  if (envUrl) {
    candidates.push(envUrl);
    if (envUrl.includes(":5434/gimik")) {
      candidates.push(envUrl.replace(":5434/gimik", ":5432/gimik_local"));
    }
  }

  for (const url of candidates) {
    const probe = new PrismaClient({ datasources: { db: { url } } });
    try {
      await probe.$queryRaw`SELECT 1`;
      const ext = await probe.$queryRaw<Array<{ exists: boolean }>>`
        SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') AS exists
      `;
      await probe.$disconnect();
      return { url, hasVector: Boolean(ext[0]?.exists) };
    } catch {
      await probe.$disconnect().catch(() => {});
    }
  }
  throw new Error(
    "Could not connect to local PostgreSQL. Set STRESS_DATABASE_URL or start local Postgres.",
  );
}

function getProcessRssMb(pid: number | undefined): number {
  if (!pid) return 0;
  try {
    const out = execSync(
      `powershell -NoProfile -Command "(Get-Process -Id ${pid} -ErrorAction SilentlyContinue).WorkingSet64"`,
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
    const bytes = Number(out);
    return Number.isFinite(bytes) && bytes > 0 ? Math.round(bytes / (1024 * 1024)) : 0;
  } catch {
    return 0;
  }
}

async function waitForHealth(timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/health`, {
        signal: AbortSignal.timeout(2000),
      });
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Server did not become healthy on ${BASE_URL}/health within ${timeoutMs}ms`);
}

async function cleanupStressData(prisma: PrismaClient): Promise<void> {
  console.log("Cleaning up stress_store_* records...");
  await prisma.auditLog.deleteMany({
    where: { tenantId: { startsWith: "stress_store_" } },
  });
  await prisma.tenant.deleteMany({
    where: { id: { startsWith: "stress_store_" } },
  });
  await prisma.shop.deleteMany({
    where: { id: { startsWith: "stress_store_" } },
  });
}

async function seedStoresRange(
  prisma: PrismaClient,
  startIdx: number,
  endIdx: number,
  hasVector: boolean,
): Promise<number> {
  const t0 = performance.now();
  const CHUNK = 250;
  const platforms = ["SHOPIFY", "WOOCOMMERCE", "BIGCOMMERCE"] as const;
  const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);

  for (let offset = startIdx; offset <= endIdx; offset += CHUNK) {
    const chunkEnd = Math.min(endIdx, offset + CHUNK - 1);
    const tenants: Array<{
      id: string;
      name: string;
      planTier: string;
      monthlyQuestionCap: number;
      supportEmail: string;
      publishableKey: string;
      allowedOrigins: string;
      subscriptionStatus: string;
    }> = [];
    const shops: Array<{
      id: string;
      tenantId: string;
      shopDomain: string;
      planTier: string;
      monthlyQuestionCap: number;
      supportEmail: string;
    }> = [];
    const connections: Array<{
      id: string;
      tenantId: string;
      platform: string;
      externalStoreId: string;
      storeUrl: string;
    }> = [];
    const widgetConfigs: Array<{
      id: string;
      shopId: string;
      isEnabled: boolean;
    }> = [];
    const products: Array<{
      id: string;
      shopId: string;
      shopifyProductId: string;
      title: string;
      descriptionText: string;
      variantsSummary: string;
    }> = [];
    const faqs: Array<{
      id: string;
      shopId: string;
      shopifyProductId: string;
      questionHash: string;
      originalQuestion: string;
      answerText: string;
      expiresAt: Date;
    }> = [];

    for (let i = offset; i <= chunkEnd; i += 1) {
      const code = padStore(i);
      const tenantId = `stress_store_t_${code}`;
      const shopId = `stress_store_s_${code}`;
      const platform = platforms[i % platforms.length];

      tenants.push({
        id: tenantId,
        name: `Stress Store ${code}`,
        planTier: "PRO",
        monthlyQuestionCap: 8000,
        supportEmail: `support@stress_store_${code}.example.com`,
        publishableKey: `pk_live_stress_${code}`,
        allowedOrigins: JSON.stringify([ORIGIN]),
        subscriptionStatus: "ACTIVE",
      });

      shops.push({
        id: shopId,
        tenantId,
        shopDomain: `stress_store_${code}.myshopify.com`,
        planTier: "PRO",
        monthlyQuestionCap: 8000,
        supportEmail: `support@stress_store_${code}.example.com`,
      });

      connections.push({
        id: `stress_store_c_${code}`,
        tenantId,
        platform,
        externalStoreId: `stress_ext_${code}`,
        storeUrl: `https://stress_store_${code}.example.com`,
      });

      widgetConfigs.push({
        id: `stress_store_wc_${code}`,
        shopId,
        isEnabled: true,
      });

      for (let p = 1; p <= 5; p += 1) {
        const prodGid = `gid://shopify/Product/${i * 10 + p}`;
        products.push({
          id: `stress_store_p_${code}_${p}`,
          shopId,
          shopifyProductId: prodGid,
          title: `Stress Product ${code}-${p}`,
          descriptionText:
            "Waterproof 3-layer shell jacket with 30-day return guarantee and 2-3 day shipping.",
          variantsSummary: "M / Black ($99, In stock); L / Olive ($99, In stock)",
        });
      }

      const firstProdGid = `gid://shopify/Product/${i * 10 + 1}`;
      for (let f = 0; f < CACHED_QUESTIONS.length; f += 1) {
        const q = CACHED_QUESTIONS[f];
        faqs.push({
          id: `stress_store_fc_${code}_${f + 1}`,
          shopId,
          shopifyProductId: firstProdGid,
          questionHash: hashQuestion(normalizeQuestion(q)),
          originalQuestion: q,
          answerText: `Verified cached answer for ${q} (Store ${code}).`,
          expiresAt,
        });
      }
    }

    await prisma.tenant.createMany({ data: tenants, skipDuplicates: true });
    await prisma.shop.createMany({ data: shops, skipDuplicates: true });
    await prisma.storeConnection.createMany({ data: connections, skipDuplicates: true });
    await prisma.widgetConfig.createMany({ data: widgetConfigs, skipDuplicates: true });
    await prisma.productContext.createMany({ data: products, skipDuplicates: true });
    await prisma.faqCache.createMany({ data: faqs, skipDuplicates: true });

    if (hasVector) {
      // Seed deterministic 768-dim zero-normed unit vector for newly inserted rows when pgvector is enabled
      const vec = `[${Array.from({ length: 768 }, (_, k) => (k === 0 ? "1" : "0")).join(",")}]`;
      await prisma.$executeRawUnsafe(
        `UPDATE "ProductContext" SET embedding = $1::vector WHERE id LIKE 'stress_store_p_%' AND embedding IS NULL`,
        vec,
      );
      await prisma.$executeRawUnsafe(
        `UPDATE "FaqCache" SET embedding = $1::vector WHERE id LIKE 'stress_store_fc_%' AND embedding IS NULL`,
        vec,
      );
    }
  }

  return Math.round(performance.now() - t0);
}

interface StageMetrics {
  stores: number;
  concurrency: number;
  seedMs: number;
  tenantCount: number;
  productCount: number;
  faqCount: number;
  totalReqs: number;
  rps: number;
  errorRatePct: number;
  p2024Count: number;
  configP50: number;
  configP95: number;
  configP99: number;
  askHitP50: number;
  askHitP95: number;
  askHitP99: number;
  askFreshP50: number;
  askFreshP95: number;
  askFreshP99: number;
  impP50: number;
  impP95: number;
  impP99: number;
  rssBeforeMb: number;
  rssAfterMb: number;
  billingCronMs: number | null;
  catalogCronMs: number | null;
}

async function runConcurrencyWave(
  storeCount: number,
  concurrency: number,
  durationSec: number,
): Promise<Omit<StageMetrics, "stores" | "concurrency" | "seedMs" | "tenantCount" | "productCount" | "faqCount" | "rssBeforeMb" | "rssAfterMb" | "billingCronMs" | "catalogCronMs">> {
  const tokenCache = new Map<number, string>();
  const configLat: number[] = [];
  const askHitLat: number[] = [];
  const askFreshLat: number[] = [];
  const impLat: number[] = [];
  let totalReqs = 0;
  let errorCount = 0;
  let p2024Count = 0;

  const endTime = Date.now() + durationSec * 1000;

  async function getWidgetToken(storeIdx: number): Promise<string> {
    const existing = tokenCache.get(storeIdx);
    if (existing) return existing;
    const key = `pk_live_stress_${padStore(storeIdx)}`;
    const res = await fetch(`${BASE_URL}/api/v1/widget/init`, {
      method: "POST",
      headers: { Origin: ORIGIN, "x-gimik-key": key },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const json = (await res.json()) as { token?: string };
      if (json.token) {
        tokenCache.set(storeIdx, json.token);
        return json.token;
      }
    }
    return "";
  }

  async function worker(workerId: number): Promise<void> {
    let iter = 0;
    while (Date.now() < endTime) {
      iter += 1;
      const storeIdx = 1 + ((workerId * 37 + iter) % storeCount);
      const code = padStore(storeIdx);
      const key = `pk_live_stress_${code}`;
      const productId = String(storeIdx * 10 + 1);
      const roll = Math.random();
      const t0 = performance.now();

      try {
        if (roll < 0.4) {
          const res = await fetch(
            `${BASE_URL}/api/v1/widget/config?productId=${productId}`,
            {
              headers: { Origin: ORIGIN, "x-gimik-key": key },
              signal: AbortSignal.timeout(8000),
            },
          );
          const ms = performance.now() - t0;
          totalReqs += 1;
          configLat.push(ms);
          if (!res.ok) {
            errorCount += 1;
            const txt = await res.text();
            if (txt.includes("P2024")) p2024Count += 1;
          }
        } else if (roll < 0.85) {
          const token = await getWidgetToken(storeIdx);
          const isHit = Math.random() < 0.7;
          const question = isHit
            ? CACHED_QUESTIONS[(workerId + iter) % CACHED_QUESTIONS.length]
            : `Unique sizing check for store ${code} w${workerId} i${iter}?`;
          const res = await fetch(`${BASE_URL}/api/v1/widget/ask`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Origin: ORIGIN,
              "x-gimik-key": key,
              ...(token ? { "x-gimik-widget-token": token } : {}),
            },
            body: JSON.stringify({ productId, question }),
            signal: AbortSignal.timeout(10000),
          });
          const ms = performance.now() - t0;
          totalReqs += 1;
          if (!res.ok) {
            errorCount += 1;
            const txt = await res.text();
            if (txt.includes("P2024")) p2024Count += 1;
          } else {
            const json = (await res.json()) as { cached?: boolean };
            if (json.cached) askHitLat.push(ms);
            else askFreshLat.push(ms);
          }
        } else {
          const res = await fetch(`${BASE_URL}/api/v1/widget/impression`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Origin: ORIGIN,
              "x-gimik-key": key,
            },
            body: JSON.stringify({ count: 1, productId }),
            signal: AbortSignal.timeout(8000),
          });
          const ms = performance.now() - t0;
          totalReqs += 1;
          impLat.push(ms);
          if (!res.ok) {
            errorCount += 1;
            const txt = await res.text();
            if (txt.includes("P2024")) p2024Count += 1;
          }
        }
      } catch {
        totalReqs += 1;
        errorCount += 1;
      }
    }
  }

  const waveStart = performance.now();
  await Promise.all(Array.from({ length: concurrency }, (_, w) => worker(w)));
  const elapsedSec = Math.max(0.1, (performance.now() - waveStart) / 1000);

  configLat.sort((a, b) => a - b);
  askHitLat.sort((a, b) => a - b);
  askFreshLat.sort((a, b) => a - b);
  impLat.sort((a, b) => a - b);

  return {
    totalReqs,
    rps: Math.round((totalReqs / elapsedSec) * 10) / 10,
    errorRatePct: totalReqs ? Math.round((errorCount / totalReqs) * 10000) / 100 : 0,
    p2024Count,
    configP50: percentile(configLat, 50),
    configP95: percentile(configLat, 95),
    configP99: percentile(configLat, 99),
    askHitP50: percentile(askHitLat, 50),
    askHitP95: percentile(askHitLat, 95),
    askHitP99: percentile(askHitLat, 99),
    askFreshP50: percentile(askFreshLat, 50),
    askFreshP95: percentile(askFreshLat, 95),
    askFreshP99: percentile(askFreshLat, 99),
    impP50: percentile(impLat, 50),
    impP95: percentile(impLat, 95),
    impP99: percentile(impLat, 99),
  };
}

async function triggerCron(cronPath: string): Promise<number> {
  const t0 = performance.now();
  const res = await fetch(`${BASE_URL}${cronPath}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${CRON_SECRET}` },
    signal: AbortSignal.timeout(120_000),
  });
  const ms = Math.round(performance.now() - t0);
  if (!res.ok) {
    throw new Error(`Cron ${cronPath} failed with status ${res.status}`);
  }
  return ms;
}

async function main(): Promise<void> {
  const keepData = process.argv.includes("--keep-data");
  const skipBuild = process.argv.includes("--skip-build");

  const { url: dbUrl, hasVector } = await resolveWorkingDbUrl();
  console.log(`Connected to local PostgreSQL (pgvector=${hasVector}).`);

  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  let serverProc: ChildProcess | null = null;

  const shutdown = async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill("SIGTERM");
    }
    if (!keepData) {
      await cleanupStressData(prisma).catch(() => {});
    }
    await prisma.$disconnect().catch(() => {});
  };

  process.on("SIGINT", async () => {
    await shutdown();
    process.exit(130);
  });

  try {
    await cleanupStressData(prisma);

    if (!skipBuild) {
      console.log("Building production bundle (npm run build)...");
      execSync("npm run build", { stdio: "inherit" });
    }

    console.log(`Starting local server on port ${PORT} with STRESS_MOCK_EXTERNAL=1...`);
    serverProc = spawn(
      process.execPath,
      ["./node_modules/@react-router/serve/dist/cli.js", "./build/server/index.js"],
      {
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          ...process.env,
          NODE_ENV: "production",
          PORT: String(PORT),
          DATABASE_URL: dbUrl,
          DIRECT_URL: dbUrl,
          SKIP_ENV_VALIDATION: "1",
          STRESS_MOCK_EXTERNAL: "1",
          STRESS_DISABLE_IP_RATELIMIT: "1",
          REQUIRE_WIDGET_SESSION_TOKEN: "true",
          CRON_SECRET,
          WIDGET_JWT_SECRET,
          CREDENTIALS_ENCRYPTION_KEY: ENC_KEY,
        },
      },
    );

    const serverLogs: string[] = [];
    const appendLog = (chunk: Buffer) => {
      for (const line of chunk.toString("utf8").split(/\r?\n/)) {
        if (line.trim()) {
          serverLogs.push(line);
          if (serverLogs.length > 50) serverLogs.shift();
        }
      }
    };
    serverProc.stdout?.on("data", appendLog);
    serverProc.stderr?.on("data", appendLog);
    serverProc.on("exit", (code, signal) => {
      console.error(
        `[SERVER EXIT] code=${code} signal=${signal}\nLast logs:\n${serverLogs.join("\n")}`,
      );
    });

    await waitForHealth();
    console.log("Server /health returned 200 OK.");

    const results: StageMetrics[] = [];
    let seededSoFar = 0;

    for (const stage of STAGES) {
      console.log(`\n=== Stage: ${stage.stores} stores (concurrency=${stage.concurrency}) ===`);
      const seedMs = await seedStoresRange(prisma, seededSoFar + 1, stage.stores, hasVector);
      seededSoFar = stage.stores;

      const [tenantCount, productCount, faqCount] = await Promise.all([
        prisma.tenant.count({ where: { id: { startsWith: "stress_store_" } } }),
        prisma.productContext.count({ where: { id: { startsWith: "stress_store_" } } }),
        prisma.faqCache.count({ where: { id: { startsWith: "stress_store_" } } }),
      ]);

      const rssBeforeMb = getProcessRssMb(serverProc.pid);
      const wave = await runConcurrencyWave(stage.stores, stage.concurrency, STAGE_SECONDS);
      const rssAfterMb = getProcessRssMb(serverProc.pid);

      let billingCronMs: number | null = null;
      let catalogCronMs: number | null = null;
      if (stage.stores === 1000 || stage.stores === 5000) {
        billingCronMs = await triggerCron("/cron/billing-maintenance");
        catalogCronMs = await triggerCron("/cron/catalog-sync");
      }

      results.push({
        stores: stage.stores,
        concurrency: stage.concurrency,
        seedMs,
        tenantCount,
        productCount,
        faqCount,
        ...wave,
        rssBeforeMb,
        rssAfterMb,
        billingCronMs,
        catalogCronMs,
      });

      console.log(
        `Stage ${stage.stores}: RPS=${wave.rps}, Reqs=${wave.totalReqs}, Err=${wave.errorRatePct}%, P2024=${wave.p2024Count}, RSS=${rssBeforeMb}->${rssAfterMb}MB`,
      );
    }

    const lines: string[] = [
      "# Local 5,000-Store Stress Test Report",
      "",
      `- **Timestamp:** ${new Date().toISOString()}`,
      `- **pgvector Active:** ${hasVector ? "Yes" : "No (used pg_trgm + L1 SHA-256 cache)"}`,
      `- **Stage Duration:** ${STAGE_SECONDS}s per stage`,
      `- **Mock Mode:** \`STRESS_MOCK_EXTERNAL=1\` (Zero external API calls)`,
      "",
      "| Stores | Conc | Seed (ms) | Rows (T / P / F) | Total Reqs | RPS | Err % | P2024 | Config p50/p95/p99 (ms) | Ask Hit p50/p95/p99 (ms) | Ask Fresh p50/p95/p99 (ms) | Imp p50/p95/p99 (ms) | RSS (MB) | Billing Cron | Catalog Cron |",
      "|---:|---:|---:|---|---:|---:|---:|---:|---|---|---|---|---|---:|---:|---:|",
    ];

    for (const r of results) {
      const bCron = r.billingCronMs === null ? "—" : `${r.billingCronMs}ms (${r.billingCronMs < 60000 ? "PASS" : "FAIL"})`;
      const cCron = r.catalogCronMs === null ? "—" : `${r.catalogCronMs}ms (${r.catalogCronMs < 60000 ? "PASS" : "FAIL"})`;
      lines.push(
        `| ${r.stores} | ${r.concurrency} | ${r.seedMs} | ${r.tenantCount} / ${r.productCount} / ${r.faqCount} | ${r.totalReqs} | ${r.rps} | ${r.errorRatePct}% | ${r.p2024Count} | ${r.configP50}/${r.configP95}/${r.configP99} | ${r.askHitP50}/${r.askHitP95}/${r.askHitP99} | ${r.askFreshP50}/${r.askFreshP95}/${r.askFreshP99} | ${r.impP50}/${r.impP95}/${r.impP99} | ${r.rssBeforeMb}->${r.rssAfterMb} | ${bCron} | ${cCron} |`,
      );
    }

    const report = lines.join("\n") + "\n";
    console.log("\n" + report);
    fs.mkdirSync(path.resolve(process.cwd(), "test-results"), { recursive: true });
    fs.writeFileSync(
      path.resolve(process.cwd(), "test-results/local-5000-stress-report.md"),
      report,
      "utf8",
    );
  } finally {
    await shutdown();
  }
}

main().catch((err) => {
  console.error("Stress test failed:", err);
  process.exit(1);
});

import http from "node:http";

const PORT = Number.parseInt(process.env.PORT || "4010", 10);

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

let verifyToken = "";

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const path = url.pathname;
  const rawBody = await readBody(req);

  if (path === "/__staging/set-verify-token" && req.method === "POST") {
    try {
      const parsed = JSON.parse(rawBody || "{}");
      verifyToken = String(parsed.token || "");
    } catch {
      verifyToken = rawBody.trim();
    }
    return json(res, 200, { ok: true, verifyToken });
  }

  if (path === "/.well-known/gimik-verify.txt") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    return res.end(verifyToken);
  }

  if (path === "/health") {
    return json(res, 200, { ok: true, service: "gimik-staging-mocks" });
  }

  // Gemini generateContent
  if (path.includes(":generateContent")) {
    return json(res, 200, {
      candidates: [
        {
          content: {
            role: "model",
            parts: [
              {
                text: "This is a staging mock response from Gemini. Please check the product details on the store page.",
              },
            ],
          },
          finishReason: "STOP",
        },
      ],
      usageMetadata: {
        promptTokenCount: 24,
        candidatesTokenCount: 16,
        totalTokenCount: 40,
      },
    });
  }

  // Gemini embedContent
  if (path.includes(":embedContent")) {
    const values = Array.from({ length: 768 }, (_, i) =>
      Number((Math.sin(i + rawBody.length) * 0.1).toFixed(6)),
    );
    return json(res, 200, { embedding: { values } });
  }

  // Stripe Checkout Session
  if (path === "/v1/checkout/sessions" && req.method === "POST") {
    return json(res, 200, {
      id: `cs_test_${Date.now()}`,
      url: "https://localhost:8443/app/billing?mock_stripe=success",
      subscription: `sub_test_${Date.now()}`,
    });
  }

  // Stripe Billing Portal
  if (path === "/v1/billing_portal/sessions" && req.method === "POST") {
    return json(res, 200, {
      id: `bps_test_${Date.now()}`,
      url: "https://localhost:8443/app/billing?mock_portal=1",
    });
  }

  // Stripe Subscription update/cancel
  if (path.startsWith("/v1/subscriptions/")) {
    const subId = path.split("/").pop();
    return json(res, 200, {
      id: subId,
      status: req.method === "DELETE" ? "canceled" : "active",
    });
  }

  // Stripe Meter Events
  if (path === "/v1/billing/meter_events" && req.method === "POST") {
    return json(res, 200, { identifier: `mtr_${Date.now()}` });
  }

  // Razorpay Subscriptions
  if (path === "/v1/subscriptions" && req.method === "POST") {
    return json(res, 200, {
      id: `sub_rzp_${Date.now()}`,
      short_url: "https://localhost:8443/app/billing?mock_razorpay=success",
      status: "created",
    });
  }

  if (path.startsWith("/v1/subscriptions/") && path.endsWith("/cancel")) {
    return json(res, 200, { status: "cancelled" });
  }

  // WhatsApp Graph API
  if (path.endsWith("/messages") && req.method === "POST") {
    return json(res, 200, {
      messaging_product: "whatsapp",
      messages: [{ id: `wamid.staging.${Date.now()}` }],
    });
  }

  // Shopify Admin GraphQL
  if (path.includes("/graphql.json") && req.method === "POST") {
    return json(res, 200, {
      data: {
        currentAppInstallation: {
          activeSubscriptions: [],
        },
      },
    });
  }

  return json(res, 404, { error: "Mock route not found", path });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Staging mock server listening on port ${PORT}`);
});

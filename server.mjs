import express from "express";
import { createRequestHandler } from "@react-router/express";

const app = express();
const trustProxyHops = Number.parseInt(
  process.env.TRUST_PROXY_HOPS || "1",
  10,
);
app.set("trust proxy", Number.isFinite(trustProxyHops) ? trustProxyHops : 1);

app.use(
  "/assets",
  express.static("build/client/assets", { immutable: true, maxAge: "1y" }),
);
app.use(express.static("build/client", { maxAge: "1h" }));
app.use(express.static("public", { maxAge: "1h" }));

app.all(
  "*",
  createRequestHandler({
    build: () => import("./build/server/index.js"),
  }),
);

const port = Number.parseInt(process.env.PORT || "8080", 10);
const server = app.listen(port, "0.0.0.0", () => {
  console.log(`Server listening on port ${port} (trust_proxy=${app.get("trust proxy")})`);
});

function shutdown(signal) {
  console.log(`Received ${signal}, shutting down gracefully...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

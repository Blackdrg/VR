import fs from "node:fs/promises";
import path from "node:path";
import type { LoaderFunctionArgs } from "react-router";

/**
 * Versioned CDN-cacheable SDK endpoint (GET /sdk/v1/gimik-sdk.js).
 * Emits long-lived stale-while-revalidate headers for Cloudflare / GCP Cloud CDN.
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
      },
    });
  }

  const sdkPath = path.resolve(process.cwd(), "public", "sdk", "gimik-sdk.js");
  const source = await fs.readFile(sdkPath, "utf8");

  return new Response(source, {
    status: 200,
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
      "Access-Control-Allow-Origin": "*",
      "X-Content-Type-Options": "nosniff",
    },
  });
};

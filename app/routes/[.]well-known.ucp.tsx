import type { LoaderFunctionArgs } from "react-router";

/**
 * Universal Commerce Protocol (UCP) discovery profile at /.well-known/ucp
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const origin = new URL(request.url).origin;

  return new Response(
    JSON.stringify({
      version: "2026-10",
      provider: "Gimik Omnichannel Commerce AI",
      services: {
        mcp: {
          endpoint: `${origin}/api/ucp/mcp`,
          transport: "http-jsonrpc",
          auth: "x-gimik-key",
        },
      },
      capabilities: ["catalog.search", "faq.truth", "cart.link"],
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=300",
      },
    },
  );
};

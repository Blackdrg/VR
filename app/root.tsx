import { isRouteErrorResponse, Link, Links, Meta, Outlet, Scripts, ScrollRestoration, useRouteError } from "react-router";
import "./styles/tokens.css";
import "./styles/tokens.css";

export const meta = () => [{ title: "Gimik AI" }];

export default function App() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <link rel="preconnect" href="https://cdn.shopify.com/" />
        <link
          rel="stylesheet"
          href="https://cdn.shopify.com/static/fonts/inter/v4/styles.css"
        />
        <Meta />
        <Links />
        <style>{`:focus-visible { outline: 2px solid #1d4ed8 !important; outline-offset: 2px !important; }`}</style>
      </head>
      <body>
        <Outlet />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  const is404 = isRouteErrorResponse(error) && error.status === 404;
  const title = is404 ? "Page not found" : "Something went wrong";
  const description = is404
    ? "The page you requested does not exist or may have moved."
    : "An unexpected error occurred. Please try again or return to the dashboard.";

  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <title>{`${title} · Gimik AI`}</title>
        <Meta />
        <Links />
        <style>{`:focus-visible { outline: 2px solid #1d4ed8 !important; outline-offset: 2px !important; }`}</style>
      </head>
      <body style={{ margin: 0, fontFamily: "Inter, system-ui, sans-serif", background: "#f8fafc", color: "#0f172a" }}>
        <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: "24px" }}>
          <div style={{ maxWidth: "460px", width: "100%", background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "16px", padding: "32px", textAlign: "center", boxShadow: "0 4px 24px rgba(15,23,42,0.06)" }}>
            <div style={{ fontSize: "13px", fontWeight: 700, color: "#4f46e5", letterSpacing: "0.04em", textTransform: "uppercase", marginBottom: "8px" }}>
              {is404 ? "404 · Gimik AI" : "Error · Gimik AI"}
            </div>
            <h1 style={{ margin: "0 0 8px", fontSize: "24px", fontWeight: 700 }}>{title}</h1>
            <p style={{ margin: "0 0 24px", fontSize: "14px", color: "#475569", lineHeight: 1.5 }}>{description}</p>
            <div style={{ display: "flex", gap: "12px", justifyContent: "center", flexWrap: "wrap" }}>
              <Link to="/app" style={{ padding: "10px 18px", borderRadius: "8px", background: "#4f46e5", color: "#ffffff", textDecoration: "none", fontSize: "14px", fontWeight: 600 }}>
                Go to Dashboard
              </Link>
              <Link to="/" style={{ padding: "10px 18px", borderRadius: "8px", border: "1px solid #cbd5e1", background: "#ffffff", color: "#0f172a", textDecoration: "none", fontSize: "14px", fontWeight: 600 }}>
                Back to Home
              </Link>
            </div>
          </div>
        </main>
        <Scripts />
      </body>
    </html>
  );
}

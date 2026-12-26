import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function parseScopes(raw: string): string[] {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .sort();
}

describe("T15 Shopify scopes consistency", () => {
  it("uses the exact same scope list in shopify.app.toml, infra/main.tf, and .env.example", () => {
    const root = process.cwd();
    const toml = fs.readFileSync(path.join(root, "shopify.app.toml"), "utf8");
    const tf = fs.readFileSync(path.join(root, "infra/main.tf"), "utf8");
    const envEx = fs.readFileSync(path.join(root, ".env.example"), "utf8");

    const tomlMatch = toml.match(/^scopes\s*=\s*"([^"]+)"/m);
    const tfMatch = tf.match(/variable\s+"shopify_scopes"\s*\{[^}]*default\s*=\s*"([^"]+)"/s);
    const envMatch = envEx.match(/^SCOPES=(.+)$/m);

    expect(tomlMatch).not.toBeNull();
    expect(tfMatch).not.toBeNull();
    expect(envMatch).not.toBeNull();

    const tomlScopes = parseScopes(tomlMatch![1]);
    const tfScopes = parseScopes(tfMatch![1]);
    const envScopes = parseScopes(envMatch![1]);

    expect(tfScopes).toEqual(tomlScopes);
    expect(envScopes).toEqual(tomlScopes);
  });
});

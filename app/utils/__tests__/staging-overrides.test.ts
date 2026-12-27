import { afterEach, describe, expect, it } from "vitest";
import { validateStagingOverrides } from "../staging-overrides.server";

describe("Staging overrides production guard", () => {
  const origAllow = process.env.ALLOW_LOCAL_STAGING_OVERRIDES;
  const origAppUrl = process.env.SHOPIFY_APP_URL;

  afterEach(() => {
    if (origAllow === undefined) delete process.env.ALLOW_LOCAL_STAGING_OVERRIDES;
    else process.env.ALLOW_LOCAL_STAGING_OVERRIDES = origAllow;
    if (origAppUrl === undefined) delete process.env.SHOPIFY_APP_URL;
    else process.env.SHOPIFY_APP_URL = origAppUrl;
  });

  it("refuses to start when ALLOW_LOCAL_STAGING_OVERRIDES=true and SHOPIFY_APP_URL is public", () => {
    process.env.ALLOW_LOCAL_STAGING_OVERRIDES = "true";
    process.env.SHOPIFY_APP_URL = "https://app.gimik.example.com";
    expect(() => validateStagingOverrides()).toThrow(/Refusing to start/i);
  });

  it("allows startup when ALLOW_LOCAL_STAGING_OVERRIDES=true and SHOPIFY_APP_URL is localhost", () => {
    process.env.ALLOW_LOCAL_STAGING_OVERRIDES = "true";
    process.env.SHOPIFY_APP_URL = "https://localhost:8443";
    expect(() => validateStagingOverrides()).not.toThrow();
  });
});

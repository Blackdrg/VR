import { describe, expect, it } from "vitest";
import {
  isPrivateOrReservedIp,
  safeFetchPublicUrl,
  validatePublicProductUrl,
} from "../pdp-auditor.server";

describe("T07 SSRF protection", () => {
  it.each([
    ["127.0.0.1", true],
    ["10.0.0.1", true],
    ["172.16.0.1", true],
    ["192.168.1.1", true],
    ["169.254.169.254", true],
    ["::1", true],
    ["fc00::1", true],
    ["fe80::1", true],
    ["::ffff:127.0.0.1", true],
    ["::ffff:169.254.169.254", true],
    ["8.8.8.8", false],
    ["1.1.1.1", false],
  ])("isPrivateOrReservedIp(%s) -> %s", (ip, expected) => {
    expect(isPrivateOrReservedIp(ip)).toBe(expected);
  });

  it.each([
    "http://localhost/admin",
    "https://127.0.0.1/secret",
    "https://169.254.169.254/latest/meta-data/",
    "https://10.0.0.1/internal",
    "https://172.16.0.1/internal",
    "https://192.168.1.1/internal",
    "https://[::1]/internal",
    "https://[fe80::1]/internal",
  ])("validatePublicProductUrl rejects %s", (rawUrl) => {
    const res = validatePublicProductUrl(rawUrl);
    expect(res.ok).toBe(false);
  });

  it("safeFetchPublicUrl rejects non-https URLs when httpsOnly is true", async () => {
    await expect(
      safeFetchPublicUrl(new URL("http://example.com/feed.xml"), {}, 2000, {
        httpsOnly: true,
      }),
    ).rejects.toThrow(/https/i);
  });
});

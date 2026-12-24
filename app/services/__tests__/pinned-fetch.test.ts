import dns from "node:dns";
import { EventEmitter } from "node:events";
import http from "node:http";
import { afterEach, expect, it, vi } from "vitest";
import { fetchWithPinnedDns } from "../pdp-auditor.server";

afterEach(() => vi.restoreAllMocks());

it("connects to the address it validated, without a second lookup", async () => {
  const lookup = vi
    .spyOn(dns.promises, "lookup")
    .mockResolvedValueOnce([{ address: "93.184.216.34", family: 4 }] as never)
    .mockResolvedValue([{ address: "127.0.0.1", family: 4 }] as never);
  let connectedTo: unknown;
  vi.spyOn(http, "request").mockImplementation(((_url: URL, options: http.RequestOptions, onResponse: (res: unknown) => void) => {
    options.lookup!("rebind.example.com", { all: true }, ((_e: unknown, list: unknown) => {
      connectedTo = list;
    }) as never);
    const res = Object.assign(new EventEmitter(), { statusCode: 204, headers: {} });
    return Object.assign(new EventEmitter(), {
      write: () => true,
      end: () => {
        onResponse(res);
        res.emit("end");
      },
    });
  }) as never);

  const result = await fetchWithPinnedDns("http://rebind.example.com/");

  expect(result.status).toBe(204);
  expect(connectedTo).toEqual([{ address: "93.184.216.34", family: 4 }]);
  expect(lookup).toHaveBeenCalledTimes(1);
});

it("refuses a hostname that resolves to a private address", async () => {
  vi.spyOn(dns.promises, "lookup").mockResolvedValue([{ address: "10.0.0.1", family: 4 }] as never);
  await expect(fetchWithPinnedDns("http://inside.example.com/")).rejects.toThrow(/private/i);
});

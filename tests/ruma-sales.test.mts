import test from "node:test";
import assert from "node:assert/strict";
import { createRumaSalesProxy } from "../lib/ruma-sales-proxy.ts";
import { previousCompleteJakartaWeek, validateRumaSalesDateRange } from "../lib/ruma-sales.ts";

const token = `ruma_sales_production_${"x".repeat(43)}`;
const summaryBody = { environment: "production", timezone: "Asia/Jakarta", currency: "IDR", generatedAt: "2026-11-30T03:00:00.000Z" };

async function json(response: Response) {
  return await response.json() as { error?: { code?: string; message?: string } };
}

test("RUMA sales dates use an inclusive 31-day limit and previous complete Jakarta week", () => {
  assert.equal(validateRumaSalesDateRange("2026-11-01", "2026-11-30"), null);
  assert.equal(validateRumaSalesDateRange("2026-11-01", "2026-12-02"), "Periode maksimal 31 hari.");
  assert.equal(validateRumaSalesDateRange("2026-11-31", "2026-12-01"), "Tanggal harus berformat YYYY-MM-DD.");
  assert.equal(validateRumaSalesDateRange("2026-11-30", "2026-11-01"), "Tanggal mulai tidak boleh melewati tanggal selesai.");
  assert.deepEqual(previousCompleteJakartaWeek("2026-11-30"), { start: "2026-11-23", end: "2026-11-29" });
});

test("RUMA proxy authenticates, forwards filters, and caches summary responses", async () => {
  const requests: Array<{ url: string; authorization: string | null }> = [];
  let upstreamCalls = 0;
  const handler = createRumaSalesProxy({
    getUser: async () => ({ id: "user-1" }),
    baseUrl: "https://order.kopiruma.id",
    token,
    fetchRuma: async (input, init) => {
      upstreamCalls++;
      requests.push({ url: String(input), authorization: new Headers(init?.headers).get("authorization") });
      return new Response(JSON.stringify(summaryBody), { status: 200, headers: { "content-type": "application/json" } });
    },
  });

  const first = await handler(new Request("https://ngapaya.local/api/reports/ruma-sales?view=summary&start=2026-11-23&end=2026-11-29&outletId=outlet-1"));
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("cache-control"), "private, no-cache, no-store, must-revalidate, max-age=0");
  assert.equal(upstreamCalls, 1);
  const firstUrl = new URL(requests[0].url);
  assert.equal(firstUrl.origin, "https://order.kopiruma.id");
  assert.equal(firstUrl.pathname, "/api/integrations/v1/sales/summary");
  assert.equal(firstUrl.searchParams.get("start"), "2026-11-23");
  assert.equal(firstUrl.searchParams.get("end"), "2026-11-29");
  assert.equal(firstUrl.searchParams.get("outletId"), "outlet-1");
  assert.equal(requests[0].authorization, `Bearer ${token}`);

  const cached = await handler(new Request("https://ngapaya.local/api/reports/ruma-sales?view=summary&start=2026-11-23&end=2026-11-29&outletId=outlet-1"));
  assert.equal(cached.status, 200);
  assert.equal(upstreamCalls, 1);
});

test("RUMA proxy forwards paginated orders without forwarding unsupported refresh flag", async () => {
  let requestedUrl = "";
  const handler = createRumaSalesProxy({
    getUser: async () => ({ id: "user-1" }),
    baseUrl: "https://order.kopiruma.id",
    token,
    fetchRuma: async (input) => {
      requestedUrl = String(input);
      return new Response(JSON.stringify({ ...summaryBody, orders: [], nextCursor: null }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  const response = await handler(new Request("https://ngapaya.local/api/reports/ruma-sales?view=orders&start=2026-11-23&end=2026-11-29&cursor=next-page&limit=200&refresh=1"));
  assert.equal(response.status, 200);
  const url = new URL(requestedUrl);
  assert.equal(url.pathname, "/api/integrations/v1/sales/orders");
  assert.equal(url.searchParams.get("cursor"), "next-page");
  assert.equal(url.searchParams.get("limit"), "200");
  assert.equal(url.searchParams.get("refresh"), null);
});

test("RUMA proxy maps authentication, validation, rate-limit, and source errors", async () => {
  const unauthenticated = createRumaSalesProxy({ getUser: async () => null, baseUrl: "https://order.kopiruma.id", token });
  assert.equal((await unauthenticated(new Request("https://ngapaya.local/api/reports/ruma-sales"))).status, 401);

  const handler = createRumaSalesProxy({
    getUser: async () => ({ id: "user-1" }),
    baseUrl: "https://order.kopiruma.id",
    token,
    fetchRuma: async () => new Response("", { status: 429, headers: { "retry-after": "17" } }),
  });
  const invalidView = await handler(new Request("https://ngapaya.local/api/reports/ruma-sales?view=unknown&start=2026-11-23&end=2026-11-29"));
  assert.equal(invalidView.status, 400);
  assert.equal((await json(invalidView)).error?.code, "invalid_view");
  const tooLong = await handler(new Request("https://ngapaya.local/api/reports/ruma-sales?start=2026-01-01&end=2026-02-01"));
  assert.equal(tooLong.status, 422);
  assert.equal((await json(tooLong)).error?.code, "range_too_large");
  const rateLimited = await handler(new Request("https://ngapaya.local/api/reports/ruma-sales?start=2026-11-23&end=2026-11-29"));
  assert.equal(rateLimited.status, 429);
  assert.equal(rateLimited.headers.get("retry-after"), "17");
  assert.equal((await json(rateLimited)).error?.code, "rate_limited");

  const notConfigured = createRumaSalesProxy({ getUser: async () => ({ id: "user-1" }), baseUrl: "http://localhost:3000", token });
  assert.equal((await notConfigured(new Request("https://ngapaya.local/api/reports/ruma-sales?start=2026-11-23&end=2026-11-29"))).status, 503);
});

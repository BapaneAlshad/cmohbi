import { validateRumaSalesDateRange, type RumaSalesView } from "./ruma-sales.ts";

const responseHeaders = {
  "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
  "Pragma": "no-cache",
  "Expires": "0",
  "X-Content-Type-Options": "nosniff",
};

type RumaEnvironment = "production" | "preview";
type RumaSalesProxyOptions = {
  getUser: (request: Request) => Promise<unknown | null>;
  baseUrl?: string;
  token?: string;
  fetchRuma?: typeof fetch;
};

type CacheEntry = { expiresAt: number; body: unknown };
const summaryCache = new Map<string, CacheEntry>();
const summaryCacheTtl = 5 * 60 * 1000;

function failure(status: number, code: string, message: string, extraHeaders: Record<string, string> = {}) {
  return Response.json({ error: { code, message } }, { status, headers: { ...responseHeaders, ...extraHeaders } });
}

function environmentForBaseUrl(value?: string): RumaEnvironment | null {
  try {
    const url = new URL(value || "");
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    if (url.origin === "https://order.kopiruma.id") return "production";
    if (url.origin === "https://tes.kopiruma.id") return "preview";
    return null;
  } catch {
    return null;
  }
}

function validToken(token: string | undefined, environment: RumaEnvironment) {
  return new RegExp(`^ruma_sales_${environment}_[A-Za-z0-9_-]{43}$`).test(token || "");
}

function asView(value: string | null): RumaSalesView | null {
  return value === null || value === "summary" ? "summary" : value === "orders" ? "orders" : null;
}

function validLimit(value: string | null) {
  if (value === null) return 100;
  if (!/^\d+$/.test(value)) return null;
  const limit = Number(value);
  return Number.isInteger(limit) && limit >= 1 && limit <= 200 ? limit : null;
}

function clearExpiredCache(now: number) {
  for (const [key, entry] of summaryCache) if (entry.expiresAt <= now) summaryCache.delete(key);
  while (summaryCache.size > 100) summaryCache.delete(summaryCache.keys().next().value as string);
}

/** Server-only proxy for the RUMA sales API. Authentication is supplied by the caller site. */
export function createRumaSalesProxy({ getUser, baseUrl, token, fetchRuma = fetch }: RumaSalesProxyOptions) {
  return async function handle(request: Request) {
    const user = await getUser(request);
    if (!user) return failure(401, "login_required", "Silakan masuk untuk melihat laporan.");

    try {
      const environment = environmentForBaseUrl(baseUrl);
      if (!environment || !validToken(token, environment)) return failure(503, "not_configured", "Koneksi RUMA belum tersedia.");

      const input = new URL(request.url).searchParams;
      const view = asView(input.get("view"));
      if (!view) return failure(400, "invalid_view", "Jenis laporan tidak valid.");
      const start = input.get("start");
      const end = input.get("end");
      const dateError = start && end ? validateRumaSalesDateRange(start, end) : "Tanggal mulai dan selesai wajib diisi.";
      if (dateError === "Periode maksimal 31 hari.") return failure(422, "range_too_large", dateError);
      if (dateError) return failure(400, "invalid_request", dateError);

      const limit = view === "orders" ? validLimit(input.get("limit")) : null;
      if (view === "orders" && limit === null) return failure(400, "invalid_request", "Limit order harus antara 1 dan 200.");
      const outletId = input.get("outletId")?.trim() || "";
      const cursor = view === "orders" ? input.get("cursor")?.trim() || "" : "";
      const cacheKey = `${environment}:${start}:${end}:${outletId}`;
      const now = Date.now();
      clearExpiredCache(now);
      const bypassCache = input.get("refresh") === "1";
      if (view === "summary" && !bypassCache) {
        const cached = summaryCache.get(cacheKey);
        if (cached && cached.expiresAt > now) return Response.json(cached.body, { headers: responseHeaders });
      }

      const upstreamUrl = new URL(`/api/integrations/v1/sales/${view}`, baseUrl);
      upstreamUrl.searchParams.set("start", start!);
      upstreamUrl.searchParams.set("end", end!);
      if (outletId) upstreamUrl.searchParams.set("outletId", outletId);
      if (view === "orders") {
        upstreamUrl.searchParams.set("limit", String(limit));
        if (cursor) upstreamUrl.searchParams.set("cursor", cursor);
      }
      const upstream = await fetchRuma(upstreamUrl, {
        headers: { authorization: `Bearer ${token}` },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(25_000),
      });
      if (upstream.status === 429) {
        const retryAfter = upstream.headers.get("retry-after");
        return failure(429, "rate_limited", "Batas permintaan tercapai. Coba lagi setelah jeda.", {
          "Retry-After": retryAfter && /^\d+$/.test(retryAfter) ? retryAfter : "60",
        });
      }
      if (upstream.status === 400) return failure(400, "invalid_request", "Periksa tanggal, outlet, atau halaman laporan.");
      if (upstream.status === 422) return failure(422, "range_too_large", "Pilih rentang yang lebih pendek atau satu outlet.");
      if (!upstream.ok || !upstream.headers.get("content-type")?.startsWith("application/json")) {
        return failure(503, "source_unavailable", "Laporan RUMA sementara tidak tersedia.");
      }
      const body = await upstream.json() as { environment?: string };
      if (body.environment !== environment) return failure(503, "source_unavailable", "Lingkungan sumber RUMA tidak sesuai konfigurasi.");
      if (view === "summary") summaryCache.set(cacheKey, { expiresAt: now + summaryCacheTtl, body });
      return Response.json(body, { headers: responseHeaders });
    } catch {
      return failure(503, "source_unavailable", "Laporan RUMA sementara tidak tersedia.");
    }
  };
}

export { responseHeaders as rumaSalesResponseHeaders };

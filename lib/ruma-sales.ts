export type RumaSalesView = "summary" | "orders";

export type RumaSalesFilters = {
  start: string;
  end: string;
  outletId?: string;
  cursor?: string;
  limit?: number;
};

export type RumaSalesRange = {
  start: string;
  end: string;
  outletId?: string | null;
};

export type RumaSalesTotals = {
  orders?: number;
  completedPaidOrders?: number;
  revenue?: number;
  unitsSold?: number;
  subtotal?: number;
  discount?: number;
  shippingDiscount?: number;
  deliveryFee?: number;
  averageOrderValue?: number;
  cancelledOrders?: number;
  refundedOrders?: number;
  refundPendingOrders?: number;
  giftOrders?: number;
  completedGiftOrders?: number;
  giftUnits?: number;
};

export type RumaSalesMetricRow = RumaSalesTotals & { date?: string };

export type RumaSalesOutlet = {
  outletId: string;
  outletName: string;
  archived?: boolean;
} & RumaSalesTotals;

export type RumaSalesProduct = {
  productId: string;
  itemType?: string | null;
  name: string;
  category?: string | null;
  unitsSold?: number;
  itemSubtotal?: number;
};

export type RumaSalesCategory = {
  category: string;
  unitsSold?: number;
  itemSubtotal?: number;
};

export type RumaSalesBreakdown = RumaSalesTotals & { value: string };

export type RumaSalesSummary = {
  environment: "production" | "preview" | string;
  timezone: string;
  currency: string;
  generatedAt: string;
  range: RumaSalesRange;
  totals: RumaSalesTotals;
  daily: RumaSalesMetricRow[];
  hourly: Array<RumaSalesMetricRow & { dayOfWeek?: number; hour?: number }>;
  products: RumaSalesProduct[];
  categories: RumaSalesCategory[];
  outlets: RumaSalesOutlet[];
  breakdowns: {
    fulfillmentType?: RumaSalesBreakdown[];
    orderType?: RumaSalesBreakdown[];
    paymentMethod?: RumaSalesBreakdown[];
    paymentStatus?: RumaSalesBreakdown[];
    orderStatus?: RumaSalesBreakdown[];
  };
};

export type RumaSalesItem = {
  productId?: string | null;
  itemType?: string | null;
  name: string;
  category?: string | null;
  variantId?: string | null;
  variantName?: string | null;
  unitPrice?: number | null;
  quantity?: number | null;
  subtotal?: number | null;
};

export type RumaSalesOrder = {
  id: string;
  displayOrderId?: string | null;
  outletId?: string | null;
  outletName?: string | null;
  createdAt?: string | null;
  paidAt?: string | null;
  completedAt?: string | null;
  cancelledAt?: string | null;
  refundedAt?: string | null;
  orderType?: string | null;
  fulfillmentType?: string | null;
  orderStatus?: string | null;
  paymentMethod?: string | null;
  paymentStatus?: string | null;
  paymentEnvironment?: string | null;
  refundStatus?: string | null;
  subtotal?: number | null;
  discount?: number | null;
  shippingDiscount?: number | null;
  deliveryFee?: number | null;
  grandTotal?: number | null;
  itemCount?: number | null;
  countsAsSale?: boolean;
  items?: RumaSalesItem[];
};

export type RumaSalesOrderPage = {
  environment: "production" | "preview" | string;
  timezone: string;
  currency: string;
  generatedAt: string;
  range: RumaSalesRange;
  orders: RumaSalesOrder[];
  nextCursor: string | null;
};

export type RumaSalesApiError = Error & {
  status?: number;
  retryAfter?: number;
  code?: string;
};

const dateKeyPattern = /^\d{4}-\d{2}-\d{2}$/;

function dateKeyToUtc(value: string) {
  if (!dateKeyPattern.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}

function shiftDateKey(value: string, days: number) {
  const date = dateKeyToUtc(value) || new Date(Date.UTC(2000, 0, 1));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function validateRumaSalesDateRange(start: string, end: string) {
  const startDate = dateKeyToUtc(start);
  const endDate = dateKeyToUtc(end);
  if (!startDate || !endDate) return "Tanggal harus berformat YYYY-MM-DD.";
  if (startDate > endDate) return "Tanggal mulai tidak boleh melewati tanggal selesai.";
  const days = Math.round((endDate.getTime() - startDate.getTime()) / 86_400_000) + 1;
  if (days > 31) return "Periode maksimal 31 hari.";
  return null;
}

export function previousCompleteJakartaWeek(today: string) {
  const current = dateKeyToUtc(today) || new Date();
  const day = current.getUTCDay();
  const daysSinceMonday = (day + 6) % 7;
  const end = shiftDateKey(current.toISOString().slice(0, 10), -daysSinceMonday - 1);
  return { start: shiftDateKey(end, -6), end };
}

export async function fetchRumaSales<T extends RumaSalesView>(
  view: T,
  filters: RumaSalesFilters,
  signal?: AbortSignal,
  options: { refresh?: boolean } = {},
): Promise<T extends "summary" ? RumaSalesSummary : RumaSalesOrderPage> {
  const params = new URLSearchParams({ view, start: filters.start, end: filters.end });
  if (filters.outletId) params.set("outletId", filters.outletId);
  if (view === "orders") {
    if (filters.cursor) params.set("cursor", filters.cursor);
    if (filters.limit) params.set("limit", String(filters.limit));
  }
  if (options.refresh) params.set("refresh", "1");
  const response = await fetch(`/api/reports/ruma-sales?${params.toString()}`, { cache: "no-store", signal });
  let data: unknown;
  try { data = await response.json(); } catch { data = null; }
  if (!response.ok) {
    const payload = data as { error?: { code?: string; message?: string } } | null;
    const error = new Error(payload?.error?.message || "Gagal memuat laporan penjualan.") as RumaSalesApiError;
    error.status = response.status;
    error.code = payload?.error?.code;
    error.retryAfter = Number(response.headers.get("retry-after") || 0) || 0;
    throw error;
  }
  return data as T extends "summary" ? RumaSalesSummary : RumaSalesOrderPage;
}

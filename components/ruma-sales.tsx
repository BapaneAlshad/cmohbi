"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { jakartaDateKey } from "@/lib/campaign-timeline";
import { formatDisplayDate, formatDisplayDateTime } from "@/lib/date-format";
import { fetchRumaSales, previousCompleteJakartaWeek, validateRumaSalesDateRange, type RumaSalesApiError, type RumaSalesFilters, type RumaSalesOrder, type RumaSalesSummary } from "@/lib/ruma-sales";
import { compact, Icon, PageHeading, rupiah, StatusPill } from "./ui";

type RumaSalesViewProps = { liveMode?: boolean };
type OrderStatusFilter = "all" | "sale" | "completed" | "unpaid" | "cancelled";

function errorMessage(error: unknown, fallback = "Laporan penjualan gagal dimuat.") {
  const apiError = error as RumaSalesApiError | undefined;
  if (apiError?.status === 401) return "Sesi login sudah berakhir. Muat ulang halaman untuk masuk kembali.";
  if (apiError?.status === 403) return "Akun Anda tidak memiliki akses ke laporan penjualan.";
  if (apiError?.status === 422) return "Periode terlalu panjang. Pilih rentang maksimal 31 hari atau satu outlet.";
  if (apiError?.status === 429) return `Batas permintaan tercapai${apiError.retryAfter ? `; coba lagi dalam ${apiError.retryAfter} detik` : ""}.`;
  if (apiError?.status === 503) return "Sumber laporan RUMA sementara tidak tersedia. Periksa konfigurasi server atau coba lagi.";
  return error instanceof Error ? error.message : fallback;
}

function displayStatus(value?: string | null) {
  if (!value) return "Tidak diketahui";
  const normalized = value.toLowerCase().replace(/[_-]+/g, " ");
  if (normalized.includes("cancel")) return "Dibatalkan";
  if (normalized.includes("refund")) return "Refund";
  if (normalized.includes("complete") || normalized === "done") return "Selesai";
  if (normalized.includes("paid") || normalized === "lunas") return "Lunas";
  if (normalized.includes("unpaid") || normalized.includes("pending payment")) return "Belum Dibayar";
  if (normalized.includes("process") || normalized.includes("preparing")) return "Diproses";
  return value;
}

function statusMatches(order: RumaSalesOrder, filter: OrderStatusFilter) {
  if (filter === "all") return true;
  if (filter === "sale") return order.countsAsSale === true;
  if (filter === "completed") return displayStatus(order.orderStatus) === "Selesai";
  if (filter === "unpaid") return displayStatus(order.paymentStatus) === "Belum Dibayar";
  return displayStatus(order.orderStatus) === "Dibatalkan";
}

function currency(value: number | null | undefined, code = "IDR") {
  if (code === "IDR") return rupiah(value || 0);
  try { return new Intl.NumberFormat("id-ID", { style: "currency", currency: code, maximumFractionDigits: 0 }).format(value || 0); }
  catch { return `${code} ${compact(value || 0)}`; }
}

function itemSummary(order: RumaSalesOrder) {
  const items = order.items?.slice(0, 2).map((item) => `${item.name}${item.quantity ? ` ×${item.quantity}` : ""}`) || [];
  if (items.length) return `${items.join(", ")}${(order.items?.length || 0) > 2 ? " …" : ""}`;
  return `${order.itemCount ?? 0} item`;
}

function RumaMetric({ label, value, note, icon }: { label: string; value: string; note: string; icon: string }) {
  return <article className="card ruma-sales-metric"><div className="ruma-sales-metric-top"><span>{label}</span><Icon name={icon} size={16} /></div><strong>{value}</strong><small>{note}</small></article>;
}

export function RumaSalesView({ liveMode = false }: RumaSalesViewProps) {
  const defaultPeriod = useMemo(() => previousCompleteJakartaWeek(jakartaDateKey()), []);
  const [draft, setDraft] = useState<RumaSalesFilters>({ ...defaultPeriod, outletId: "" });
  const [filters, setFilters] = useState<RumaSalesFilters>({ ...defaultPeriod });
  const [summary, setSummary] = useState<RumaSalesSummary | null>(null);
  const [orders, setOrders] = useState<RumaSalesOrder[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [refreshError, setRefreshError] = useState("");
  const [formError, setFormError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>("all");
  const initialAbort = useRef<AbortController | null>(null);
  const summaryAbort = useRef<AbortController | null>(null);
  const requestVersion = useRef(0);
  const orderVersion = useRef(0);

  const loadInitial = useCallback(async (nextFilters: RumaSalesFilters, refresh = false) => {
    initialAbort.current?.abort();
    const controller = new AbortController();
    initialAbort.current = controller;
    const version = ++requestVersion.current;
    orderVersion.current = version;
    setLoading(true);
    setError("");
    try {
      const [nextSummary, nextOrders] = await Promise.all([
        fetchRumaSales("summary", nextFilters, controller.signal, { refresh }),
        fetchRumaSales("orders", { ...nextFilters, limit: 100 }, controller.signal),
      ]);
      if (version !== requestVersion.current) return;
      setSummary(nextSummary);
      setOrders(nextOrders.orders || []);
      setNextCursor(nextOrders.nextCursor || null);
      setLastUpdated(new Date());
      setRefreshError("");
    } catch (failure) {
      if ((failure as { name?: string }).name === "AbortError" || version !== requestVersion.current) return;
      setError(errorMessage(failure));
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, []);

  const refreshSummary = useCallback(async (manual = false) => {
    if (!liveMode) return;
    summaryAbort.current?.abort();
    const controller = new AbortController();
    summaryAbort.current = controller;
    setRefreshing(true);
    try {
      const nextSummary = await fetchRumaSales("summary", filters, controller.signal, { refresh: manual });
      setSummary(nextSummary);
      setLastUpdated(new Date());
      setRefreshError("");
    } catch (failure) {
      if ((failure as { name?: string }).name === "AbortError") return;
      const status = (failure as RumaSalesApiError).status;
      if (status === 401 || status === 403) { setSummary(null); setOrders([]); setNextCursor(null); }
      setRefreshError(errorMessage(failure, "Pembaruan laporan gagal; data terakhir tetap ditampilkan."));
    } finally {
      if (!controller.signal.aborted) setRefreshing(false);
    }
  }, [filters, liveMode]);

  useEffect(() => {
    if (!liveMode) return;
    setSummary(null);
    setOrders([]);
    setNextCursor(null);
    setError("");
    void loadInitial(filters);
    return () => initialAbort.current?.abort();
  }, [filters, liveMode, loadInitial]);

  useEffect(() => {
    if (!liveMode) return;
    const refresh = () => { if (document.visibilityState === "visible") void refreshSummary(false); };
    const timer = window.setInterval(refresh, 300_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); summaryAbort.current?.abort(); };
  }, [liveMode, refreshSummary]);

  const submitFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validateRumaSalesDateRange(draft.start, draft.end);
    if (validation) { setFormError(validation); return; }
    setFormError("");
    setSearch("");
    setStatusFilter("all");
    setFilters({ start: draft.start, end: draft.end, ...(draft.outletId ? { outletId: draft.outletId } : {}) });
  };

  const loadMore = async () => {
    if (!nextCursor || ordersLoading) return;
    const version = orderVersion.current;
    setOrdersLoading(true);
    try {
      const page = await fetchRumaSales("orders", { ...filters, cursor: nextCursor, limit: 100 });
      if (version !== orderVersion.current) return;
      setOrders((current) => [...current, ...(page.orders || [])]);
      setNextCursor(page.nextCursor || null);
    } catch (failure) {
      setRefreshError(errorMessage(failure, "Order berikutnya gagal dimuat."));
    } finally { setOrdersLoading(false); }
  };

  const visibleOrders = useMemo(() => {
    const query = search.trim().toLowerCase();
    return orders.filter((order) => {
      if (!statusMatches(order, statusFilter)) return false;
      if (!query) return true;
      const haystack = [order.displayOrderId, order.id, order.outletName, order.orderType, order.fulfillmentType, ...(order.items || []).map((item) => item.name)].filter(Boolean).join(" ").toLowerCase();
      return haystack.includes(query);
    });
  }, [orders, search, statusFilter]);

  if (!liveMode) {
    return <><PageHeading kicker="Operasional / Penjualan RUMA" title="Penjualan RUMA" description="Lihat rekap dan order RUMA Web dari sumber transaksi resmi." /><div className="card ruma-sales-empty"><span><Icon name="chart" size={20} /></span><strong>Laporan RUMA tersedia di workspace live</strong><p>Masuk melalui koneksi Supabase production untuk mengambil data penjualan asli.</p></div></>;
  }

  const total = summary?.totals || {};
  const outlets = summary?.outlets || [];
  const range = summary?.range || filters;
  const environmentLabel = summary?.environment === "preview" ? "Preview" : "Production";

  return <>
    <PageHeading kicker="Operasional / Penjualan RUMA" title="Penjualan RUMA" description="Rekap dan detail order RUMA Web berdasarkan tanggal dibuat dalam WIB." action={<button className="button button-primary" onClick={() => void loadInitial(filters, true)} disabled={loading || refreshing}><Icon name="repeat" size={14} />{loading || refreshing ? "Memuat…" : "Refresh"}</button>} />
    <section className="card ruma-sales-filter-card"><form className="ruma-sales-filters" onSubmit={submitFilters}><label><span>Mulai</span><input type="date" value={draft.start} onChange={(event) => setDraft((current) => ({ ...current, start: event.target.value }))} /></label><label><span>Selesai</span><input type="date" value={draft.end} onChange={(event) => setDraft((current) => ({ ...current, end: event.target.value }))} /></label><label className="ruma-sales-outlet-field"><span>Outlet</span><select value={draft.outletId || ""} onChange={(event) => setDraft((current) => ({ ...current, outletId: event.target.value }))}><option value="">Semua outlet</option>{outlets.map((outlet) => <option key={outlet.outletId} value={outlet.outletId}>{outlet.outletName}{outlet.archived ? " · Arsip" : ""}</option>)}</select></label><button type="submit" className="button button-soft" disabled={loading}><Icon name="filter" size={14} />Terapkan filter</button></form>{formError && <p className="ruma-sales-inline-error" role="alert">{formError}</p>}<div className="ruma-sales-source"><span>Periode: {formatDisplayDate(range.start)} — {formatDisplayDate(range.end)}{range.outletId ? ` · ${outlets.find((outlet) => outlet.outletId === range.outletId)?.outletName || range.outletId}` : " · Semua outlet"}</span>{summary && <span className="ruma-sales-environment">{environmentLabel} · {summary.timezone || "Asia/Jakarta"} · Diperbarui {formatDisplayDateTime(summary.generatedAt)}</span>}</div></section>
    {error && <div className="task-board-error ruma-sales-error" role="alert"><span>{error}</span><button type="button" className="button button-soft button-sm" onClick={() => void loadInitial(filters, true)}>Coba lagi</button></div>}
    {refreshError && <div className="ruma-sales-stale" role="status"><Icon name="info" size={14} /><span>{refreshError}</span><button type="button" className="button button-ghost button-sm" onClick={() => void refreshSummary(true)}>Refresh sekarang</button></div>}
    {loading && !summary ? <div className="card ruma-sales-loading"><Icon name="repeat" size={18} /><span>Memuat rekap dan order RUMA…</span></div> : summary ? <>
      <div className="ruma-sales-metrics"><RumaMetric label="Omzet" value={currency(total.revenue, summary.currency)} note="Pesanan lunas & selesai" icon="wallet" /><RumaMetric label="Order penjualan" value={compact(total.completedPaidOrders || 0)} note={`${compact(total.orders || 0)} traffic order`} icon="check-square" /><RumaMetric label="Unit terjual" value={compact(total.unitsSold || 0)} note="Semua produk tercatat" icon="chart" /><RumaMetric label="Rata-rata order" value={currency(total.averageOrderValue, summary.currency)} note="Average order value" icon="target" /></div>
      <section className="card table-card ruma-sales-orders-card"><div className="card-header ruma-sales-orders-header"><div><h2 className="card-title">Daftar order</h2><p className="card-subtitle">{visibleOrders.length} dari {orders.length} order yang sudah dimuat{lastUpdated ? ` · terakhir ${formatDisplayDateTime(lastUpdated)}` : ""}</p></div><div className="ruma-sales-order-filters"><label className="ruma-sales-search"><Icon name="search" size={13} /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari order atau item" aria-label="Cari order atau item" /></label><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as OrderStatusFilter)} aria-label="Filter status order"><option value="all">Semua status</option><option value="sale">Dihitung sebagai penjualan</option><option value="completed">Selesai</option><option value="unpaid">Belum dibayar</option><option value="cancelled">Dibatalkan</option></select></div></div><div className="table-wrap"><table className="data-table ruma-sales-table"><thead><tr><th>Order</th><th>Dibuat</th><th>Item</th><th>Status</th><th>Penjualan</th><th>Total</th></tr></thead><tbody>{visibleOrders.length ? visibleOrders.map((order) => <tr key={order.id}><td><strong>{order.displayOrderId || order.id}</strong><small>{order.orderType || "Order web"} · {order.fulfillmentType || "—"}</small></td><td>{formatDisplayDateTime(order.createdAt)}<small>{order.outletName || order.outletId || "Outlet tidak diketahui"}</small></td><td><strong>{itemSummary(order)}</strong><small>{order.itemCount ?? 0} item</small></td><td><StatusPill status={displayStatus(order.orderStatus)} /><small>{displayStatus(order.paymentStatus)}</small></td><td>{order.countsAsSale ? <StatusPill status="Lunas" /> : <span className="muted-cell">Tidak dihitung</span>}</td><td><strong>{currency(order.grandTotal, summary.currency)}</strong></td></tr>) : <tr><td colSpan={6}><div className="ruma-sales-table-empty">Tidak ada order yang cocok dengan filter.</div></td></tr>}</tbody></table></div>{nextCursor && <div className="ruma-sales-load-more"><button className="button button-soft" onClick={() => void loadMore()} disabled={ordersLoading}>{ordersLoading ? "Memuat order…" : "Muat lebih banyak"}</button></div>}</section>
    </> : <div className="card ruma-sales-empty"><span><Icon name="chart" size={20} /></span><strong>Belum ada data penjualan</strong><p>Atur periode dan outlet lalu coba lagi.</p></div>}
  </>;
}

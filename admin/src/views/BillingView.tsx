import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Copy, Download, RefreshCw } from "lucide-react";
import { apiAdmin, downloadCsv } from "../api/client";
import type { BillingTransactionItem } from "../types";

export function BillingView({ onNotify }: { onNotify: (msg: string) => void }) {
  const [status, setStatus] = useState("all");
  const [productType, setProductType] = useState("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<BillingTransactionItem[]>([]);
  const [byProduct, setByProduct] = useState<
    { _id: { productId: string; status: string }; count: number; creditsGranted: number }[]
  >([]);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [reverifyingId, setReverifyingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        status,
        productType,
        page: String(page),
        limit: "30",
      });
      if (q.trim()) params.set("q", q.trim());

      const res = await apiAdmin<{
        items: BillingTransactionItem[];
        byProduct: typeof byProduct;
        pagination: { total: number; totalPages: number };
      }>(`/billing/transactions?${params.toString()}`);

      setItems(res.items);
      setByProduct(res.byProduct);
      setTotal(res.pagination.total);
      setTotalPages(res.pagination.totalPages);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not load transactions");
    } finally {
      setLoading(false);
    }
  }, [status, productType, q, page, onNotify]);

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 200);
    return () => clearTimeout(t);
  }, [load]);

  const handleReverify = async (txId: string) => {
    setReverifyingId(txId);
    try {
      const res = await apiAdmin<{
        transaction: BillingTransactionItem;
      }>(`/billing/transactions/${txId}/reverify`, { method: "POST" });
      onNotify(`Play re-check finished: ${res.transaction.productId} -> ${res.transaction.status}`);
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Play verification check failed");
    } finally {
      setReverifyingId(null);
    }
  };

  const skuSummary = new Map<string, { verified: number; pending: number; failed: number }>();
  for (const row of byProduct) {
    const key = row._id.productId;
    const prev = skuSummary.get(key) ?? { verified: 0, pending: 0, failed: 0 };
    if (row._id.status === "verified") prev.verified += row.count;
    else if (row._id.status === "pending") prev.pending += row.count;
    else prev.failed += row.count;
    skuSummary.set(key, prev);
  }

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Google Play Billing & Subscriptions Ledger</h2>
          <p className="muted" style={{ margin: "2px 0 0" }}>
            {total} ledger record(s). Re-verify stuck UPI/pending tokens against Play Developer API or export CSV.
          </p>
        </div>

        <button
          type="button"
          className="btn"
          disabled={items.length === 0}
          onClick={() =>
            downloadCsv(
              `astro-galaxa-billing-page-${page}.csv`,
              ["Created", "Email", "Product", "Type", "Base Plan", "Status", "Credits Granted", "Order ID"],
              items.map((tx) => [
                tx.createdAt,
                tx.user?.email || tx.userId,
                tx.productId,
                tx.productType,
                tx.basePlanId || "",
                tx.status,
                tx.creditsGranted,
                tx.orderId || "",
              ]),
            )
          }
        >
          <Download size={14} /> Export CSV
        </button>
      </div>

      {/* SKU Totals Cards */}
      <div className="kpi-grid">
        {Array.from(skuSummary.entries()).map(([sku, stat]) => (
          <div key={sku} className="kpi-card">
            <div className="kpi-label">
              <span className="mono">{sku}</span>
              <CheckCircle2 size={14} color="var(--gold)" />
            </div>
            <div className="kpi-value" style={{ fontSize: 22 }}>{stat.verified} verified</div>
            <div className="kpi-sub">
              {stat.pending} pending · {stat.failed} revoked/canceled
            </div>
          </div>
        ))}
      </div>

      <div className="card">
        <div className="toolbar">
          <input
            className="input"
            style={{ flex: "1 1 240px" }}
            placeholder="Search user email, GPA orderId, SKU, or purchaseToken…"
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
          />
          <select
            className="select"
            style={{ width: 150 }}
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
          >
            <option value="all">All Statuses</option>
            <option value="verified">Verified</option>
            <option value="pending">Pending</option>
            <option value="canceled">Canceled</option>
            <option value="revoked">Revoked</option>
            <option value="refunded">Refunded</option>
          </select>
          <select
            className="select"
            style={{ width: 150 }}
            value={productType}
            onChange={(e) => {
              setPage(1);
              setProductType(e.target.value);
            }}
          >
            <option value="all">All Types</option>
            <option value="inapp">One-Time / Credits</option>
            <option value="subs">Subscriptions</option>
          </select>
        </div>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Product SKU</th>
                <th>Status & Play State</th>
                <th>Order / Purchase Token</th>
                <th>Created</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted">
                    Loading Play transactions…
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted">
                    No billing transactions match filters.
                  </td>
                </tr>
              ) : (
                items.map((tx) => (
                  <tr key={tx._id}>
                    <td>
                      <div>{tx.user?.email || tx.userId}</div>
                      {tx.user && (
                        <div className="muted" style={{ fontSize: 11.5 }}>
                          Wallet: {tx.user.creditsBalance} cr · {tx.user.isPremium ? "VIP" : "Free"}
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="mono">{tx.productId}</div>
                      <div className="muted" style={{ fontSize: 11.5 }}>
                        {tx.productType === "subs"
                          ? `Plan: ${tx.basePlanId || "default"}`
                          : tx.creditsGranted > 0
                            ? `+${tx.creditsGranted} credits`
                            : tx.reportId || "One-time"}
                        {typeof tx.netUsd === "number" && (
                          <span style={{ color: "var(--green)", marginLeft: 6 }}>
                            · {tx.currency ? `${tx.currency} ${tx.grossAmount ?? ""} ` : ""}(${tx.netUsd.toFixed(2)} net)
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          tx.status === "verified"
                            ? "badge-green"
                            : tx.status === "pending"
                              ? "badge-amber"
                              : "badge-red"
                        }`}
                      >
                        {tx.status}
                      </span>
                      <div className="mono muted" style={{ fontSize: 11, marginTop: 3 }}>
                        {tx.rawState || "—"}
                      </div>
                    </td>
                    <td>
                      <div className="mono">{tx.orderId || "No Order ID"}</div>
                      <div className="row-gap" style={{ gap: 6 }}>
                        <span className="mono muted" style={{ fontSize: 11 }}>
                          {tx.purchaseToken.slice(0, 12)}…{tx.purchaseToken.slice(-6)}
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ padding: "2px 6px" }}
                          onClick={() => {
                            void navigator.clipboard?.writeText(tx.purchaseToken);
                            onNotify("Copied purchase token to clipboard.");
                          }}
                        >
                          <Copy size={11} />
                        </button>
                      </div>
                    </td>
                    <td className="mono muted">{new Date(tx.createdAt).toLocaleString()}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={reverifyingId === tx._id}
                        onClick={() => void handleReverify(tx._id)}
                      >
                        <RefreshCw size={12} />
                        {reverifyingId === tx._id ? "Checking…" : "Re-Verify"}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="row-between" style={{ marginTop: 14 }}>
          <span className="muted" style={{ fontSize: 12.5 }}>
            Page {page} of {totalPages}
          </span>
          <div className="row-gap">
            <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

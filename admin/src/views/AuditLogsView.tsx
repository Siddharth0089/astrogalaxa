import React, { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw, Shield } from "lucide-react";
import { apiAdmin, downloadCsv } from "../api/client";
import type { AuditLogItem } from "../types";

export function AuditLogsView({ onNotify }: { onNotify: (msg: string) => void }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "30" });
      if (q.trim()) params.set("q", q.trim());
      const res = await apiAdmin<{
        items: AuditLogItem[];
        pagination: { total: number; totalPages: number };
      }>(`/audit-logs?${params.toString()}`);
      setItems(res.items);
      setTotal(res.pagination.total);
      setTotalPages(res.pagination.totalPages);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not load audit logs");
    } finally {
      setLoading(false);
    }
  }, [page, q, onNotify]);

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 200);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Security & Admin Audit Trail</h2>
          <p className="muted" style={{ margin: "2px 0 0" }}>
            {total} recorded administrative mutation(s) with IP, request ID, and state snapshots.
          </p>
        </div>

        <div className="row-gap">
          <button
            type="button"
            className="btn"
            disabled={items.length === 0}
            onClick={() =>
              downloadCsv(
                `astro-galaxa-audit-page-${page}.csv`,
                ["Timestamp", "Admin", "Action", "Target", "Summary", "IP"],
                items.map((l) => [
                  l.createdAt,
                  l.adminEmail,
                  l.action,
                  `${l.targetType}:${l.targetId || ""}`,
                  l.summary,
                  l.ip || "",
                ]),
              )
            }
          >
            <Download size={14} /> Export CSV
          </button>
          <button type="button" className="btn" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      <div className="card">
        <input
          className="input"
          placeholder="Filter by admin email, summary, target type, or target ID…"
          value={q}
          onChange={(e) => {
            setPage(1);
            setQ(e.target.value);
          }}
        />
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Administrator</th>
                <th>Action</th>
                <th>Summary</th>
                <th>IP</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted">Loading audit records…</td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted">No audit events recorded yet.</td>
                </tr>
              ) : (
                items.map((log) => (
                  <React.Fragment key={log._id}>
                    <tr>
                      <td className="mono muted">{new Date(log.createdAt).toLocaleString()}</td>
                      <td>{log.adminEmail}</td>
                      <td>
                        <span className="badge badge-gold">{log.action}</span>
                      </td>
                      <td>{log.summary}</td>
                      <td className="mono muted">{log.ip || "—"}</td>
                      <td>
                        {Boolean(log.before || log.after) && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => setExpandedId(expandedId === log._id ? null : log._id)}
                          >
                            {expandedId === log._id ? "Hide Diff" : "Diff"}
                          </button>
                        )}
                      </td>
                    </tr>
                    {expandedId === log._id && (
                      <tr>
                        <td colSpan={6} style={{ background: "var(--surface-elevated)" }}>
                          <div className="grid-2">
                            <div>
                              <div className="card-eyebrow" style={{ marginBottom: 4 }}>BEFORE</div>
                              <pre className="mono" style={{ margin: 0, overflowX: "auto" }}>
                                {JSON.stringify(log.before ?? null, null, 2)}
                              </pre>
                            </div>
                            <div>
                              <div className="card-eyebrow" style={{ marginBottom: 4 }}>AFTER</div>
                              <pre className="mono" style={{ margin: 0, overflowX: "auto" }}>
                                {JSON.stringify(log.after ?? null, null, 2)}
                              </pre>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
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

      <div className="card card-gold stack">
        <div className="row-gap">
          <Shield size={16} color="var(--gold)" />
          <h3 className="card-title">Production Ops & Access Control Reference</h3>
        </div>
        <div className="grid-2">
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Grant Admin via CLI</div>
            <code className="mono">npm run make:admin -w server -- founder@yourdomain.com</code>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Critical Server Endpoints</div>
            <div className="mono" style={{ fontSize: 12 }}>
              POST /api/v1/cron/daily-push · POST /api/billing/rtdn-webhook · GET /docs
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Bell,
  CreditCard,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { apiAdmin } from "../api/client";
import { HorizontalBars, TrendChart } from "../components/Charts";
import type { AdminLiveEvent, AdminTab, OverviewResponse } from "../types";

export function OverviewView({
  liveEvents,
  onNavigate,
}: {
  liveEvents: AdminLiveEvent[];
  onNavigate: (tab: AdminTab) => void;
}) {
  const [days, setDays] = useState(14);
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await apiAdmin<OverviewResponse>(`/overview?days=${days}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load overview.");
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void load();
  }, [load]);

  const mergedEvents =
    liveEvents.length > 0 ? liveEvents : data?.telemetry.recentEvents ?? [];

  if (loading && !data) {
    return <div className="card">Loading executive overview…</div>;
  }

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Executive Overview</h2>
          <p className="muted" style={{ margin: "2px 0 0" }}>
            Real-time snapshot of Astro Galaxa users, Play billing, consultations, and API load.
          </p>
        </div>

        <div className="toolbar">
          <div className="tabs">
            {[7, 14, 30].map((d) => (
              <button
                key={d}
                type="button"
                className={`tab-btn ${days === d ? "active" : ""}`}
                onClick={() => setDays(d)}
              >
                {d}D
              </button>
            ))}
          </div>
          <button type="button" className="btn" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="card" style={{ borderColor: "var(--red)" }}>
          <span style={{ color: "var(--red)" }}>{error}</span>
        </div>
      )}

      {data && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">
                <span>Total Users</span>
                <Users size={15} color="var(--blue)" />
              </div>
              <div className="kpi-value">{data.kpis.totalUsers}</div>
              <div className="kpi-sub">
                {data.kpis.onboardedUsers} onboarded · {data.kpis.suspendedUsers} suspended
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <span>Active Reach (DAU / WAU)</span>
                <Activity size={15} color="var(--green)" />
              </div>
              <div className="kpi-value">
                {data.kpis.dau} / {data.kpis.wau}
              </div>
              <div className="kpi-sub">
                {data.kpis.activeSessions} active sessions · {data.telemetry.sockets.connectedClients} live sockets
              </div>
            </div>

            <div className="kpi-card" style={{ borderColor: "var(--border-gold)" }}>
              <div className="kpi-label">
                <span>Cosmic Pass & Credits</span>
                <CreditCard size={15} color="var(--gold)" />
              </div>
              <div className="kpi-value">{data.kpis.premiumUsers} VIP</div>
              <div className="kpi-sub">
                {data.kpis.creditsInCirculation} credits held · {data.kpis.billing.verified} verified txns
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <span>Readings & AI Volume</span>
                <Sparkles size={15} color="var(--gold)" />
              </div>
              <div className="kpi-value">{data.kpis.totalReadings}</div>
              <div className="kpi-sub">
                {data.kpis.totalAiMessages} messages across {data.kpis.totalThreads} threads
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <span>Live Consultations</span>
                <MessageSquare size={15} color="var(--green)" />
              </div>
              <div className="kpi-value">{data.kpis.activeLiveThreads}</div>
              <div className="kpi-sub">
                {data.kpis.onlineAstrologers} / {data.kpis.totalAstrologers} astrologers online
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <span>Push Devices & API</span>
                <Bell size={15} color="var(--amber)" />
              </div>
              <div className="kpi-value">{data.kpis.deviceTokenCount}</div>
              <div className="kpi-sub">
                {data.telemetry.requestsPerMinute} RPM · P95 {data.telemetry.latencyMs.p95}ms
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">{days}-Day Platform Growth & Activity</h3>
                <span className="muted" style={{ fontSize: 12 }}>
                  Toggle series above to inspect signups, tarot spreads, chat messages, and Play Store purchases.
                </span>
              </div>
              <div className="row-gap">
                <button type="button" className="btn btn-sm btn-gold" onClick={() => onNavigate("revenue")}>
                  Hybrid Revenue & Controls
                </button>
                <button type="button" className="btn btn-sm" onClick={() => onNavigate("billing")}>
                  Open Billing Ledger
                </button>
              </div>
            </div>
            <TrendChart data={data.timeline} />
          </div>

          <div className="grid-3">
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Sun Sign Breakdown</h3>
                <span className="badge badge-gold">{data.signDistribution.length} signs</span>
              </div>
              <HorizontalBars
                items={data.signDistribution.slice(0, 8).map((s) => ({
                  label: s.sign,
                  value: s.count,
                }))}
              />
            </div>

            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Push Platforms & Billing Health</h3>
                <ShieldCheck size={16} color="var(--green)" />
              </div>
              <div className="stack" style={{ gap: 14 }}>
                <HorizontalBars
                  items={data.platformBreakdown.map((p) => ({
                    label: p.platform,
                    value: p.count,
                  }))}
                  color="var(--blue)"
                />
                <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }} className="stack">
                  <div className="row-between">
                    <span className="subtle">Pending Play Payments</span>
                    <span className={`badge ${data.kpis.billing.pending > 0 ? "badge-amber" : "badge-muted"}`}>
                      {data.kpis.billing.pending} pending
                    </span>
                  </div>
                  <div className="row-between">
                    <span className="subtle">Revoked / Canceled Subs</span>
                    <span className="badge badge-muted">{data.kpis.billing.revokedOrRefunded}</span>
                  </div>
                  <div className="row-between">
                    <span className="subtle">HTTP 5xx Errors (Since Boot)</span>
                    <span className={`badge ${data.telemetry.statusCounts.serverError > 0 ? "badge-red" : "badge-green"}`}>
                      {data.telemetry.statusCounts.serverError}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Live Admin Telemetry Feed</h3>
                <button type="button" className="btn btn-sm" onClick={() => onNavigate("audit")}>
                  Audit Trail
                </button>
              </div>
              <div className="stack" style={{ maxHeight: 280, overflowY: "auto", gap: 8 }}>
                {mergedEvents.length === 0 ? (
                  <p className="muted">Waiting for live platform events…</p>
                ) : (
                  mergedEvents.slice(0, 12).map((ev) => (
                    <div
                      key={ev.id}
                      style={{
                        padding: "8px 10px",
                        borderRadius: 10,
                        background: "var(--surface-elevated)",
                        border: "1px solid var(--border)",
                      }}
                    >
                      <div className="row-between">
                        <span
                          className={`badge ${
                            ev.type === "http_error"
                              ? "badge-red"
                              : ev.type === "billing_update"
                                ? "badge-gold"
                                : "badge-blue"
                          }`}
                        >
                          {ev.type.replace("_", " ")}
                        </span>
                        <span className="mono muted" style={{ fontSize: 11 }}>
                          {new Date(ev.ts).toLocaleTimeString()}
                        </span>
                      </div>
                      <div style={{ fontSize: 12.5, marginTop: 4 }}>{ev.summary}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

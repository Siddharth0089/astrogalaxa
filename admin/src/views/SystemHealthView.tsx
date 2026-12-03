import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Cpu, Database, RefreshCw, Server, Wifi, XCircle } from "lucide-react";
import { apiAdmin } from "../api/client";
import type { SystemHealthResponse } from "../types";

function formatUptime(totalSec: number): string {
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (days > 0) return `${days}d ${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m ${totalSec % 60}s`;
}

export function SystemHealthView() {
  const [data, setData] = useState<SystemHealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [pollMs, setPollMs] = useState<number>(15000);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await apiAdmin<SystemHealthResponse>("/system/health");
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load system health.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!pollMs) return;
    const timer = setInterval(() => {
      void load();
    }, pollMs);
    return () => clearInterval(timer);
  }, [pollMs, load]);

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Backend & System Monitor</h2>
          <p className="muted" style={{ margin: "2px 0 0" }}>
            Live health probes for Node runtime, MongoDB Replica Set, Redis, Socket.IO, HTTP latency, and integrations.
          </p>
        </div>

        <div className="toolbar">
          <div className="tabs">
            {[
              { label: "5s Live", ms: 5000 },
              { label: "15s", ms: 15000 },
              { label: "Paused", ms: 0 },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                className={`tab-btn ${pollMs === opt.ms ? "active" : ""}`}
                onClick={() => setPollMs(opt.ms)}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button type="button" className="btn" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} />
            Poll Now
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
                <span>MongoDB Primary</span>
                <Database size={15} color={data.database.connected ? "var(--green)" : "var(--red)"} />
              </div>
              <div className="kpi-value" style={{ fontSize: 24 }}>
                {data.database.connected ? `${data.database.latencyMs} ms` : "Offline"}
              </div>
              <div className="kpi-sub">DB: {data.database.dbName} · readyState {data.database.readyState}</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <span>Redis Cache / Rate-Limit</span>
                <Server size={15} color={data.redis.status === "connected" ? "var(--green)" : "var(--amber)"} />
              </div>
              <div className="kpi-value" style={{ fontSize: 24, textTransform: "capitalize" }}>
                {data.redis.status}
              </div>
              <div className="kpi-sub">
                {data.redis.latencyMs !== null
                  ? `PING ${data.redis.latencyMs} ms`
                  : "Fail-open memory mode"}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <span>Node Runtime & Heap</span>
                <Cpu size={15} color="var(--blue)" />
              </div>
              <div className="kpi-value" style={{ fontSize: 24 }}>
                {data.runtime.memoryMB.heapUsed} / {data.runtime.memoryMB.heapTotal} MB
              </div>
              <div className="kpi-sub">
                RSS {data.runtime.memoryMB.rss} MB · Up {formatUptime(data.runtime.uptimeSeconds)}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <span>HTTP & WebSockets</span>
                <Wifi size={15} color="var(--gold)" />
              </div>
              <div className="kpi-value" style={{ fontSize: 24 }}>
                {data.telemetry.requestsPerMinute} RPM
              </div>
              <div className="kpi-sub">
                P50 {data.telemetry.latencyMs.p50}ms · P95 {data.telemetry.latencyMs.p95}ms ·{" "}
                {data.telemetry.sockets.connectedClients} sockets
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">API Endpoint Telemetry</h3>
                <span className="mono badge badge-muted">
                  Total {data.telemetry.totalRequests} · 5xx: {data.telemetry.statusCounts.serverError}
                </span>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Module</th>
                      <th>Requests</th>
                      <th>4xx/5xx Errors</th>
                      <th>Avg Latency</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.telemetry.groups.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="muted">
                          No requests captured since boot.
                        </td>
                      </tr>
                    ) : (
                      data.telemetry.groups.map((g) => (
                        <tr key={g.group}>
                          <td className="mono">{g.group}</td>
                          <td>{g.requests}</td>
                          <td>
                            <span className={`badge ${g.errors > 0 ? "badge-amber" : "badge-green"}`}>
                              {g.errors}
                            </span>
                          </td>
                          <td className="mono">{g.avgLatencyMs} ms</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Integration Readiness Matrix</h3>
                <span className="badge badge-blue">{data.runtime.env}</span>
              </div>
              <div className="stack" style={{ gap: 9 }}>
                {(
                  [
                    ["Resend Email OTP", data.integrations.resendEmailOtp, data.integrations.otpLogCodesEnabled ? "Dev OTP logs ON" : "SMTP / Resend active"],
                    ["Google Sign-In OAuth", data.integrations.googleOAuthConfigured, `${data.integrations.googleOAuthClientCount} client ID(s)`],
                    ["Google Play Billing Verifier", data.integrations.playBillingConfigured, data.integrations.playPackageName],
                    ["Google Play RTDN Webhook", data.integrations.rtdnWebhookConfigured, "Pub/Sub token guard"],
                    ["AdMob Reporting API Sync", Boolean(data.integrations.admobReportingApiConfigured), "Optional automated AdMob sync"],
                    ["AI Pandit Provider", data.integrations.aiProviderConfigured, data.integrations.aiModel],
                    ["Expo Push Service", data.integrations.expoAccessTokenConfigured, "Token configured"],
                    ["External Cron Secret", data.integrations.cronSecretConfigured, "/api/v1/cron/daily-push"],
                  ] as const
                ).map(([label, okFlag, detail]) => (
                  <div key={label} className="row-between" style={{ padding: "6px 0", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                    <div>
                      <div style={{ fontWeight: 600 }}>{label}</div>
                      <div className="muted mono" style={{ fontSize: 11.5 }}>{detail}</div>
                    </div>
                    {okFlag ? (
                      <span className="badge badge-green">
                        <CheckCircle2 size={13} /> Ready
                      </span>
                    ) : (
                      <span className="badge badge-amber">
                        <XCircle size={13} /> Unconfigured
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">MongoDB Collection Volumes</h3>
                <span className="mono muted" style={{ fontSize: 12 }}>
                  Node {data.runtime.nodeVersion} ({data.runtime.platform})
                </span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(175px, 1fr))", gap: 10 }}>
                {Object.entries(data.database.collections).map(([col, count]) => (
                  <div
                    key={col}
                    style={{
                      background: "var(--surface-elevated)",
                      border: "1px solid var(--border)",
                      borderRadius: 12,
                      padding: "10px 12px",
                    }}
                  >
                    <div className="muted" style={{ fontSize: 11.5 }}>{col}</div>
                    <div style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>{count}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Recent 4xx / 5xx HTTP Errors</h3>
                <span className="badge badge-muted">{data.telemetry.recentErrors.length} captured</span>
              </div>
              <div className="table-wrap" style={{ maxHeight: 280 }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Method & Path</th>
                      <th>Status</th>
                      <th>Duration</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.telemetry.recentErrors.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="muted">
                          Zero recent HTTP errors recorded.
                        </td>
                      </tr>
                    ) : (
                      data.telemetry.recentErrors.slice(0, 20).map((err) => (
                        <tr key={err.id}>
                          <td className="mono muted">{new Date(err.ts).toLocaleTimeString()}</td>
                          <td className="mono">
                            {err.method} {err.path}
                          </td>
                          <td>
                            <span className={`badge ${err.status >= 500 ? "badge-red" : "badge-amber"}`}>
                              {err.status}
                            </span>
                          </td>
                          <td className="mono">{err.durationMs}ms</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

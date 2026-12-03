import { useCallback, useEffect, useState } from "react";
import { Bell, Send, Smartphone, Trash2, Zap } from "lucide-react";
import { apiAdmin } from "../api/client";
import type { NotificationStatusResponse } from "../types";

export function NotificationsView({ onNotify }: { onNotify: (msg: string) => void }) {
  const [status, setStatus] = useState<NotificationStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [sweeping, setSweeping] = useState(false);

  const [title, setTitle] = useState("✦ Evening Cosmic Alignment");
  const [body, setBody] = useState("Check tonight's Moon transit and your personalized guidance inside Astro Galaxa.");
  const [audience, setAudience] = useState<"all" | "premium" | "free" | "user">("all");
  const [targetUserId, setTargetUserId] = useState("");
  const [screen, setScreen] = useState<"home" | "kundli" | "tarot" | "chat" | "store">("home");
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiAdmin<NotificationStatusResponse>("/notifications/status");
      setStatus(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to load notification status");
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void load();
  }, [load]);

  const triggerSweep = async () => {
    setSweeping(true);
    try {
      const res = await apiAdmin<{ sent: number }>("/notifications/trigger-daily-sweep", {
        method: "POST",
      });
      onNotify(`Daily horoscope push sweep executed (${res.sent} notification(s) dispatched).`);
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Sweep failed");
    } finally {
      setSweeping(false);
    }
  };

  const sendBroadcast = async () => {
    if (!title.trim() || !body.trim() || sending) return;
    if (!window.confirm(`Send push notification "${title}" to audience=${audience}?`)) return;
    setSending(true);
    try {
      const res = await apiAdmin<{ targetedTokens: number; sent: number }>("/notifications/broadcast", {
        method: "POST",
        body: {
          title: title.trim(),
          body: body.trim(),
          audience,
          ...(audience === "user" ? { targetUserId: targetUserId.trim() } : {}),
          screen,
        },
      });
      onNotify(`Push sent to ${res.sent} of ${res.targetedTokens} targeted device(s).`);
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Broadcast failed");
    } finally {
      setSending(false);
    }
  };

  const removeToken = async (id: string) => {
    try {
      await apiAdmin(`/notifications/tokens/${id}`, { method: "DELETE" });
      onNotify("Removed stale device push token.");
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not delete token");
    }
  };

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Push Notifications & Daily Sweep</h2>
          <p className="muted" style={{ margin: "2px 0 0" }}>
            Monitor registered Expo push tokens, manually run the daily Rashifal sweep, or send targeted announcements.
          </p>
        </div>

        <button
          type="button"
          className="btn btn-gold"
          disabled={sweeping}
          onClick={() => void triggerSweep()}
        >
          <Zap size={14} /> {sweeping ? "Running Sweep…" : "Trigger Daily Horoscope Sweep"}
        </button>
      </div>

      {status && (
        <div className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-label">
              <span>Registered Devices</span>
              <Smartphone size={15} color="var(--blue)" />
            </div>
            <div className="kpi-value">{status.totalTokens}</div>
            <div className="kpi-sub">
              {status.byPlatform.map((p) => `${p.platform}: ${p.count}`).join(" · ") || "No devices"}
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-label">
              <span>Daily Horoscope Opted-In</span>
              <Bell size={15} color="var(--gold)" />
            </div>
            <div className="kpi-value">{status.optedInUsers}</div>
            <div className="kpi-sub">{status.pushedTodayUsers} delivered today (UTC)</div>
          </div>
        </div>
      )}

      <div className="grid-2">
        <div className="card stack">
          <h3 className="card-title">Send Audited Push Broadcast</h3>
          <label className="subtle">Notification Title</label>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />

          <label className="subtle">Message Body</label>
          <textarea className="textarea" value={body} onChange={(e) => setBody(e.target.value)} />

          <div className="grid-2">
            <div>
              <label className="subtle">Target Audience</label>
              <select
                className="select"
                value={audience}
                onChange={(e) => setAudience(e.target.value as typeof audience)}
              >
                <option value="all">All Active Users</option>
                <option value="premium">Cosmic Pass Subscribers Only</option>
                <option value="free">Free Tier Users Only</option>
                <option value="user">Specific User ID</option>
              </select>
            </div>
            <div>
              <label className="subtle">Open Screen on Tap</label>
              <select
                className="select"
                value={screen}
                onChange={(e) => setScreen(e.target.value as typeof screen)}
              >
                <option value="home">Home / Horoscope</option>
                <option value="kundli">Kundli & Match</option>
                <option value="tarot">Tarot</option>
                <option value="chat">AI Pandit</option>
                <option value="store">Cosmic Store</option>
              </select>
            </div>
          </div>

          {audience === "user" && (
            <div>
              <label className="subtle">Target User ObjectId</label>
              <input
                className="input mono"
                value={targetUserId}
                onChange={(e) => setTargetUserId(e.target.value)}
                placeholder="24-char Mongo ObjectId"
              />
            </div>
          )}

          <button
            type="button"
            className="btn btn-gold"
            disabled={sending || !title.trim() || !body.trim()}
            onClick={() => void sendBroadcast()}
          >
            <Send size={14} /> {sending ? "Sending…" : "Dispatch Push Campaign"}
          </button>
        </div>

        <div className="card stack">
          <div className="row-between">
            <h3 className="card-title">Recent Registered Push Devices</h3>
            {loading && <span className="muted">Syncing…</span>}
          </div>
          <div className="table-wrap" style={{ maxHeight: 360 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Platform</th>
                  <th>Token</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {!status || status.recentTokens.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="muted">No push tokens registered yet.</td>
                  </tr>
                ) : (
                  status.recentTokens.map((t) => (
                    <tr key={t._id}>
                      <td>
                        <div>{t.user?.email || "Unknown"}</div>
                        <div className="muted" style={{ fontSize: 11 }}>
                          {t.user?.sunSign || "—"} · {t.user?.language || "English"}
                        </div>
                      </td>
                      <td>
                        <span className="badge badge-blue">{t.platform || "unknown"}</span>
                      </td>
                      <td className="mono muted">{t.tokenPreview}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => void removeToken(t._id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

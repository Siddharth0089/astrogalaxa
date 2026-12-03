import { useCallback, useEffect, useState } from "react";
import { Crown, LogOut, Search, ShieldAlert, ShieldCheck, Wallet, X } from "lucide-react";
import { apiAdmin } from "../api/client";
import type { BillingTransactionItem, UserListItem } from "../types";

type UserDetailResponse = {
  user: UserListItem & {
    birth?: { dob?: string; time?: string | null; placeName?: string; timezone?: string };
    prefs?: { language?: string; notifyTime?: string; timezone?: string; dailyHoroscope?: boolean };
  };
  kundli: {
    ascendant?: { sign?: string };
    moonSign?: string;
    nakshatra?: { name?: string };
    engineVersion?: string;
  } | null;
  sessions: { _id: string; deviceId?: string; platform?: string; updatedAt: string; expiresAt: string; revokedAt?: string }[];
  deviceTokens: { _id: string; platform?: string; appVersion?: string; lastSeenAt?: string }[];
  transactions: BillingTransactionItem[];
  stats: { readingsCount: number; threadsCount: number };
};

export function UsersView({ onNotify }: { onNotify: (msg: string) => void }) {
  const [q, setQ] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<UserListItem[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<UserDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [creditDelta, setCreditDelta] = useState("10");
  const [creditReason, setCreditReason] = useState("Customer support grant");
  const [premiumDays, setPremiumDays] = useState("30");
  const [suspendReason, setSuspendReason] = useState("Policy violation");
  const [savingAction, setSavingAction] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "25",
        role: roleFilter,
        status: statusFilter,
        sort,
      });
      if (q.trim()) params.set("q", q.trim());
      const res = await apiAdmin<{
        items: UserListItem[];
        pagination: { total: number; totalPages: number };
      }>(`/users?${params.toString()}`);
      setItems(res.items);
      setTotal(res.pagination.total);
      setTotalPages(res.pagination.totalPages);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not load users");
    } finally {
      setLoading(false);
    }
  }, [page, roleFilter, statusFilter, sort, q, onNotify]);

  const loadUserDetail = useCallback(async (userId: string) => {
    setSelectedId(userId);
    setDetailLoading(true);
    try {
      const res = await apiAdmin<UserDetailResponse>(`/users/${userId}`);
      setDetail(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not load user profile");
    } finally {
      setDetailLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadUsers();
    }, 220);
    return () => clearTimeout(t);
  }, [loadUsers]);

  const runUserPatch = async (payload: Record<string, unknown>, message: string) => {
    if (!selectedId || savingAction) return;
    setSavingAction(true);
    try {
      await apiAdmin(`/users/${selectedId}`, {
        method: "PATCH",
        body: payload,
      });
      onNotify(message);
      await Promise.all([loadUserDetail(selectedId), loadUsers()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Action failed");
    } finally {
      setSavingAction(false);
    }
  };

  const revokeSessions = async () => {
    if (!selectedId || savingAction) return;
    setSavingAction(true);
    try {
      const res = await apiAdmin<{ revokedCount: number }>(`/users/${selectedId}/revoke-sessions`, {
        method: "POST",
      });
      onNotify(`Revoked ${res.revokedCount} active session(s)`);
      await loadUserDetail(selectedId);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to revoke sessions");
    } finally {
      setSavingAction(false);
    }
  };

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Users, Wallets & Moderation</h2>
          <p className="muted" style={{ margin: "2px 0 0" }}>
            {total} matching account(s). Inspect Kundli state, adjust credits, manage Cosmic Pass, or revoke sessions.
          </p>
        </div>
      </div>

      <div className="card">
        <div className="toolbar">
          <div style={{ flex: "1 1 240px", position: "relative" }}>
            <Search
              size={15}
              color="var(--text-muted)"
              style={{ position: "absolute", left: 11, top: 12 }}
            />
            <input
              className="input"
              style={{ paddingLeft: 34 }}
              placeholder="Search email, name, or sun sign…"
              value={q}
              onChange={(e) => {
                setPage(1);
                setQ(e.target.value);
              }}
            />
          </div>

          <select
            className="select"
            style={{ width: 150 }}
            value={roleFilter}
            onChange={(e) => {
              setPage(1);
              setRoleFilter(e.target.value);
            }}
          >
            <option value="all">All Roles</option>
            <option value="user">Users</option>
            <option value="astrologer">Astrologers</option>
            <option value="admin">Admins</option>
          </select>

          <select
            className="select"
            style={{ width: 165 }}
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
          >
            <option value="all">Active Accounts</option>
            <option value="premium">Cosmic Pass VIP</option>
            <option value="suspended">Suspended</option>
            <option value="unboarded">Pending Onboarding</option>
            <option value="deleted">Soft-Deleted</option>
          </select>

          <select
            className="select"
            style={{ width: 165 }}
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            <option value="newest">Newest First</option>
            <option value="credits">Highest Credits</option>
            <option value="name">Name A–Z</option>
          </select>
        </div>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>User</th>
                <th>Sign & Lang</th>
                <th>Role</th>
                <th>Wallet & Plan</th>
                <th>Status</th>
                <th>Joined</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="muted">
                    Loading users…
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="muted">
                    No matching accounts found.
                  </td>
                </tr>
              ) : (
                items.map((u) => (
                  <tr key={u._id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{u.name || "Unnamed Seeker"}</div>
                      <div className="mono muted" style={{ fontSize: 12 }}>{u.email}</div>
                    </td>
                    <td>
                      <div>{u.sunSign || "—"}</div>
                      <div className="muted" style={{ fontSize: 11.5 }}>{u.language || "English"}</div>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          u.role === "admin"
                            ? "badge-gold"
                            : u.role === "astrologer"
                              ? "badge-blue"
                              : "badge-muted"
                        }`}
                      >
                        {u.role}
                      </span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{u.creditsBalance} Credits</div>
                      {u.isPremium ? (
                        <span className="badge badge-gold">
                          Cosmic Pass ({u.premiumBasePlanId || "active"})
                        </span>
                      ) : (
                        <span className="muted" style={{ fontSize: 11.5 }}>Free Tier</span>
                      )}
                    </td>
                    <td>
                      {u.suspendedAt ? (
                        <span className="badge badge-red">Suspended</span>
                      ) : u.onboardingComplete ? (
                        <span className="badge badge-green">Onboarded</span>
                      ) : (
                        <span className="badge badge-amber">Onboarding</span>
                      )}
                    </td>
                    <td className="mono muted">{new Date(u.createdAt).toLocaleDateString()}</td>
                    <td style={{ textAlign: "right" }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => void loadUserDetail(u._id)}
                      >
                        Inspect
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
            <button
              type="button"
              className="btn btn-sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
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

      {selectedId && (
        <div className="overlay" onClick={() => setSelectedId(null)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <div className="row-between">
              <div>
                <div className="card-eyebrow">USER 360 INSPECTOR</div>
                <h3 style={{ margin: "4px 0 0" }}>
                  {detail?.user.name || detail?.user.email || "Loading…"}
                </h3>
                <div className="mono muted">{detail?.user.email}</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setSelectedId(null)}>
                <X size={15} /> Close
              </button>
            </div>

            {detailLoading && !detail ? (
              <div className="card">Loading user records…</div>
            ) : (
              detail && (
                <>
                  <div className="grid-2">
                    <div className="card">
                      <div className="muted" style={{ fontSize: 12 }}>Birth & Kundli</div>
                      <div style={{ marginTop: 6 }} className="stack">
                        <div>Ascendant: {detail.kundli?.ascendant?.sign || "—"}</div>
                        <div>Moon / Star: {detail.kundli?.moonSign || detail.user.sunSign || "—"} · {detail.kundli?.nakshatra?.name || "—"}</div>
                        <div className="muted" style={{ fontSize: 12 }}>
                          Readings: {detail.stats.readingsCount} · Chat Threads: {detail.stats.threadsCount}
                        </div>
                      </div>
                    </div>

                    <div className="card card-gold">
                      <div className="muted" style={{ fontSize: 12 }}>Wallet & Entitlements</div>
                      <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>
                        {detail.user.creditsBalance} Credits
                      </div>
                      <div style={{ fontSize: 12.5, marginTop: 4 }}>
                        {detail.user.isPremium
                          ? `Cosmic Pass Active · Exp ${detail.user.premiumExpiresAt ? new Date(detail.user.premiumExpiresAt).toLocaleDateString() : "N/A"}`
                          : "Standard Ad-Supported Tier"}
                      </div>
                    </div>
                  </div>

                  {/* Wallet Adjustment */}
                  <div className="card stack">
                    <div className="row-between">
                      <span className="card-title">
                        <Wallet size={14} style={{ verticalAlign: "middle", marginRight: 6 }} />
                        Adjust Credit Balance
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={savingAction}
                        onClick={() =>
                          void runUserPatch(
                            { resetDailyQuotas: true },
                            "Today's free & ad-bonus limits reset.",
                          )
                        }
                      >
                        Reset Daily Limits
                      </button>
                    </div>
                    <div className="toolbar">
                      <input
                        className="input"
                        style={{ width: 110 }}
                        type="number"
                        value={creditDelta}
                        onChange={(e) => setCreditDelta(e.target.value)}
                        placeholder="+/- credits"
                      />
                      <input
                        className="input"
                        style={{ flex: 1 }}
                        value={creditReason}
                        onChange={(e) => setCreditReason(e.target.value)}
                        placeholder="Audit reason (required)"
                      />
                      <button
                        type="button"
                        className="btn btn-gold"
                        disabled={savingAction}
                        onClick={() =>
                          void runUserPatch(
                            { creditsDelta: Number(creditDelta), reason: creditReason },
                            "Updated user credit balance.",
                          )
                        }
                      >
                        Apply
                      </button>
                    </div>
                  </div>

                  {/* Subscription & Reports */}
                  <div className="card stack">
                    <div className="card-title">
                      <Crown size={14} style={{ verticalAlign: "middle", marginRight: 6 }} />
                      Cosmic Pass & Report Unlocks
                    </div>
                    <div className="toolbar">
                      <input
                        className="input"
                        style={{ width: 95 }}
                        type="number"
                        value={premiumDays}
                        onChange={(e) => setPremiumDays(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-gold"
                        disabled={savingAction}
                        onClick={() =>
                          void runUserPatch(
                            {
                              isPremium: true,
                              premiumDays: Number(premiumDays) || 30,
                              premiumBasePlanId: Number(premiumDays) >= 300 ? "annual" : "monthly",
                            },
                            "Granted Cosmic Pass access.",
                          )
                        }
                      >
                        Grant Premium ({premiumDays}d)
                      </button>
                      {detail.user.isPremium && (
                        <button
                          type="button"
                          className="btn btn-danger"
                          disabled={savingAction}
                          onClick={() =>
                            void runUserPatch({ isPremium: false }, "Revoked Cosmic Pass.")
                          }
                        >
                          Revoke Premium
                        </button>
                      )}
                    </div>

                    <div className="row-gap">
                      {(["report_love_compatibility", "report_annual_forecast"] as const).map((rep) => {
                        const hasReport = detail.user.unlockedReports?.includes(rep);
                        return (
                          <button
                            key={rep}
                            type="button"
                            className={`btn btn-sm ${hasReport ? "btn-gold" : ""}`}
                            disabled={savingAction}
                            onClick={() =>
                              void runUserPatch(
                                hasReport ? { revokeReportId: rep } : { grantReportId: rep },
                                hasReport ? `Revoked ${rep}` : `Unlocked ${rep}`,
                              )
                            }
                          >
                            {hasReport ? `✓ ${rep} (Click to Revoke)` : `+ Grant ${rep}`}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Security & Role Controls */}
                  <div className="card stack">
                    <div className="card-title">Role, Sessions & Account Standing</div>
                    <div className="toolbar">
                      <span className="muted">Role:</span>
                      {(["user", "astrologer", "admin"] as const).map((r) => (
                        <button
                          key={r}
                          type="button"
                          className={`btn btn-sm ${detail.user.role === r ? "btn-gold" : ""}`}
                          disabled={savingAction || detail.user.role === r}
                          onClick={() =>
                            void runUserPatch({ role: r }, `Updated role to ${r}.`)
                          }
                        >
                          {r}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ marginLeft: "auto" }}
                        disabled={savingAction}
                        onClick={() => void revokeSessions()}
                      >
                        <LogOut size={13} /> Force Logout All Devices
                      </button>
                    </div>

                    <div className="toolbar">
                      <input
                        className="input"
                        style={{ flex: 1 }}
                        value={suspendReason}
                        onChange={(e) => setSuspendReason(e.target.value)}
                        placeholder="Suspension reason…"
                      />
                      {detail.user.suspendedAt ? (
                        <button
                          type="button"
                          className="btn btn-gold"
                          disabled={savingAction}
                          onClick={() =>
                            void runUserPatch({ suspend: false }, "Account unsuspended.")
                          }
                        >
                          <ShieldCheck size={14} /> Unsuspend Account
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-danger"
                          disabled={savingAction}
                          onClick={() =>
                            void runUserPatch(
                              { suspend: true, suspensionReason: suspendReason },
                              "Account suspended and active sessions revoked.",
                            )
                          }
                        >
                          <ShieldAlert size={14} /> Suspend User
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Billing Transactions & Sessions */}
                  <div className="card stack">
                    <div className="card-title">Play Billing History ({detail.transactions.length})</div>
                    {detail.transactions.length === 0 ? (
                      <p className="muted">No Google Play purchases recorded.</p>
                    ) : (
                      <div className="table-wrap">
                        <table className="table">
                          <thead>
                            <tr>
                              <th>SKU</th>
                              <th>Status</th>
                              <th>Order ID</th>
                              <th>Date</th>
                            </tr>
                          </thead>
                          <tbody>
                            {detail.transactions.map((tx) => (
                              <tr key={tx._id}>
                                <td className="mono">{tx.productId}</td>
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
                                </td>
                                <td className="mono muted">{tx.orderId || "—"}</td>
                                <td className="mono muted">{new Date(tx.createdAt).toLocaleDateString()}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}

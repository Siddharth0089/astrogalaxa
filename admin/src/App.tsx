import React, { useEffect, useState } from "react";
import {
  Activity,
  Bell,
  BookOpen,
  CreditCard,
  DollarSign,
  LayoutDashboard,
  LogOut,
  type LucideIcon,
  Menu,
  Radio,
  Shield,
  Users,
} from "lucide-react";
import {
  AdminSession,
  API_BASE_URL,
  loadStoredSession,
  logoutAdminSession,
  onSessionChange,
  requestOtp,
  verifyAdminOtp,
} from "./api/client";
import { connectAdminMonitorSocket } from "./api/socket";
import type { AdminLiveEvent, AdminTab } from "./types";
import { AstrologersView } from "./views/AstrologersView";
import { AuditLogsView } from "./views/AuditLogsView";
import { BillingView } from "./views/BillingView";
import { ContentView } from "./views/ContentView";
import { NotificationsView } from "./views/NotificationsView";
import { OverviewView } from "./views/OverviewView";
import { RevenueView } from "./views/RevenueView";
import { SystemHealthView } from "./views/SystemHealthView";
import { UsersView } from "./views/UsersView";

const NAV_ITEMS: { id: AdminTab; label: string; icon: LucideIcon }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "revenue", label: "Hybrid Revenue", icon: DollarSign },
  { id: "system", label: "System Monitor", icon: Activity },
  { id: "users", label: "Users & Wallets", icon: Users },
  { id: "billing", label: "Play Billing", icon: CreditCard },
  { id: "astrologers", label: "Astrologers & Chat", icon: Radio },
  { id: "content", label: "Horoscopes & Tarot", icon: BookOpen },
  { id: "notifications", label: "Push & Campaigns", icon: Bell },
  { id: "audit", label: "Security & Audit", icon: Shield },
];

export default function App() {
  const [session, setSession] = useState<AdminSession | null>(() => loadStoredSession());
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [socketLive, setSocketLive] = useState(false);
  const [liveEvents, setLiveEvents] = useState<AdminLiveEvent[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [code, setCode] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");

  useEffect(() => {
    onSessionChange(setSession);
    return () => onSessionChange(null);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!session?.accessToken) {
      setSocketLive(false);
      return;
    }
    return connectAdminMonitorSocket(session.accessToken, {
      onConnectChange: setSocketLive,
      onEvent: (event) => {
        setLiveEvents((prev) => [event, ...prev].slice(0, 60));
      },
    });
  }, [session?.accessToken]);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || authBusy) return;
    setAuthBusy(true);
    setAuthError("");
    try {
      await requestOtp(email.trim());
      setOtpSent(true);
      setToast("Verification code sent to your email.");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Could not request verification code.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || authBusy) return;
    setAuthBusy(true);
    setAuthError("");
    try {
      const next = await verifyAdminOtp(email.trim(), code.trim());
      setSession(next);
      setCode("");
      setOtpSent(false);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Invalid verification code.");
    } finally {
      setAuthBusy(false);
    }
  };

  if (!session) {
    return (
      <div className="login-page">
        <div className="login-card">
          <div>
            <div className="card-eyebrow">ASTRO GALAXA OPERATIONS</div>
            <h1 className="brand-title" style={{ fontSize: 34, marginTop: 6 }}>
              Admin Console
            </h1>
            <p className="subtle" style={{ margin: "8px 0 0" }}>
              Sign in with an administrator email OTP to monitor backend telemetry and manage users, Play billing, astrologers, and content.
            </p>
          </div>

          {!otpSent ? (
            <form onSubmit={handleRequestOtp} className="stack">
              <label className="subtle">Administrator Email</label>
              <input
                className="input"
                type="email"
                required
                placeholder="admin@astrogalaxa.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              {authError && <div style={{ color: "var(--red)", fontSize: 13 }}>{authError}</div>}
              <button type="submit" className="btn btn-gold" disabled={authBusy}>
                {authBusy ? "Sending Code…" : "Send Sign-In OTP"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="stack">
              <div className="subtle">
                Enter the 6-digit code sent to <strong style={{ color: "var(--text)" }}>{email}</strong>
              </div>
              <input
                className="input mono"
                inputMode="numeric"
                maxLength={6}
                required
                placeholder="123456"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              />
              {authError && <div style={{ color: "var(--red)", fontSize: 13 }}>{authError}</div>}
              <button type="submit" className="btn btn-gold" disabled={authBusy || code.length < 6}>
                {authBusy ? "Verifying…" : "Verify & Open Console"}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setOtpSent(false);
                  setCode("");
                  setAuthError("");
                }}
              >
                Use Different Email
              </button>
            </form>
          )}

          <div className="muted" style={{ fontSize: 12, borderTop: "1px solid var(--border)", paddingTop: 12 }}>
            API Target: <span className="mono">{API_BASE_URL}</span>
            <br />
            First-time setup: set <span className="mono">ADMIN_EMAILS</span> in server env or run{" "}
            <span className="mono">npm run make:admin -w server -- you@domain.com</span>.
          </div>
        </div>

        {toast && <div className="toast">{toast}</div>}
      </div>
    );
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
        <div className="brand-box">
          <h1 className="brand-title">Astro Galaxa</h1>
          <div className="brand-sub">Production Admin</div>
        </div>

        <nav className="nav-list">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-btn ${activeTab === item.id ? "active" : ""}`}
                onClick={() => {
                  setActiveTab(item.id);
                  setSidebarOpen(false);
                }}
              >
                <Icon size={16} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div style={{ borderTop: "1px solid var(--border)", paddingTop: 14 }} className="stack">
          <div>
            <div style={{ fontWeight: 600, fontSize: 13 }}>{session.user.name || "Administrator"}</div>
            <div className="mono muted" style={{ fontSize: 11.5 }}>{session.user.email}</div>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void logoutAdminSession()}
          >
            <LogOut size={13} /> Sign Out
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="row-gap">
            <button
              type="button"
              className="btn btn-sm mobile-menu-btn"
              onClick={() => setSidebarOpen((v) => !v)}
            >
              <Menu size={15} />
            </button>
            <span style={{ fontWeight: 600 }}>
              {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
            </span>
          </div>

          <div className="row-gap">
            <span className={`badge ${socketLive ? "badge-green" : "badge-amber"}`}>
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 4,
                  background: socketLive ? "var(--green)" : "var(--amber)",
                }}
              />
              {socketLive ? "Socket Telemetry Live" : "Connecting Stream…"}
            </span>
          </div>
        </header>

        <main className="content">
          {activeTab === "overview" && (
            <OverviewView liveEvents={liveEvents} onNavigate={setActiveTab} />
          )}
          {activeTab === "revenue" && <RevenueView onNotify={setToast} />}
          {activeTab === "system" && <SystemHealthView />}
          {activeTab === "users" && <UsersView onNotify={setToast} />}
          {activeTab === "billing" && <BillingView onNotify={setToast} />}
          {activeTab === "astrologers" && <AstrologersView onNotify={setToast} />}
          {activeTab === "content" && <ContentView onNotify={setToast} />}
          {activeTab === "notifications" && <NotificationsView onNotify={setToast} />}
          {activeTab === "audit" && <AuditLogsView onNotify={setToast} />}
        </main>
      </div>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

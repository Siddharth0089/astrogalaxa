import { useCallback, useEffect, useState } from "react";
import {
  CloudDownload,
  Coins,
  DollarSign,
  Download,
  Plus,
  RefreshCw,
  Sliders,
  TrendingUp,
  Tv,
  X,
} from "lucide-react";
import { apiAdmin, downloadCsv } from "../api/client";
import { HorizontalBars } from "../components/Charts";
import type { AppRuntimeConfigShape, HybridRevenueResponse } from "../types";

function StackedRevenueChart({
  data,
}: {
  data: HybridRevenueResponse["dailySeries"];
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (data.length === 0) {
    return <p className="muted">No revenue activity in selected range.</p>;
  }

  const width = 780;
  const height = 220;
  const padL = 44;
  const padR = 14;
  const padT = 16;
  const padB = 28;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const maxVal = Math.max(1, ...data.map((d) => d.totalHybridUsd));
  const barW = Math.max(5, Math.min(24, (innerW / data.length) * 0.65));

  const active = hoverIdx !== null ? data[hoverIdx] : data[data.length - 1];

  return (
    <div className="stack">
      <div className="row-between">
        <div className="row-gap" style={{ fontSize: 12 }}>
          <span className="badge badge-gold">Subscriptions</span>
          <span className="badge badge-blue">Credit Packs</span>
          <span className="badge badge-amber">Reports</span>
          <span className="badge badge-green">AdMob</span>
        </div>
        {active && (
          <div className="mono subtle" style={{ fontSize: 12 }}>
            {active.date} · Total ${active.totalHybridUsd.toFixed(2)} (Subs ${active.subsNetUsd.toFixed(2)} · Credits $
            {active.consumablesNetUsd.toFixed(2)} · Reports ${active.reportsNetUsd.toFixed(2)} · AdMob $
            {active.admobUsd.toFixed(2)} [{active.admobSource}])
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: "100%", height: "auto" }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((step) => {
          const y = padT + innerH * (1 - step);
          return (
            <g key={step}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="rgba(255,255,255,0.08)"
                strokeDasharray="3 3"
              />
              <text x={2} y={y + 4} fill="#848096" fontSize="10.5">
                ${(maxVal * step).toFixed(maxVal < 10 ? 1 : 0)}
              </text>
            </g>
          );
        })}

        {data.map((d, i) => {
          const cx = padL + ((i + 0.5) / data.length) * innerW;
          const x = cx - barW / 2;
          const scale = innerH / maxVal;

          const hSubs = d.subsNetUsd * scale;
          const hCred = d.consumablesNetUsd * scale;
          const hRep = d.reportsNetUsd * scale;
          const hAd = d.admobUsd * scale;

          const yBase = padT + innerH;
          const ySubs = yBase - hSubs;
          const yCred = ySubs - hCred;
          const yRep = yCred - hRep;
          const yAd = yRep - hAd;

          const showTick =
            i === 0 || i === data.length - 1 || i % Math.ceil(data.length / 7) === 0;

          return (
            <g key={d.date} onMouseEnter={() => setHoverIdx(i)}>
              {hSubs > 0 && <rect x={x} y={ySubs} width={barW} height={hSubs} fill="#e8b64c" rx={1} />}
              {hCred > 0 && <rect x={x} y={yCred} width={barW} height={hCred} fill="#7ab8ff" rx={1} />}
              {hRep > 0 && <rect x={x} y={yRep} width={barW} height={hRep} fill="#f5b95f" rx={1} />}
              {hAd > 0 && <rect x={x} y={yAd} width={barW} height={hAd} fill="#7fe0a8" rx={1} />}
              <rect
                x={cx - innerW / (data.length * 2)}
                y={padT}
                width={innerW / data.length}
                height={innerH}
                fill="transparent"
              />
              {showTick && (
                <text x={cx} y={height - 6} textAnchor="middle" fill="#848096" fontSize="10">
                  {d.date.slice(5)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function RevenueView({ onNotify }: { onNotify: (msg: string) => void }) {
  const [days, setDays] = useState(30);
  const [report, setReport] = useState<HybridRevenueResponse | null>(null);
  const [config, setConfig] = useState<AppRuntimeConfigShape | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [syncingAdMob, setSyncingAdMob] = useState(false);

  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualDate, setManualDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [manualFormat, setManualFormat] = useState<"all" | "banner" | "interstitial" | "rewarded">("all");
  const [manualImps, setManualImps] = useState("1000");
  const [manualClicks, setManualClicks] = useState("18");
  const [manualEarnings, setManualEarnings] = useState("5.50");

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [revRes, cfgRes] = await Promise.all([
        apiAdmin<HybridRevenueResponse>(`/revenue/hybrid?days=${days}`),
        apiAdmin<{ config: AppRuntimeConfigShape }>("/config"),
      ]);
      setReport(revRes);
      setConfig(cfgRes.config);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not load revenue telemetry.");
    } finally {
      setLoading(false);
    }
  }, [days, onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveConfig = async () => {
    if (!config || savingConfig) return;
    setSavingConfig(true);
    try {
      const res = await apiAdmin<{ config: AppRuntimeConfigShape }>("/config", {
        method: "PATCH",
        body: config,
      });
      setConfig(res.config);
      onNotify("Saved runtime quotas, ad controls & revenue parameters (audited).");
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to save configuration.");
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSyncAdMob = async () => {
    setSyncingAdMob(true);
    try {
      const res = await apiAdmin<{ syncedRows: number }>("/revenue/admob-sync", {
        method: "POST",
        body: { days: Math.min(30, days) },
      });
      onNotify(`Synced ${res.syncedRows} AdMob Reporting API row(s).`);
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "AdMob Reporting API sync unavailable.");
    } finally {
      setSyncingAdMob(false);
    }
  };

  const handleRecordManualAdMob = async () => {
    try {
      await apiAdmin("/revenue/admob-manual", {
        method: "POST",
        body: {
          date: manualDate,
          format: manualFormat,
          impressions: Number(manualImps) || 0,
          clicks: Number(manualClicks) || 0,
          estimatedEarningsUsd: Number(manualEarnings) || 0,
        },
      });
      setManualModalOpen(false);
      onNotify(`Recorded $${manualEarnings} AdMob earnings for ${manualDate}.`);
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not record AdMob entry.");
    }
  };

  if (loading && !report) {
    return <div className="card">Loading hybrid revenue analytics…</div>;
  }

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Hybrid Revenue, AdMob Funnel & Live Controls</h2>
          <p className="muted" style={{ margin: "2px 0 0" }}>
            Combined Play Billing net revenue + AdMob earnings, credit burn economics, paywall conversions & remote toggles.
          </p>
        </div>

        <div className="toolbar">
          <div className="tabs">
            {[7, 14, 30, 60].map((d) => (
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

          <button type="button" className="btn" onClick={() => setManualModalOpen(true)}>
            <Plus size={14} /> Log AdMob Payout
          </button>

          <button
            type="button"
            className="btn"
            disabled={syncingAdMob}
            onClick={() => void handleSyncAdMob()}
          >
            <CloudDownload size={14} /> {syncingAdMob ? "Syncing…" : "Sync AdMob API"}
          </button>

          {report && (
            <button
              type="button"
              className="btn"
              onClick={() =>
                downloadCsv(
                  `astro-galaxa-hybrid-revenue-${days}d.csv`,
                  [
                    "Date",
                    "Subs Net USD",
                    "Credit Packs Net USD",
                    "Reports Net USD",
                    "AdMob USD",
                    "AdMob Source",
                    "Total Hybrid Net USD",
                    "Banner Imps",
                    "Interstitial Shown",
                    "Rewarded Earned",
                  ],
                  report.dailySeries.map((r) => [
                    r.date,
                    r.subsNetUsd,
                    r.consumablesNetUsd,
                    r.reportsNetUsd,
                    r.admobUsd,
                    r.admobSource,
                    r.totalHybridUsd,
                    r.bannerImps,
                    r.interstitialShown,
                    r.rewardedEarned,
                  ]),
                )
              }
            >
              <Download size={14} /> Export CSV
            </button>
          )}

          <button type="button" className="btn" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {report && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card" style={{ borderColor: "var(--border-gold)" }}>
              <div className="kpi-label">
                <span>Total Hybrid Net ({days}D)</span>
                <DollarSign size={15} color="var(--gold)" />
              </div>
              <div className="kpi-value">${report.summary.totalHybridNetUsd.toFixed(2)}</div>
              <div className="kpi-sub">
                Play ${report.summary.netPlayUsd.toFixed(2)} + AdMob ${report.summary.effectiveAdRevenueUsd.toFixed(2)}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <span>Recurring MRR / ARR</span>
                <TrendingUp size={15} color="var(--green)" />
              </div>
              <div className="kpi-value">${report.summary.mrrUsd.toFixed(2)}</div>
              <div className="kpi-sub">
                ARR ${report.summary.arrUsd.toFixed(2)} · {report.summary.monthlySubscribers} monthly /{" "}
                {report.summary.annualSubscribers} annual
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <span>Play Net Breakdown</span>
                <Coins size={15} color="var(--blue)" />
              </div>
              <div className="kpi-value">${report.summary.netPlayUsd.toFixed(2)}</div>
              <div className="kpi-sub">
                Subs ${report.summary.subsNetUsd.toFixed(2)} · Packs ${report.summary.consumablesNetUsd.toFixed(2)} · Reports $
                {report.summary.reportsNetUsd.toFixed(2)}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <span>AdMob Revenue ({days}D)</span>
                <Tv size={15} color="var(--green)" />
              </div>
              <div className="kpi-value">${report.summary.effectiveAdRevenueUsd.toFixed(2)}</div>
              <div className="kpi-sub">
                Live est. ${report.summary.admobEstimatedUsd.toFixed(2)} · Synced/Manual $
                {report.summary.admobSyncedUsd.toFixed(2)}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <span>Unit Economics</span>
                <TrendingUp size={15} color="var(--amber)" />
              </div>
              <div className="kpi-value">{report.summary.conversionRatePct}% Paid</div>
              <div className="kpi-sub">
                ARPU ${report.summary.arpuUsd.toFixed(2)} · ARPPU ${report.summary.arppuUsd.toFixed(2)} ({report.summary.payingUsers} payers)
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">{days}-Day Hybrid Revenue Mix (Net USD)</h3>
                <span className="muted" style={{ fontSize: 12 }}>
                  Play Store net payouts stacked with verified/estimated daily AdMob ad earnings.
                </span>
              </div>
            </div>
            <StackedRevenueChart data={report.dailySeries} />
          </div>

          <div className="grid-3">
            {/* AdMob Funnel */}
            <div className="card stack">
              <div className="row-between">
                <h3 className="card-title">AdMob Impressions & Reward Funnel</h3>
                <span className="badge badge-green">
                  {report.admobFunnel.completionRatePct}% completion
                </span>
              </div>
              <div className="stack" style={{ gap: 8 }}>
                <div className="row-between">
                  <span className="subtle">Adaptive Banner Loads</span>
                  <span className="mono">{report.admobFunnel.bannerImpressions}</span>
                </div>
                <div className="row-between">
                  <span className="subtle">Interstitial Shown / Skipped</span>
                  <span className="mono">
                    {report.admobFunnel.interstitialShown} / {report.admobFunnel.interstitialSkipped}
                  </span>
                </div>
                <div className="row-between">
                  <span className="subtle">Rewarded Earned / Dismissed Early</span>
                  <span className="mono">
                    {report.admobFunnel.rewardedEarned} / {report.admobFunnel.rewardedDismissed}
                  </span>
                </div>
                <div className="row-between">
                  <span className="subtle">Rewarded Fill Unavailable</span>
                  <span className="mono">{report.admobFunnel.adUnavailable}</span>
                </div>
                <div className="muted mono" style={{ fontSize: 11.5, borderTop: "1px solid var(--border)", paddingTop: 8 }}>
                  Est. eCPM ($/1K): Banner ${report.admobFunnel.ecpmConfig.banner} · Interstitial $
                  {report.admobFunnel.ecpmConfig.interstitial} · Rewarded ${report.admobFunnel.ecpmConfig.rewarded}
                </div>
              </div>
            </div>

            {/* Credit Economy */}
            <div className="card stack">
              <div className="row-between">
                <h3 className="card-title">Credit Wallet Flow ({days}D)</h3>
                <span className="badge badge-gold">
                  {report.creditEconomy.currentOutstandingBalance} held now
                </span>
              </div>
              <div className="row-between">
                <span className="subtle">Minted via Play Packs</span>
                <span className="mono badge badge-green">+{report.creditEconomy.purchased}</span>
              </div>
              <div className="row-between">
                <span className="subtle">Admin Adjustments</span>
                <span className="mono">{report.creditEconomy.adminAdjusted}</span>
              </div>
              <div className="row-between">
                <span className="subtle">Total Spent by Seekers</span>
                <span className="mono badge badge-blue">-{report.creditEconomy.spentTotal}</span>
              </div>
              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 8 }}>
                <HorizontalBars
                  items={[
                    { label: "Tarot", value: report.creditEconomy.spentByFeature.tarot },
                    { label: "Gun Milan", value: report.creditEconomy.spentByFeature.match },
                    { label: "AI Pandit", value: report.creditEconomy.spentByFeature.ai_chat },
                  ]}
                  color="var(--gold)"
                />
              </div>
            </div>

            {/* Feature Conversion Funnel */}
            <div className="card stack">
              <h3 className="card-title">Feature Usage vs Paywall Unlocks</h3>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Feature</th>
                      <th>Uses</th>
                      <th>Paywall Hits</th>
                      <th>Ad / Credit Unlocks</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Tarot</td>
                      <td>{report.featureConversion.tarot.draws}</td>
                      <td>{report.featureConversion.tarot.paywallHits}</td>
                      <td className="mono">
                        {report.featureConversion.tarot.adUnlocks} ad / {report.featureConversion.tarot.creditSpends} cr
                      </td>
                    </tr>
                    <tr>
                      <td>Gun Milan</td>
                      <td>{report.featureConversion.match.checks}</td>
                      <td>{report.featureConversion.match.paywallHits}</td>
                      <td className="mono">
                        {report.featureConversion.match.adUnlocks} ad / {report.featureConversion.match.creditSpends} cr
                      </td>
                    </tr>
                    <tr>
                      <td>AI Pandit</td>
                      <td>{report.featureConversion.aiChat.questions}</td>
                      <td>{report.featureConversion.aiChat.paywallHits}</td>
                      <td className="mono">
                        {report.featureConversion.aiChat.adUnlocks} ad / {report.featureConversion.aiChat.creditSpends} cr
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* SKU Revenue Breakdown */}
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Play Store SKU Revenue Performance ({days}D)</h3>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Product SKU</th>
                    <th>Verified Orders</th>
                    <th>Gross USD</th>
                    <th>Net USD (After Fee)</th>
                  </tr>
                </thead>
                <tbody>
                  {report.skuRevenueBreakdown.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="muted">
                        No verified Play transactions in selected period.
                      </td>
                    </tr>
                  ) : (
                    report.skuRevenueBreakdown.map((sku) => (
                      <tr key={sku.productId}>
                        <td className="mono">{sku.productId}</td>
                        <td>{sku.orders}</td>
                        <td className="mono">${sku.grossUsd.toFixed(2)}</td>
                        <td className="mono" style={{ color: "var(--green)", fontWeight: 700 }}>
                          ${sku.netUsd.toFixed(2)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Remote Runtime Config & Controls */}
      {config && (
        <div className="card card-gold stack">
          <div className="row-between">
            <div className="row-gap">
              <Sliders size={16} color="var(--gold)" />
              <div>
                <h3 className="card-title">Live App Quotas, Ad Kill-Switches & Revenue Config</h3>
                <span className="muted" style={{ fontSize: 12 }}>
                  Changes take effect immediately across the backend and sync to mobile devices on startup.
                </span>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-gold"
              disabled={savingConfig}
              onClick={() => void handleSaveConfig()}
            >
              {savingConfig ? "Saving…" : "Save Runtime Settings"}
            </button>
          </div>

          <div className="row-gap" style={{ gap: 18, padding: "8px 0" }}>
            {(
              [
                ["adsEnabledGlobal", "Global Ads Enabled"],
                ["bannerAdsEnabled", "Adaptive Banners"],
                ["interstitialAdsEnabled", "Interstitials"],
                ["rewardedAdsEnabled", "Rewarded Videos"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="row-gap" style={{ cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={config[key]}
                  onChange={(e) => setConfig({ ...config, [key]: e.target.checked })}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <div className="grid-3">
            <div className="stack">
              <div className="card-eyebrow">DAILY FREE & VIP QUOTAS</div>
              <label className="subtle">Free Tarot Cards per Mode</label>
              <input
                className="input"
                type="number"
                value={config.freeTarotPerMode}
                onChange={(e) => setConfig({ ...config, freeTarotPerMode: Number(e.target.value) })}
              />
              <label className="subtle">Free Compatibility Matches / Day</label>
              <input
                className="input"
                type="number"
                value={config.freeMatchDaily}
                onChange={(e) => setConfig({ ...config, freeMatchDaily: Number(e.target.value) })}
              />
              <label className="subtle">Free AI Questions / Day</label>
              <input
                className="input"
                type="number"
                value={config.freeAiDaily}
                onChange={(e) => setConfig({ ...config, freeAiDaily: Number(e.target.value) })}
              />
              <label className="subtle">Free Live Chat Messages / Day</label>
              <input
                className="input"
                type="number"
                value={config.freeLiveDaily ?? 5}
                onChange={(e) => setConfig({ ...config, freeLiveDaily: Number(e.target.value) })}
              />
              <label className="subtle">Cosmic Pass AI Questions / Day</label>
              <input
                className="input"
                type="number"
                value={config.premiumAiDaily}
                onChange={(e) => setConfig({ ...config, premiumAiDaily: Number(e.target.value) })}
              />
            </div>

            <div className="stack">
              <div className="card-eyebrow">INTERSTITIAL & AD COOLDOWNS</div>
              <label className="subtle">Interstitial Cooldown (Seconds)</label>
              <input
                className="input"
                type="number"
                value={config.interstitialCooldownSeconds}
                onChange={(e) =>
                  setConfig({ ...config, interstitialCooldownSeconds: Number(e.target.value) })
                }
              />
              <label className="subtle">Actions Before Interstitial (Nth Reading)</label>
              <input
                className="input"
                type="number"
                value={config.interstitialActionThreshold}
                onChange={(e) =>
                  setConfig({ ...config, interstitialActionThreshold: Number(e.target.value) })
                }
              />
              <label className="subtle">Rewarded Ad Grace Period (Seconds)</label>
              <input
                className="input"
                type="number"
                value={config.rewardedGraceSeconds}
                onChange={(e) =>
                  setConfig({ ...config, rewardedGraceSeconds: Number(e.target.value) })
                }
              />
            </div>

            <div className="stack">
              <div className="card-eyebrow">REVENUE & ECPM MODELING</div>
              <label className="subtle">Google Play Service Fee (%)</label>
              <input
                className="input"
                type="number"
                step="0.5"
                value={config.playServiceFeePct}
                onChange={(e) => setConfig({ ...config, playServiceFeePct: Number(e.target.value) })}
              />
              <label className="subtle">Banner eCPM Estimate ($ USD)</label>
              <input
                className="input"
                type="number"
                step="0.1"
                value={config.ecpmBannerUsd}
                onChange={(e) => setConfig({ ...config, ecpmBannerUsd: Number(e.target.value) })}
              />
              <label className="subtle">Interstitial eCPM Estimate ($ USD)</label>
              <input
                className="input"
                type="number"
                step="0.1"
                value={config.ecpmInterstitialUsd}
                onChange={(e) =>
                  setConfig({ ...config, ecpmInterstitialUsd: Number(e.target.value) })
                }
              />
              <label className="subtle">Rewarded Video eCPM Estimate ($ USD)</label>
              <input
                className="input"
                type="number"
                step="0.1"
                value={config.ecpmRewardedUsd}
                onChange={(e) => setConfig({ ...config, ecpmRewardedUsd: Number(e.target.value) })}
              />
            </div>
          </div>
        </div>
      )}

      {manualModalOpen && (
        <div className="overlay overlay-center" onClick={() => setManualModalOpen(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="row-between">
              <h3 style={{ margin: 0 }}>Record Verified AdMob Daily Statement</h3>
              <button type="button" className="btn btn-sm" onClick={() => setManualModalOpen(false)}>
                <X size={14} />
              </button>
            </div>
            <div className="stack">
              <label className="subtle">Date (UTC)</label>
              <input
                className="input"
                type="date"
                value={manualDate}
                onChange={(e) => setManualDate(e.target.value)}
              />
              <label className="subtle">Ad Format</label>
              <select
                className="select"
                value={manualFormat}
                onChange={(e) => setManualFormat(e.target.value as typeof manualFormat)}
              >
                <option value="all">All Combined Formats</option>
                <option value="banner">Adaptive Banner</option>
                <option value="interstitial">Interstitial</option>
                <option value="rewarded">Rewarded Video</option>
              </select>
              <div className="grid-3">
                <div>
                  <label className="subtle">Impressions</label>
                  <input className="input" type="number" value={manualImps} onChange={(e) => setManualImps(e.target.value)} />
                </div>
                <div>
                  <label className="subtle">Clicks</label>
                  <input className="input" type="number" value={manualClicks} onChange={(e) => setManualClicks(e.target.value)} />
                </div>
                <div>
                  <label className="subtle">Earnings ($ USD)</label>
                  <input
                    className="input"
                    type="number"
                    step="0.01"
                    value={manualEarnings}
                    onChange={(e) => setManualEarnings(e.target.value)}
                  />
                </div>
              </div>
              <div className="row-between" style={{ marginTop: 8 }}>
                <button type="button" className="btn" onClick={() => setManualModalOpen(false)}>
                  Cancel
                </button>
                <button type="button" className="btn btn-gold" onClick={() => void handleRecordManualAdMob()}>
                  Save Statement
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

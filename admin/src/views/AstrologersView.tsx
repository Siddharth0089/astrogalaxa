import { useCallback, useEffect, useState } from "react";
import { MessageSquare, Plus, Send, Star, Trash2, X } from "lucide-react";
import { apiAdmin } from "../api/client";
import type {
  AstrologerItem,
  ConsultationMessage,
  ConsultationThreadItem,
} from "../types";

const SPECIALTIES = ["Career", "Love", "Health", "General"] as const;
const LANGUAGES = ["English", "Hindi", "Hinglish"] as const;

export function AstrologersView({ onNotify }: { onNotify: (msg: string) => void }) {
  const [subTab, setSubTab] = useState<"experts" | "consultations">("experts");

  const [experts, setExperts] = useState<AstrologerItem[]>([]);
  const [loadingExperts, setLoadingExperts] = useState(true);
  const [editingExpert, setEditingExpert] = useState<Partial<AstrologerItem> | null>(null);
  const [savingExpert, setSavingExpert] = useState(false);

  const [threads, setThreads] = useState<ConsultationThreadItem[]>([]);
  const [threadType, setThreadType] = useState("all");
  const [threadStatus, setThreadStatus] = useState("all");
  const [loadingThreads, setLoadingThreads] = useState(false);
  const [activeThread, setActiveThread] = useState<ConsultationThreadItem | null>(null);
  const [messages, setMessages] = useState<ConsultationMessage[]>([]);
  const [replyText, setReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);

  const loadExperts = useCallback(async () => {
    setLoadingExperts(true);
    try {
      const res = await apiAdmin<{ items: AstrologerItem[] }>("/astrologers");
      setExperts(res.items);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not load astrologers");
    } finally {
      setLoadingExperts(false);
    }
  }, [onNotify]);

  const loadThreads = useCallback(async () => {
    setLoadingThreads(true);
    try {
      const params = new URLSearchParams({
        type: threadType,
        status: threadStatus,
        limit: "40",
      });
      const res = await apiAdmin<{ items: ConsultationThreadItem[] }>(
        `/consultations?${params.toString()}`,
      );
      setThreads(res.items);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not load consultations");
    } finally {
      setLoadingThreads(false);
    }
  }, [threadType, threadStatus, onNotify]);

  useEffect(() => {
    if (subTab === "experts") void loadExperts();
    else void loadThreads();
  }, [subTab, loadExperts, loadThreads]);

  const openThreadTranscript = async (thread: ConsultationThreadItem) => {
    setActiveThread(thread);
    try {
      const res = await apiAdmin<{ messages: ConsultationMessage[] }>(
        `/consultations/${thread._id}/messages`,
      );
      setMessages(res.messages);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not load chat transcript");
    }
  };

  const saveExpertForm = async () => {
    if (!editingExpert?.name?.trim() || savingExpert) return;
    setSavingExpert(true);
    try {
      const payload = {
        name: editingExpert.name.trim(),
        specialties: editingExpert.specialties?.length ? editingExpert.specialties : ["General"],
        languages: editingExpert.languages?.length ? editingExpert.languages : ["English"],
        experienceYears: Number(editingExpert.experienceYears ?? 5),
        pricePerMinute: Number(editingExpert.pricePerMinute ?? 0),
        status: editingExpert.status ?? "online",
        verified: editingExpert.verified ?? true,
      };
      if (editingExpert._id) {
        await apiAdmin(`/astrologers/${editingExpert._id}`, {
          method: "PATCH",
          body: payload,
        });
        onNotify(`Updated astrologer ${payload.name}`);
      } else {
        await apiAdmin("/astrologers", {
          method: "POST",
          body: payload,
        });
        onNotify(`Added astrologer ${payload.name}`);
      }
      setEditingExpert(null);
      await loadExperts();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not save astrologer");
    } finally {
      setSavingExpert(false);
    }
  };

  const toggleExpertStatus = async (expert: AstrologerItem, status: "online" | "busy" | "offline") => {
    try {
      await apiAdmin(`/astrologers/${expert._id}`, { method: "PATCH", body: { status } });
      onNotify(`${expert.name} marked ${status}`);
      await loadExperts();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not update status");
    }
  };

  const removeExpert = async (expert: AstrologerItem) => {
    if (!window.confirm(`Delete ${expert.name} from directory?`)) return;
    try {
      await apiAdmin(`/astrologers/${expert._id}`, { method: "DELETE" });
      onNotify(`Removed ${expert.name}`);
      await loadExperts();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const sendOperatorReply = async () => {
    if (!activeThread || !replyText.trim() || sendingReply) return;
    setSendingReply(true);
    try {
      const res = await apiAdmin<{ message: ConsultationMessage }>(
        `/consultations/${activeThread._id}/messages`,
        {
          method: "POST",
          body: {
            text: replyText.trim(),
            sender: activeThread.type === "live" ? "astrologer" : "system",
          },
        },
      );
      setMessages((prev) => [...prev, res.message]);
      setReplyText("");
      onNotify("Sent real-time message to user's socket room.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to send message");
    } finally {
      setSendingReply(false);
    }
  };

  const forceEndThread = async (threadId: string) => {
    try {
      await apiAdmin(`/consultations/${threadId}/end`, { method: "PATCH" });
      onNotify("Consultation session marked ended.");
      setActiveThread((prev) => (prev ? { ...prev, status: "ended" } : null));
      await loadThreads();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to end session");
    }
  };

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Astrologers & Live Consultations</h2>
          <p className="muted" style={{ margin: "2px 0 0" }}>
            Manage verified astrologers directory (auto-clears Redis cache) and monitor live consultation rooms.
          </p>
        </div>

        <div className="toolbar">
          <div className="tabs">
            <button
              type="button"
              className={`tab-btn ${subTab === "experts" ? "active" : ""}`}
              onClick={() => setSubTab("experts")}
            >
              Astrologers ({experts.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${subTab === "consultations" ? "active" : ""}`}
              onClick={() => setSubTab("consultations")}
            >
              Chat Monitor
            </button>
          </div>
          {subTab === "experts" && (
            <button
              type="button"
              className="btn btn-gold"
              onClick={() =>
                setEditingExpert({
                  name: "",
                  specialties: ["Career", "Love"],
                  languages: ["English", "Hindi"],
                  experienceYears: 8,
                  pricePerMinute: 0,
                  status: "online",
                  verified: true,
                })
              }
            >
              <Plus size={14} /> Add Astrologer
            </button>
          )}
        </div>
      </div>

      {subTab === "experts" ? (
        <div className="card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Astrologer</th>
                  <th>Specialties & Languages</th>
                  <th>Rating & Sessions</th>
                  <th>Presence</th>
                  <th>Verified</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loadingExperts && experts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="muted">Loading astrologers…</td>
                  </tr>
                ) : (
                  experts.map((exp) => (
                    <tr key={exp._id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{exp.name}</div>
                        <div className="muted" style={{ fontSize: 12 }}>
                          {exp.experienceYears} yrs exp · {exp.pricePerMinute === 0 ? "Free" : `₹${exp.pricePerMinute}/min`}
                        </div>
                      </td>
                      <td>
                        <div className="row-gap" style={{ gap: 4 }}>
                          {exp.specialties.map((s) => (
                            <span key={s} className="badge badge-gold">{s}</span>
                          ))}
                        </div>
                        <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>
                          {exp.languages.join(", ")}
                        </div>
                      </td>
                      <td>
                        <div className="row-gap" style={{ gap: 4 }}>
                          <Star size={13} color="var(--gold)" />
                          <span>{exp.ratingAvg ?? 5} ({exp.ratingCount ?? 0})</span>
                        </div>
                        <div className="muted" style={{ fontSize: 11.5 }}>
                          {exp.totalSessions ?? 0} chats ({exp.activeSessions ?? 0} active)
                        </div>
                      </td>
                      <td>
                        <div className="row-gap" style={{ gap: 4 }}>
                          {(["online", "busy", "offline"] as const).map((st) => (
                            <button
                              key={st}
                              type="button"
                              className={`btn btn-sm ${exp.status === st ? "btn-gold" : ""}`}
                              onClick={() => void toggleExpertStatus(exp, st)}
                            >
                              {st}
                            </button>
                          ))}
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${exp.verified ? "badge-green" : "badge-amber"}`}>
                          {exp.verified ? "Verified" : "Hidden"}
                        </span>
                      </td>
                      <td>
                        <div className="row-gap" style={{ gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => setEditingExpert({ ...exp })}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            onClick={() => void removeExpert(exp)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="stack">
          <div className="card">
            <div className="toolbar">
              <select
                className="select"
                style={{ width: 150 }}
                value={threadType}
                onChange={(e) => setThreadType(e.target.value)}
              >
                <option value="all">All Threads</option>
                <option value="live">Live Astrologer</option>
                <option value="ai">AI Pandit</option>
              </select>
              <select
                className="select"
                style={{ width: 150 }}
                value={threadStatus}
                onChange={(e) => setThreadStatus(e.target.value)}
              >
                <option value="all">All States</option>
                <option value="active">Active Only</option>
                <option value="ended">Ended</option>
              </select>
              <button type="button" className="btn" onClick={() => void loadThreads()} disabled={loadingThreads}>
                Refresh Threads
              </button>
            </div>
          </div>

          <div className="card">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Seeker</th>
                    <th>Astrologer / Guide</th>
                    <th>Messages</th>
                    <th>Status</th>
                    <th>Last Activity</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {threads.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="muted">No consultation threads found.</td>
                    </tr>
                  ) : (
                    threads.map((t) => (
                      <tr key={t._id}>
                        <td>
                          <span className={`badge ${t.type === "live" ? "badge-gold" : "badge-blue"}`}>
                            {t.type.toUpperCase()}
                          </span>
                        </td>
                        <td>
                          <div>{t.user?.name || t.user?.email || "User"}</div>
                          <div className="mono muted" style={{ fontSize: 11.5 }}>{t.user?.email}</div>
                        </td>
                        <td>{t.astrologer?.name || (t.type === "ai" ? "AI Pandit" : "—")}</td>
                        <td>{t.messageCount}</td>
                        <td>
                          <span className={`badge ${t.status === "active" ? "badge-green" : "badge-muted"}`}>
                            {t.status}
                          </span>
                        </td>
                        <td className="mono muted">
                          {t.lastMessageAt ? new Date(t.lastMessageAt).toLocaleString() : "—"}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => void openThreadTranscript(t)}
                          >
                            <MessageSquare size={13} /> Inspect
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
      )}

      {editingExpert && (
        <div className="overlay overlay-center" onClick={() => setEditingExpert(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="row-between">
              <h3 style={{ margin: 0 }}>
                {editingExpert._id ? "Edit Astrologer" : "Add Verified Astrologer"}
              </h3>
              <button type="button" className="btn btn-sm" onClick={() => setEditingExpert(null)}>
                <X size={14} />
              </button>
            </div>

            <div className="stack">
              <label className="subtle">Full Name</label>
              <input
                className="input"
                value={editingExpert.name || ""}
                onChange={(e) => setEditingExpert({ ...editingExpert, name: e.target.value })}
                placeholder="Acharya…"
              />

              <label className="subtle">Specialties</label>
              <div className="row-gap">
                {SPECIALTIES.map((spec) => {
                  const selected = editingExpert.specialties?.includes(spec);
                  return (
                    <button
                      key={spec}
                      type="button"
                      className={`btn btn-sm ${selected ? "btn-gold" : ""}`}
                      onClick={() => {
                        const prev = editingExpert.specialties ?? [];
                        const next = selected ? prev.filter((s) => s !== spec) : [...prev, spec];
                        setEditingExpert({ ...editingExpert, specialties: next });
                      }}
                    >
                      {spec}
                    </button>
                  );
                })}
              </div>

              <label className="subtle">Languages</label>
              <div className="row-gap">
                {LANGUAGES.map((lang) => {
                  const selected = editingExpert.languages?.includes(lang);
                  return (
                    <button
                      key={lang}
                      type="button"
                      className={`btn btn-sm ${selected ? "btn-gold" : ""}`}
                      onClick={() => {
                        const prev = editingExpert.languages ?? [];
                        const next = selected ? prev.filter((l) => l !== lang) : [...prev, lang];
                        setEditingExpert({ ...editingExpert, languages: next });
                      }}
                    >
                      {lang}
                    </button>
                  );
                })}
              </div>

              <div className="grid-2">
                <div>
                  <label className="subtle">Experience (Years)</label>
                  <input
                    className="input"
                    type="number"
                    value={editingExpert.experienceYears ?? 5}
                    onChange={(e) =>
                      setEditingExpert({ ...editingExpert, experienceYears: Number(e.target.value) })
                    }
                  />
                </div>
                <div>
                  <label className="subtle">Status</label>
                  <select
                    className="select"
                    value={editingExpert.status || "online"}
                    onChange={(e) =>
                      setEditingExpert({
                        ...editingExpert,
                        status: e.target.value as AstrologerItem["status"],
                      })
                    }
                  >
                    <option value="online">Online</option>
                    <option value="busy">Busy</option>
                    <option value="offline">Offline</option>
                  </select>
                </div>
              </div>

              <label className="row-gap" style={{ marginTop: 4 }}>
                <input
                  type="checkbox"
                  checked={editingExpert.verified !== false}
                  onChange={(e) =>
                    setEditingExpert({ ...editingExpert, verified: e.target.checked })
                  }
                />
                <span>Verified (Visible to mobile app users)</span>
              </label>

              <div className="row-between" style={{ marginTop: 8 }}>
                <button type="button" className="btn" onClick={() => setEditingExpert(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-gold"
                  disabled={savingExpert}
                  onClick={() => void saveExpertForm()}
                >
                  {savingExpert ? "Saving…" : "Save Astrologer"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeThread && (
        <div className="overlay" onClick={() => setActiveThread(null)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <div className="row-between">
              <div>
                <div className="card-eyebrow">{activeThread.type.toUpperCase()} CONSULTATION</div>
                <h3 style={{ margin: "4px 0 0" }}>
                  {activeThread.user?.email || "User"} ↔{" "}
                  {activeThread.astrologer?.name || "AI Pandit"}
                </h3>
              </div>
              <div className="row-gap">
                {activeThread.status === "active" && (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => void forceEndThread(activeThread._id)}
                  >
                    End Session
                  </button>
                )}
                <button type="button" className="btn btn-sm" onClick={() => setActiveThread(null)}>
                  <X size={14} /> Close
                </button>
              </div>
            </div>

            <div
              className="stack"
              style={{
                flex: 1,
                overflowY: "auto",
                background: "var(--surface-elevated)",
                borderRadius: 14,
                padding: 14,
                border: "1px solid var(--border)",
              }}
            >
              {messages.map((m) => (
                <div
                  key={m._id}
                  style={{
                    alignSelf: m.sender === "user" ? "flex-start" : "flex-end",
                    maxWidth: "85%",
                    background:
                      m.sender === "user"
                        ? "rgba(255,255,255,0.06)"
                        : "rgba(232, 182, 76, 0.14)",
                    border: "1px solid var(--border)",
                    borderRadius: 12,
                    padding: "9px 12px",
                  }}
                >
                  <div className="row-between" style={{ gap: 10, marginBottom: 4 }}>
                    <span className="card-eyebrow" style={{ fontSize: 10 }}>
                      {m.sender}
                    </span>
                    <span className="mono muted" style={{ fontSize: 10.5 }}>
                      {new Date(m.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                  <div style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>{m.text}</div>
                </div>
              ))}
            </div>

            {activeThread.status === "active" && (
              <div className="toolbar">
                <input
                  className="input"
                  style={{ flex: 1 }}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Send live astrologer / operator guidance…"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void sendOperatorReply();
                  }}
                />
                <button
                  type="button"
                  className="btn btn-gold"
                  disabled={sendingReply || !replyText.trim()}
                  onClick={() => void sendOperatorReply()}
                >
                  <Send size={14} /> Send Live
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

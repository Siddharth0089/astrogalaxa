import { useCallback, useEffect, useState } from "react";
import { Sparkles, Sun, X } from "lucide-react";
import { apiAdmin } from "../api/client";
import { HorizontalBars } from "../components/Charts";
import type { HoroscopeAdminItem, TarotCardAdminItem } from "../types";

function todayDateIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function ContentView({ onNotify }: { onNotify: (msg: string) => void }) {
  const [subTab, setSubTab] = useState<"horoscopes" | "tarot">("horoscopes");

  const [date, setDate] = useState(todayDateIso);
  const [horoscopes, setHoroscopes] = useState<HoroscopeAdminItem[]>([]);
  const [editingHoro, setEditingHoro] = useState<HoroscopeAdminItem | null>(null);
  const [savingHoro, setSavingHoro] = useState(false);

  const [cards, setCards] = useState<TarotCardAdminItem[]>([]);
  const [cardSearch, setCardSearch] = useState("");
  const [editingCard, setEditingCard] = useState<TarotCardAdminItem | null>(null);
  const [tarotStats, setTarotStats] = useState<{
    byMode: { mode: string; count: number }[];
    byTopic: { topic: string; count: number }[];
  } | null>(null);

  const loadHoroscopes = useCallback(async () => {
    try {
      const res = await apiAdmin<{ date: string; items: HoroscopeAdminItem[] }>(
        `/content/horoscopes?date=${encodeURIComponent(date)}`,
      );
      setHoroscopes(res.items);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not load horoscopes");
    }
  }, [date, onNotify]);

  const loadTarot = useCallback(async () => {
    try {
      const [deckRes, statsRes] = await Promise.all([
        apiAdmin<{ cards: TarotCardAdminItem[] }>("/content/tarot/cards"),
        apiAdmin<{
          byMode: { mode: string; count: number }[];
          byTopic: { topic: string; count: number }[];
        }>("/content/tarot/stats"),
      ]);
      setCards(deckRes.cards);
      setTarotStats(statsRes);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not load Tarot data");
    }
  }, [onNotify]);

  useEffect(() => {
    if (subTab === "horoscopes") void loadHoroscopes();
    else void loadTarot();
  }, [subTab, loadHoroscopes, loadTarot]);

  const saveHoroscope = async () => {
    if (!editingHoro || savingHoro) return;
    setSavingHoro(true);
    try {
      await apiAdmin("/content/horoscopes", {
        method: "PUT",
        body: {
          sign: editingHoro.sign,
          date,
          text: editingHoro.text,
          advice: editingHoro.advice,
          luckyColor: editingHoro.luckyColor,
          luckyNumber: Number(editingHoro.luckyNumber) || 1,
        },
      });
      onNotify(`Saved custom horoscope for ${editingHoro.sign} (${date})`);
      setEditingHoro(null);
      await loadHoroscopes();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to save horoscope");
    } finally {
      setSavingHoro(false);
    }
  };

  const seedHoroscopesForDate = async () => {
    try {
      const res = await apiAdmin<{ upsertedCount: number }>("/content/horoscopes/seed-date", {
        method: "POST",
        body: { date },
      });
      onNotify(`Seeded ${res.upsertedCount} missing zodiac entries for ${date}`);
      await loadHoroscopes();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Seed failed");
    }
  };

  const syncTarotDeck = async () => {
    try {
      const res = await apiAdmin<{ upsertedCount: number; totalDeckTarget: number }>(
        "/content/tarot/seed",
        { method: "POST" },
      );
      onNotify(`Synced ${res.totalDeckTarget}-card Tarot deck (${res.upsertedCount} inserted).`);
      await loadTarot();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Tarot sync failed");
    }
  };

  const saveTarotCard = async () => {
    if (!editingCard) return;
    try {
      await apiAdmin(`/content/tarot/cards/${editingCard._id}`, {
        method: "PATCH",
        body: {
          name: editingCard.name,
          keywords: editingCard.keywords,
          meanings: editingCard.meanings,
        },
      });
      onNotify(`Updated Tarot card ${editingCard.name}`);
      setEditingCard(null);
      await loadTarot();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to update Tarot card");
    }
  };

  const filteredCards = cards.filter((c) => {
    const q = cardSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.suit.toLowerCase().includes(q) ||
      c.keywords.some((k) => k.toLowerCase().includes(q))
    );
  });

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Astrology & Tarot Content CMS</h2>
          <p className="muted" style={{ margin: "2px 0 0" }}>
            Author daily Rashifal overrides across all 12 signs or curate the 78-card Tarot deck meanings.
          </p>
        </div>

        <div className="tabs">
          <button
            type="button"
            className={`tab-btn ${subTab === "horoscopes" ? "active" : ""}`}
            onClick={() => setSubTab("horoscopes")}
          >
            <Sun size={13} style={{ verticalAlign: "middle", marginRight: 5 }} />
            Daily Horoscopes
          </button>
          <button
            type="button"
            className={`tab-btn ${subTab === "tarot" ? "active" : ""}`}
            onClick={() => setSubTab("tarot")}
          >
            <Sparkles size={13} style={{ verticalAlign: "middle", marginRight: 5 }} />
            Tarot Deck ({cards.length})
          </button>
        </div>
      </div>

      {subTab === "horoscopes" ? (
        <div className="stack">
          <div className="card">
            <div className="row-between">
              <div className="toolbar">
                <label className="subtle">Target Date:</label>
                <input
                  className="input"
                  style={{ width: 170 }}
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
              <button type="button" className="btn btn-gold" onClick={() => void seedHoroscopesForDate()}>
                Fill Missing Signs for {date}
              </button>
            </div>
          </div>

          <div className="grid-3">
            {horoscopes.map((item) => (
              <div key={item.sign} className="card stack">
                <div className="row-between">
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 16 }}>
                      {item.sign} <span className="muted">({item.vedicName})</span>
                    </div>
                  </div>
                  <span className={`badge ${item.isCustomSaved ? "badge-green" : "badge-muted"}`}>
                    {item.source}
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: 13 }}>{item.text}</p>
                <div className="muted" style={{ fontSize: 12 }}>
                  Advice: {item.advice}
                </div>
                <div className="row-between" style={{ marginTop: "auto", paddingTop: 6 }}>
                  <span className="mono muted" style={{ fontSize: 11.5 }}>
                    Color: {item.luckyColor} · #{item.luckyNumber}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setEditingHoro({ ...item })}
                  >
                    Edit
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="stack">
          {tarotStats && (
            <div className="grid-2">
              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">Tarot Readings by Spread Mode</h3>
                </div>
                <HorizontalBars
                  items={tarotStats.byMode.map((m) => ({ label: m.mode, value: m.count }))}
                />
              </div>
              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">Tarot Readings by Topic</h3>
                </div>
                <HorizontalBars
                  items={tarotStats.byTopic.map((t) => ({ label: t.topic, value: t.count }))}
                  color="var(--blue)"
                />
              </div>
            </div>
          )}

          <div className="card">
            <div className="row-between">
              <input
                className="input"
                style={{ width: 290 }}
                placeholder="Filter by card name, suit, or keyword…"
                value={cardSearch}
                onChange={(e) => setCardSearch(e.target.value)}
              />
              <button type="button" className="btn btn-gold" onClick={() => void syncTarotDeck()}>
                Sync / Seed 78-Card Deck
              </button>
            </div>
          </div>

          <div className="card">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Card</th>
                    <th>Suit</th>
                    <th>Keywords</th>
                    <th>Yes / No</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCards.map((c) => (
                    <tr key={c._id}>
                      <td className="mono muted">{c.number}</td>
                      <td style={{ fontWeight: 600 }}>{c.name}</td>
                      <td>
                        <span className="badge badge-muted">{c.suit}</span>
                      </td>
                      <td className="muted">{c.keywords.join(", ")}</td>
                      <td>
                        <span className="badge badge-gold">{c.meanings?.yesNo || "Maybe"}</span>
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setEditingCard({ ...c, meanings: { ...c.meanings } })}
                        >
                          Edit Meanings
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {editingHoro && (
        <div className="overlay overlay-center" onClick={() => setEditingHoro(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="row-between">
              <h3 style={{ margin: 0 }}>
                Edit {editingHoro.sign} ({date})
              </h3>
              <button type="button" className="btn btn-sm" onClick={() => setEditingHoro(null)}>
                <X size={14} />
              </button>
            </div>

            <div className="stack">
              <label className="subtle">Daily Prediction Text</label>
              <textarea
                className="textarea"
                value={editingHoro.text}
                onChange={(e) => setEditingHoro({ ...editingHoro, text: e.target.value })}
              />

              <label className="subtle">Actionable Advice</label>
              <textarea
                className="textarea"
                style={{ minHeight: 68 }}
                value={editingHoro.advice}
                onChange={(e) => setEditingHoro({ ...editingHoro, advice: e.target.value })}
              />

              <div className="grid-2">
                <div>
                  <label className="subtle">Lucky Color</label>
                  <input
                    className="input"
                    value={editingHoro.luckyColor}
                    onChange={(e) => setEditingHoro({ ...editingHoro, luckyColor: e.target.value })}
                  />
                </div>
                <div>
                  <label className="subtle">Lucky Number</label>
                  <input
                    className="input"
                    type="number"
                    value={editingHoro.luckyNumber}
                    onChange={(e) =>
                      setEditingHoro({ ...editingHoro, luckyNumber: Number(e.target.value) })
                    }
                  />
                </div>
              </div>

              <div className="row-between" style={{ marginTop: 8 }}>
                <button type="button" className="btn" onClick={() => setEditingHoro(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-gold"
                  disabled={savingHoro}
                  onClick={() => void saveHoroscope()}
                >
                  {savingHoro ? "Publishing…" : "Publish Override"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {editingCard && (
        <div className="overlay overlay-center" onClick={() => setEditingCard(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="row-between">
              <h3 style={{ margin: 0 }}>Edit Tarot Card: {editingCard.name}</h3>
              <button type="button" className="btn btn-sm" onClick={() => setEditingCard(null)}>
                <X size={14} />
              </button>
            </div>

            <div className="stack">
              <label className="subtle">Keywords (comma separated)</label>
              <input
                className="input"
                value={editingCard.keywords.join(", ")}
                onChange={(e) =>
                  setEditingCard({
                    ...editingCard,
                    keywords: e.target.value
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
              />

              <label className="subtle">Upright Meaning</label>
              <textarea
                className="textarea"
                style={{ minHeight: 72 }}
                value={editingCard.meanings.upright}
                onChange={(e) =>
                  setEditingCard({
                    ...editingCard,
                    meanings: { ...editingCard.meanings, upright: e.target.value },
                  })
                }
              />

              <label className="subtle">Reversed Meaning</label>
              <textarea
                className="textarea"
                style={{ minHeight: 72 }}
                value={editingCard.meanings.reversed}
                onChange={(e) =>
                  setEditingCard({
                    ...editingCard,
                    meanings: { ...editingCard.meanings, reversed: e.target.value },
                  })
                }
              />

              <div className="row-between" style={{ marginTop: 8 }}>
                <button type="button" className="btn" onClick={() => setEditingCard(null)}>
                  Cancel
                </button>
                <button type="button" className="btn btn-gold" onClick={() => void saveTarotCard()}>
                  Save Card
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

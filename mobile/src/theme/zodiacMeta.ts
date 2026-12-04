import { PanchangData, ZODIAC_SYMBOLS } from "../types";

export type ZodiacMeta = {
  id: string;
  name: string;
  glyph: string;
  element: "Fire" | "Earth" | "Air" | "Water";
  ruler: string;
  dates: string;
};

export const ZODIAC_CATALOG: ZodiacMeta[] = [
  { id: "Aries", name: "Aries", glyph: ZODIAC_SYMBOLS.Aries, element: "Fire", ruler: "Mars", dates: "Mar 21 – Apr 19" },
  { id: "Taurus", name: "Taurus", glyph: ZODIAC_SYMBOLS.Taurus, element: "Earth", ruler: "Venus", dates: "Apr 20 – May 20" },
  { id: "Gemini", name: "Gemini", glyph: ZODIAC_SYMBOLS.Gemini, element: "Air", ruler: "Mercury", dates: "May 21 – Jun 20" },
  { id: "Cancer", name: "Cancer", glyph: ZODIAC_SYMBOLS.Cancer, element: "Water", ruler: "Moon", dates: "Jun 21 – Jul 22" },
  { id: "Leo", name: "Leo", glyph: ZODIAC_SYMBOLS.Leo, element: "Fire", ruler: "Sun", dates: "Jul 23 – Aug 22" },
  { id: "Virgo", name: "Virgo", glyph: ZODIAC_SYMBOLS.Virgo, element: "Earth", ruler: "Mercury", dates: "Aug 23 – Sep 22" },
  { id: "Libra", name: "Libra", glyph: ZODIAC_SYMBOLS.Libra, element: "Air", ruler: "Venus", dates: "Sep 23 – Oct 22" },
  { id: "Scorpio", name: "Scorpio", glyph: ZODIAC_SYMBOLS.Scorpio, element: "Water", ruler: "Mars", dates: "Oct 23 – Nov 21" },
  { id: "Sagittarius", name: "Sagittarius", glyph: ZODIAC_SYMBOLS.Sagittarius, element: "Fire", ruler: "Jupiter", dates: "Nov 22 – Dec 21" },
  { id: "Capricorn", name: "Capricorn", glyph: ZODIAC_SYMBOLS.Capricorn, element: "Earth", ruler: "Saturn", dates: "Dec 22 – Jan 19" },
  { id: "Aquarius", name: "Aquarius", glyph: ZODIAC_SYMBOLS.Aquarius, element: "Air", ruler: "Saturn", dates: "Jan 20 – Feb 18" },
  { id: "Pisces", name: "Pisces", glyph: ZODIAC_SYMBOLS.Pisces, element: "Water", ruler: "Jupiter", dates: "Feb 19 – Mar 20" },
];

export function getZodiacMeta(signName?: string | null): ZodiacMeta {
  const normalized = (signName || "").trim().toLowerCase();
  return (
    ZODIAC_CATALOG.find((z) => z.name.toLowerCase() === normalized) ||
    ZODIAC_CATALOG[0]
  );
}

export function getDailyEnergyScores(
  signName?: string | null,
  dateKey?: string,
): { love: number; career: number; intuition: number; vitality: number } {
  const key = `${(signName || "Aries").toLowerCase()}:${dateKey || new Date().toISOString().slice(0, 10)}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const pick = (shift: number) => 64 + (((hash >>> shift) & 0xff) % 32);
  return {
    love: pick(0),
    career: pick(8),
    intuition: pick(16),
    vitality: pick(24),
  };
}

const TITHI_NAMES = [
  "Pratipada",
  "Dwitiya",
  "Tritiya",
  "Chaturthi",
  "Panchami",
  "Shashthi",
  "Saptami",
  "Ashtami",
  "Navami",
  "Dashami",
  "Ekadashi",
  "Dwadashi",
  "Trayodashi",
  "Chaturdashi",
  "Purnima",
  "Amavasya",
];

export function getLunarPhaseInfo(panchang?: PanchangData | null): {
  illuminationPct: number;
  phaseLabel: string;
  isWaxing: boolean;
} {
  if (!panchang) {
    return { illuminationPct: 48, phaseLabel: "Waxing Moon", isWaxing: true };
  }
  const paksha = (panchang.paksha || "").toLowerCase();
  const isWaxing = !paksha.includes("krishna");
  const tithiLower = (panchang.tithi || "").toLowerCase();

  let dayInPaksha = 7;
  if (tithiLower.includes("purnima")) dayInPaksha = 15;
  else if (tithiLower.includes("amavasya")) dayInPaksha = 15;
  else {
    const idx = TITHI_NAMES.findIndex((n) => tithiLower.includes(n.toLowerCase()));
    if (idx >= 0) dayInPaksha = idx + 1;
  }

  let pct: number;
  if (tithiLower.includes("purnima")) {
    pct = 100;
  } else if (tithiLower.includes("amavasya")) {
    pct = 2;
  } else if (isWaxing) {
    pct = Math.round((dayInPaksha / 15) * 96);
  } else {
    pct = Math.max(4, Math.round(((15 - dayInPaksha) / 15) * 96));
  }

  const phaseLabel = tithiLower.includes("purnima")
    ? "Full Moon"
    : tithiLower.includes("amavasya")
      ? "New Moon"
      : isWaxing
        ? pct < 45
          ? "Waxing Crescent"
          : pct < 60
            ? "First Quarter"
            : "Waxing Gibbous"
        : pct > 60
          ? "Waning Gibbous"
          : pct > 40
            ? "Last Quarter"
            : "Waning Crescent";

  return { illuminationPct: pct, phaseLabel, isWaxing };
}

export type QuickSignSynastryResult = {
  signA: ZodiacMeta;
  signB: ZodiacMeta;
  score: number;
  badge: string;
  summary: string;
  emotional: number;
  communication: number;
  chemistry: number;
  longTerm: number;
};

const ELEMENT_SYNASTRY: Record<
  string,
  { score: number; badge: string; summary: string }
> = {
  "Water-Water": {
    score: 94,
    badge: "Soulful Water Harmony",
    summary:
      "An intuitive, deeply affectionate bond where feelings are understood gently without needing many words.",
  },
  "Fire-Fire": {
    score: 89,
    badge: "Radiant Fire Spark",
    summary:
      "Vibrant passion and fearless optimism—you energize and inspire each other toward bold horizons.",
  },
  "Earth-Earth": {
    score: 91,
    badge: "Enduring Earth Foundation",
    summary:
      "Steady devotion, practical loyalty, and a calm shared rhythm that builds lasting peace together.",
  },
  "Air-Air": {
    score: 88,
    badge: "Electric Air Synergy",
    summary:
      "Endless curiosity, lively dialogue, and effortless mental harmony keep this connection inspiring.",
  },
  "Earth-Water": {
    score: 92,
    badge: "Nurturing Earth & Water",
    summary:
      "Emotional depth meets grounded care—a naturally supportive, patient, and deeply loyal connection.",
  },
  "Air-Fire": {
    score: 90,
    badge: "Dynamic Fire & Air",
    summary:
      "Air fans Fire's creative spark, generating joyful momentum, warmth, and shared spontaneity.",
  },
  "Fire-Water": {
    score: 74,
    badge: "Magnetic Contrast",
    summary:
      "Intense attraction that flourishes when impulsive passion is balanced with tender patience.",
  },
  "Air-Earth": {
    score: 76,
    badge: "Mindful Balance",
    summary:
      "Different tempos that complement each other well when grounded routines welcome fresh ideas.",
  },
  "Air-Water": {
    score: 79,
    badge: "Poetic Intuition",
    summary:
      "A thoughtful blend of mind and heart—calm, honest dialogue turns sensitivity into strength.",
  },
  "Earth-Fire": {
    score: 78,
    badge: "Grounded Ambition",
    summary:
      "Bold vision paired with steady follow-through; mutual respect makes this pairing resilient.",
  },
};

export function computeQuickSignSynastry(
  signNameA: string,
  signNameB: string,
): QuickSignSynastryResult {
  const signA = getZodiacMeta(signNameA);
  const signB = getZodiacMeta(signNameB);
  const pair = [signA.element, signB.element].sort().join("-");
  const info = ELEMENT_SYNASTRY[pair] || {
    score: 84,
    badge: "Celestial Alignment",
    summary: "A complementary zodiac pairing centered on curiosity and shared growth.",
  };
  const seed = (signA.name.length * 7 + signB.name.length * 5) % 9;
  return {
    signA,
    signB,
    score: info.score,
    badge: info.badge,
    summary: info.summary,
    emotional: Math.min(98, info.score + (seed % 5) - 2),
    communication: Math.min(98, info.score - (seed % 6) + 3),
    chemistry: Math.min(98, info.score + (seed % 7) - 1),
    longTerm: Math.min(98, info.score - (seed % 4) + 1),
  };
}

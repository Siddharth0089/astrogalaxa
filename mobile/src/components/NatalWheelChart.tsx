import React, { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Svg, {
  Circle,
  Line,
  Text as SvgText,
} from "react-native-svg";
import { ChartVariant } from "./LagnaChart";
import { C } from "../theme/colors";
import { HOUSE_MEANINGS, PLANET_MEANINGS } from "../theme/astroGuide";
import { getPrototypeCopy } from "../theme/i18n";
import { ZODIAC_CATALOG } from "../theme/zodiacMeta";
import { KundliData, Language } from "../types";

const SIGN_ORDER = ZODIAC_CATALOG.map((z) => z.name);

const PLANET_COLORS: Record<string, string> = {
  Sun: "#E6C27A",
  Moon: "#E2E8F0",
  Mars: "#FB7185",
  Mercury: "#7FE0A8",
  Jupiter: "#FBBF24",
  Venus: "#F472B6",
  Saturn: "#A78BFA",
  Rahu: "#38BDF8",
  Ketu: "#94A3B8",
};

type WheelAspect = {
  from: string;
  to: string;
  type: "Conjunction" | "Sextile" | "Square" | "Trine" | "Opposition";
  category: "harmonious" | "challenging";
  color: string;
  orb: string;
};

type AspectFilter = "all" | "harmonious" | "challenging";

function computePolar(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

export function NatalWheelChart({
  data,
  chartType = "lagna",
  language = "English",
  selectedPlanetId,
  onSelectPlanet,
}: {
  data: KundliData;
  chartType?: ChartVariant;
  language?: Language;
  selectedPlanetId: string;
  onSelectPlanet: (planetId: string) => void;
}) {
  const pc = getPrototypeCopy(language).kundli;
  const [aspectFilter, setAspectFilter] = useState<AspectFilter>("all");
  const [wheelSize, setWheelSize] = useState(300);

  const chartPlanets = useMemo(() => {
    if (chartType === "d9" && data.d9?.planets?.length) {
      return data.d9.planets.map((p, idx) => {
        const sIdx = Math.max(0, SIGN_ORDER.indexOf(p.sign));
        const angle = sIdx * 30 + ((idx * 5 + 10) % 24);
        return {
          id: p.id,
          sign: p.sign,
          house: p.house,
          degree: undefined as number | undefined,
          retrograde: Boolean(p.retrograde),
          dignity: undefined as string | undefined,
          angle,
        };
      });
    }
    if (chartType === "d10" && data.d10?.planets?.length) {
      return data.d10.planets.map((p, idx) => {
        const sIdx = Math.max(0, SIGN_ORDER.indexOf(p.sign));
        const angle = sIdx * 30 + ((idx * 5 + 10) % 24);
        return {
          id: p.id,
          sign: p.sign,
          house: p.house,
          degree: undefined as number | undefined,
          retrograde: Boolean(p.retrograde),
          dignity: undefined as string | undefined,
          angle,
        };
      });
    }
    return data.planets.map((p) => {
      const sIdx = Math.max(0, SIGN_ORDER.indexOf(p.sign));
      const degWithinSign =
        typeof p.degree === "number" && Number.isFinite(p.degree)
          ? p.degree % 30
          : 15;
      return {
        id: p.id,
        sign: p.sign,
        house: p.house,
        degree: p.degree,
        retrograde: Boolean(p.retrograde),
        dignity: p.dignity,
        angle: sIdx * 30 + degWithinSign,
      };
    });
  }, [data, chartType]);

  // Separate nearby planets radially if within 13° so nodes stay crisp
  const planetNodes = useMemo(() => {
    const sorted = [...chartPlanets].sort((a, b) => a.angle - b.angle);
    const radiusById = new Map<string, number>();
    for (let i = 0; i < sorted.length; i++) {
      const prev = i > 0 ? sorted[i - 1] : null;
      const crowded = prev && Math.abs(sorted[i].angle - prev.angle) < 14;
      radiusById.set(sorted[i].id, crowded && radiusById.get(prev.id) === 88 ? 76 : 88);
    }
    return chartPlanets.map((p) => {
      const r = radiusById.get(p.id) ?? 88;
      const pos = computePolar(150, 150, r, p.angle);
      const innerPos = computePolar(150, 150, 61, p.angle);
      return { ...p, x: pos.x, y: pos.y, innerX: innerPos.x, innerY: innerPos.y };
    });
  }, [chartPlanets]);

  const aspects = useMemo<WheelAspect[]>(() => {
    const list: WheelAspect[] = [];
    for (let i = 0; i < chartPlanets.length; i++) {
      for (let j = i + 1; j < chartPlanets.length; j++) {
        const a = chartPlanets[i];
        const b = chartPlanets[j];
        let diff = Math.abs(a.angle - b.angle) % 360;
        if (diff > 180) diff = 360 - diff;

        if (diff <= 8) {
          list.push({
            from: a.id,
            to: b.id,
            type: "Conjunction",
            category: "harmonious",
            color: C.gold,
            orb: `${diff.toFixed(1)}°`,
          });
        } else if (Math.abs(diff - 60) <= 6) {
          list.push({
            from: a.id,
            to: b.id,
            type: "Sextile",
            category: "harmonious",
            color: "#38BDF8",
            orb: `${Math.abs(diff - 60).toFixed(1)}°`,
          });
        } else if (Math.abs(diff - 90) <= 7) {
          list.push({
            from: a.id,
            to: b.id,
            type: "Square",
            category: "challenging",
            color: "#F472B6",
            orb: `${Math.abs(diff - 90).toFixed(1)}°`,
          });
        } else if (Math.abs(diff - 120) <= 7) {
          list.push({
            from: a.id,
            to: b.id,
            type: "Trine",
            category: "harmonious",
            color: "#38BDF8",
            orb: `${Math.abs(diff - 120).toFixed(1)}°`,
          });
        } else if (Math.abs(diff - 180) <= 8) {
          list.push({
            from: a.id,
            to: b.id,
            type: "Opposition",
            category: "challenging",
            color: "#F59E0B",
            orb: `${Math.abs(diff - 180).toFixed(1)}°`,
          });
        }
      }
    }
    return list;
  }, [chartPlanets]);

  const visibleAspects = aspects.filter(
    (a) => aspectFilter === "all" || a.category === aspectFilter,
  );
  const selectedPlanet =
    planetNodes.find((p) => p.id === selectedPlanetId) || planetNodes[0];
  const nodeById = new Map(planetNodes.map((n) => [n.id, n]));
  const selectedGuide = selectedPlanet ? PLANET_MEANINGS[selectedPlanet.id] : null;
  const selectedHouseGuide =
    selectedPlanet?.house ? HOUSE_MEANINGS[selectedPlanet.house] : null;

  return (
    <View style={{ gap: 12 }}>
      <View
        style={{
          borderRadius: 22,
          borderWidth: 1,
          borderColor: C.border,
          backgroundColor: C.glass,
          padding: 14,
          alignItems: "center",
          gap: 10,
        }}
      >
        <View
          onLayout={(e) => {
            const next = Math.min(310, Math.floor(e.nativeEvent.layout.width));
            if (next > 140 && next !== wheelSize) setWheelSize(next);
          }}
          style={{
            width: "100%",
            maxWidth: 310,
            aspectRatio: 1,
            position: "relative",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Svg width={wheelSize} height={wheelSize} viewBox="0 0 300 300">
            <Circle
              cx={150}
              cy={150}
              r={138}
              fill="rgba(11, 13, 23, 0.78)"
              stroke="#E6C27A"
              strokeOpacity={0.38}
              strokeWidth={1.2}
            />
            <Circle
              cx={150}
              cy={150}
              r={112}
              fill="none"
              stroke="#E6C27A"
              strokeOpacity={0.28}
              strokeWidth={1}
            />
            <Circle
              cx={150}
              cy={150}
              r={62}
              fill="rgba(19, 22, 41, 0.72)"
              stroke={C.lavender}
              strokeOpacity={0.32}
              strokeWidth={1}
            />

            {ZODIAC_CATALOG.map((z, idx) => {
              const angle = idx * 30;
              const pOuter = computePolar(150, 150, 138, angle);
              const pZodiac = computePolar(150, 150, 112, angle);
              const pInner = computePolar(150, 150, 62, angle);
              const labelPos = computePolar(150, 150, 125, angle + 15);
              return (
                <React.Fragment key={z.id}>
                  <Line
                    x1={pOuter.x}
                    y1={pOuter.y}
                    x2={pZodiac.x}
                    y2={pZodiac.y}
                    stroke="#E6C27A"
                    strokeOpacity={0.28}
                    strokeWidth={0.8}
                  />
                  <Line
                    x1={pZodiac.x}
                    y1={pZodiac.y}
                    x2={pInner.x}
                    y2={pInner.y}
                    stroke={C.lavender}
                    strokeOpacity={0.16}
                    strokeWidth={0.7}
                  />
                  <SvgText
                    x={labelPos.x}
                    y={labelPos.y + 4}
                    fill="#E6C27A"
                    fillOpacity={0.82}
                    fontSize={11}
                    textAnchor="middle"
                  >
                    {z.glyph}
                  </SvgText>
                </React.Fragment>
              );
            })}

            {visibleAspects.map((asp) => {
              const fromNode = nodeById.get(asp.from);
              const toNode = nodeById.get(asp.to);
              if (!fromNode || !toNode) return null;
              const highlighted =
                selectedPlanet &&
                (asp.from === selectedPlanet.id || asp.to === selectedPlanet.id);
              return (
                <Line
                  key={`${asp.from}-${asp.to}-${asp.type}`}
                  x1={fromNode.innerX}
                  y1={fromNode.innerY}
                  x2={toNode.innerX}
                  y2={toNode.innerY}
                  stroke={asp.color}
                  strokeWidth={highlighted ? 1.8 : 0.9}
                  strokeOpacity={highlighted ? 0.92 : 0.3}
                  strokeDasharray={asp.category === "challenging" ? "3 3" : undefined}
                />
              );
            })}

            {planetNodes.map((node) => {
              const isSelected = selectedPlanet?.id === node.id;
              const pColor = PLANET_COLORS[node.id] || "#F8FAFC";
              const sym = PLANET_MEANINGS[node.id]?.symbol || node.id.slice(0, 2);
              return (
                <React.Fragment key={node.id}>
                  <Circle
                    cx={node.x}
                    cy={node.y}
                    r={isSelected ? 13 : 10}
                    fill={
                      isSelected
                        ? "rgba(230, 194, 122, 0.24)"
                        : "rgba(11, 13, 23, 0.92)"
                    }
                    stroke={isSelected ? "#E6C27A" : pColor}
                    strokeWidth={isSelected ? 1.8 : 1.1}
                  />
                  <SvgText
                    x={node.x}
                    y={node.y + 3.5}
                    fill={pColor}
                    fontSize={isSelected ? 10.5 : 9.5}
                    fontWeight="700"
                    textAnchor="middle"
                  >
                    {sym}
                  </SvgText>
                </React.Fragment>
              );
            })}
          </Svg>

          {/* Accessible Hit-Targets for Reliable Tap Across Mobile & Web */}
          {planetNodes.map((node) => {
            const leftPx = (node.x / 300) * wheelSize - 15;
            const topPx = (node.y / 300) * wheelSize - 15;
            return (
              <Pressable
                key={`hit-${node.id}`}
                accessibilityRole="button"
                accessibilityLabel={`${node.id} in ${node.sign}`}
                onPress={() => onSelectPlanet(node.id)}
                style={{
                  position: "absolute",
                  left: leftPx,
                  top: topPx,
                  width: 30,
                  height: 30,
                  borderRadius: 15,
                }}
              />
            );
          })}
        </View>

        <Text style={{ color: C.muted, fontSize: 11, textAlign: "center" }}>
          {pc.wheelHint}
        </Text>

        {/* Aspect Filter Pills */}
        <View
          style={{
            flexDirection: "row",
            justifyContent: "center",
            gap: 6,
            flexWrap: "wrap",
          }}
        >
          {(
            [
              { id: "all" as const, label: pc.allAspects, color: C.gold },
              { id: "harmonious" as const, label: pc.harmonious, color: "#38BDF8" },
              { id: "challenging" as const, label: pc.challenging, color: "#F472B6" },
            ] as const
          ).map((f) => {
            const active = aspectFilter === f.id;
            return (
              <Pressable
                key={f.id}
                onPress={() => setAspectFilter(f.id)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: active ? f.color : C.border,
                  backgroundColor: active
                    ? "rgba(255, 255, 255, 0.08)"
                    : "rgba(255, 255, 255, 0.03)",
                }}
              >
                <Text
                  style={{
                    color: active ? f.color : C.secondary,
                    fontSize: 11,
                    fontWeight: active ? "700" : "500",
                  }}
                >
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Selected Planet Detail Card */}
      {selectedPlanet && (
        <View
          style={{
            borderRadius: 20,
            borderWidth: 1,
            borderColor: C.borderGold,
            backgroundColor: C.glassGold,
            padding: 16,
            gap: 8,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View
              style={{
                width: 40,
                height: 40,
                borderRadius: 14,
                backgroundColor: "rgba(11, 13, 23, 0.85)",
                borderWidth: 1,
                borderColor: C.borderGold,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text
                style={{
                  color: PLANET_COLORS[selectedPlanet.id] || C.gold,
                  fontSize: 16,
                  fontWeight: "700",
                }}
              >
                {selectedGuide?.symbol || selectedPlanet.id.slice(0, 2)}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  color: C.text,
                  fontSize: 17,
                  fontFamily: "CormorantGaramond_700Bold",
                }}
              >
                {selectedPlanet.id} in {selectedPlanet.sign}
                {selectedPlanet.retrograde ? " (R)" : ""}
              </Text>
              <Text style={{ color: C.gold, fontSize: 11.5, fontWeight: "600" }}>
                {selectedPlanet.degree !== undefined
                  ? `${Math.floor(selectedPlanet.degree)}° · `
                  : ""}
                {selectedPlanet.house ? `House ${selectedPlanet.house}` : "Whole-Sign"}
                {selectedPlanet.dignity && selectedPlanet.dignity !== "Neutral"
                  ? ` · ${selectedPlanet.dignity}`
                  : ""}
              </Text>
            </View>
          </View>
          {selectedGuide && (
            <Text style={{ color: "#EAE3D2", fontSize: 12.5, lineHeight: 19 }}>
              {selectedGuide.role}
            </Text>
          )}
          {selectedHouseGuide && (
            <Text style={{ color: C.secondary, fontSize: 12, lineHeight: 18 }}>
              <Text style={{ color: "#F6E7B8", fontWeight: "700" }}>
                {selectedHouseGuide.title}:{" "}
              </Text>
              {selectedHouseGuide.meaning}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

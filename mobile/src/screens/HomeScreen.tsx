import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { ZodiacBadge, ZodiacIcon } from "../components/ZodiacBadge";
import { ZodiacPickerModal } from "../components/ZodiacPickerModal";
import { Horoscope, KundliData, Language, NameSign, PanchangData, Screen } from "../types";
import { apiRequest } from "../../session";
import { C, disclaimer } from "../theme/colors";
import { AppBannerAd } from "../ads/AppBannerAd";
import { useEntitlements } from "../billing/EntitlementService";
import { PANCHANG_GUIDE } from "../theme/astroGuide";
import { getCopy, getMonetizationCopy, getPrototypeCopy } from "../theme/i18n";
import {
  getDailyEnergyScores,
  getLunarPhaseInfo,
  getZodiacMeta,
  ZODIAC_CATALOG,
} from "../theme/zodiacMeta";
import { s } from "../theme/styles";

export function HomeScreen({
  name,
  language = "English",
  nameSign,
  sunSign,
  kundli,
  horoscope,
  horoscopeLoading,
  horoscopeError,
  token,
  onRetryHoroscope,
  onNavigate,
}: {
  name: string;
  language?: Language;
  nameSign: NameSign | null;
  sunSign: string | null;
  kundli?: KundliData | null;
  horoscope: Horoscope | null;
  horoscopeLoading: boolean;
  horoscopeError: string;
  token?: string;
  onRetryHoroscope: () => void;
  onNavigate: (s: Screen) => void;
}) {
  const [panchang, setPanchang] = useState<PanchangData | null>(null);
  const [showPanchangGuide, setShowPanchangGuide] = useState(false);
  const [previewSign, setPreviewSign] = useState<string | null>(null);
  const [previewHoroscope, setPreviewHoroscope] = useState<Horoscope | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [signPickerOpen, setSignPickerOpen] = useState(false);
  const { creditsBalance, isPremium } = useEntitlements();
  const t = getCopy(language);
  const sc = getMonetizationCopy(language).share;
  const pc = getPrototypeCopy(language).home;

  const userDefaultSign = nameSign?.name || sunSign || horoscope?.sign || "Aries";
  const activeExploreSign = previewSign || userDefaultSign;
  const isPreviewingOther =
    Boolean(previewSign) &&
    previewSign!.toLowerCase() !== userDefaultSign.toLowerCase();
  const activeMeta = getZodiacMeta(activeExploreSign);
  const displayedHoroscope = isPreviewingOther ? previewHoroscope : horoscope;
  const displayedHoroscopeLoading = isPreviewingOther
    ? previewLoading
    : horoscopeLoading;
  const energyMeters = getDailyEnergyScores(activeMeta.name, panchang?.date);
  const lunar = getLunarPhaseInfo(panchang);
  const moonDisplaySign = kundli?.moonSign || panchang?.moonSign || activeMeta.name;
  const risingDisplaySign = kundli?.ascendant?.sign || pc.risingUnknown;

  useEffect(() => {
    if (!previewSign || previewSign.toLowerCase() === userDefaultSign.toLowerCase()) {
      setPreviewHoroscope(null);
      setPreviewLoading(false);
      return;
    }
    let active = true;
    setPreviewLoading(true);
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
    apiRequest(
      `/public/preview?sign=${encodeURIComponent(previewSign)}&language=${encodeURIComponent(language)}&tz=${encodeURIComponent(tz)}`,
      undefined,
      false,
      "GET",
    )
      .then((res) => {
        if (active && res?.horoscope) {
          setPreviewHoroscope(res.horoscope as Horoscope);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [previewSign, userDefaultSign, language]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    apiRequest("/panchang/today", undefined, true)
      .then((res: PanchangData) => {
        if (active) setPanchang(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[s.page, { paddingBottom: 100, gap: 18 }]}
        showsVerticalScrollIndicator={false}
      >
      {/* Top Greeting & Modern Celestial Profile Button */}
      <View style={s.homeTop}>
        <View style={{ flex: 1, paddingRight: 8 }}>
          <Text style={s.date}>
            {new Intl.DateTimeFormat(language === "Hindi" ? "hi-IN" : "en-US", {
              weekday: "long",
              day: "numeric",
              month: "long",
            }).format(new Date())}
          </Text>
          <Text style={s.title}>{t.greeting(name)}</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={sc.storeChipA11y}
            onPress={() => onNavigate("store")}
            style={{
              height: 36,
              paddingHorizontal: 11,
              borderRadius: 18,
              borderWidth: 1,
              borderColor: isPremium
                ? "rgba(127, 224, 168, 0.5)"
                : "rgba(243, 197, 86, 0.45)",
              backgroundColor: isPremium
                ? "rgba(127, 224, 168, 0.14)"
                : "rgba(243, 197, 86, 0.1)",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text
              style={{
                color: isPremium ? "#7FE0A8" : "#F6E7B8",
                fontWeight: "700",
                fontSize: 12,
              }}
            >
              {sc.storeChip(creditsBalance, isPremium)}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.nav.chat}
            onPress={() => onNavigate("chat")}
            style={{
              height: 40,
              paddingHorizontal: 13,
              borderRadius: 20,
              flexDirection: "row",
              gap: 6,
              backgroundColor: "rgba(243, 197, 86, 0.14)",
              borderWidth: 1.5,
              borderColor: "rgba(243, 197, 86, 0.65)",
              alignItems: "center",
              justifyContent: "center",
              shadowColor: C.gold,
              shadowOffset: { width: 0, height: 0 },
              shadowOpacity: 0.35,
              shadowRadius: 8,
              elevation: 4,
            }}
          >
            <Svg width={15} height={15} viewBox="0 0 24 24">
              <Path
                d="M12 3L14.2 9.8L21 12L14.2 14.2L12 21L9.8 14.2L3 12L9.8 9.8L12 3Z"
                stroke={C.gold}
                strokeWidth={1.8}
                strokeLinejoin="round"
                fill="rgba(243, 197, 86, 0.28)"
              />
            </Svg>
            <Text
              style={{
                color: "#F6E7B8",
                fontWeight: "700",
                fontSize: 13,
                letterSpacing: 0.3,
              }}
            >
              {t.nav.chat}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Big Three Quick Snapshot Strip */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
      >
        {[
          { icon: "☉", color: C.gold, label: `${pc.sunTag}: ${sunSign || nameSign?.name || "—"}` },
          { icon: "☽", color: C.lavender, label: `${pc.moonTag}: ${moonDisplaySign}` },
          { icon: "↑", color: C.gold, label: `${pc.risingTag}: ${risingDisplaySign}` },
        ].map((pill) => (
          <View
            key={pill.label}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              paddingHorizontal: 12,
              paddingVertical: 7,
              borderRadius: 999,
              backgroundColor: C.glass,
              borderWidth: 1,
              borderColor: C.border,
            }}
          >
            <Text style={{ color: pill.color, fontSize: 12.5 }}>{pill.icon}</Text>
            <Text style={{ color: C.text, fontSize: 12, fontWeight: "600" }}>
              {pill.label}
            </Text>
          </View>
        ))}
      </ScrollView>

      {/* Celestial Identity Card */}
      <View
        style={[
          s.card,
          {
            padding: 18,
            borderColor: C.borderGold,
            backgroundColor: C.glass,
          },
        ]}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <ZodiacBadge
            sign={nameSign?.name || sunSign}
            size={56}
            pulse={true}
          />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.sign}>
              {nameSign
                ? t.signTitle(nameSign.name, nameSign.vedicName)
                : sunSign || "Your Sign"}
            </Text>
            <Text style={s.sub}>
              {nameSign
                ? t.ruledBy(nameSign.element, nameSign.ruler)
                : "Add your birth details to reveal your sign."}
            </Text>
          </View>
        </View>

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            marginTop: 8,
            paddingTop: 10,
            borderTopWidth: 1,
            borderTopColor: "rgba(255, 255, 255, 0.07)",
          }}
        >
          <Text style={s.sub}>{t.sunSignLabel}</Text>
          <ZodiacIcon sign={sunSign} size={15} color={C.gold} />
          <Text style={[s.sub, { color: C.text, fontWeight: "600" }]}>
            {sunSign ?? t.unavailable}
          </Text>
        </View>
      </View>

      {/* Modern & Spiritual Today's Horoscope Card */}
      <View
        style={{
          borderRadius: 22,
          borderWidth: 1,
          borderColor: "rgba(243, 197, 86, 0.34)",
          backgroundColor: "rgba(18, 16, 28, 0.78)",
          padding: 20,
          gap: 16,
          shadowColor: C.gold,
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.12,
          shadowRadius: 16,
          elevation: 5,
        }}
      >
        {/* Card Spiritual Header */}
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
            <Svg width={14} height={14} viewBox="0 0 24 24">
              <Path
                d="M12 2L14.3 9.7L22 12L14.3 14.3L12 22L9.7 14.3L2 12L9.7 9.7L12 2Z"
                fill={C.gold}
              />
            </Svg>
            <Text
              style={{
                color: C.gold,
                fontWeight: "700",
                fontSize: 11,
                letterSpacing: 1.5,
                textTransform: "uppercase",
              }}
            >
              {t.horoscopeEyebrow}
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {isPreviewingOther && (
              <Pressable
                accessibilityRole="button"
                onPress={() => setPreviewSign(null)}
                style={{
                  backgroundColor: "rgba(255, 255, 255, 0.08)",
                  borderWidth: 1,
                  borderColor: C.border,
                  paddingHorizontal: 9,
                  paddingVertical: 4,
                  borderRadius: 12,
                }}
              >
                <Text style={{ color: C.secondary, fontSize: 10.5, fontWeight: "600" }}>
                  ↺ {pc.resetSignBtn}
                </Text>
              </Pressable>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Switch sign (${activeMeta.name})`}
              onPress={() => setSignPickerOpen(true)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                backgroundColor: "rgba(243, 197, 86, 0.14)",
                borderWidth: 1,
                borderColor: "rgba(243, 197, 86, 0.38)",
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 12,
              }}
            >
              <ZodiacIcon sign={activeMeta.name} size={12} color="#F6E7B8" />
              <Text
                style={{
                  color: "#F6E7B8",
                  fontSize: 11,
                  fontWeight: "700",
                }}
              >
                {activeMeta.name} ▾
              </Text>
            </Pressable>
          </View>
        </View>

        {displayedHoroscopeLoading ? (
          <Text style={s.sub}>{t.horoscopeLoading}</Text>
        ) : displayedHoroscope ? (
          <>
            {/* Horoscope Oracle Verse */}
            <Text
              style={{
                color: "#F7F3EA",
                fontSize: 17,
                lineHeight: 26,
                fontWeight: "500",
                letterSpacing: 0.2,
              }}
            >
              "{displayedHoroscope.text}"
            </Text>

            {/* Sacred Divider */}
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
              }}
            >
              <View
                style={{
                  flex: 1,
                  height: 1,
                  backgroundColor: "rgba(243, 197, 86, 0.2)",
                }}
              />
              <Text style={{ color: C.gold, fontSize: 11 }}>✦</Text>
              <View
                style={{
                  flex: 1,
                  height: 1,
                  backgroundColor: "rgba(243, 197, 86, 0.2)",
                }}
              />
            </View>

            {/* Spiritual Advice Box */}
            <View
              style={{
                backgroundColor: "rgba(243, 197, 86, 0.08)",
                borderLeftWidth: 2.5,
                borderLeftColor: C.gold,
                borderRadius: 10,
                paddingHorizontal: 14,
                paddingVertical: 10,
                gap: 4,
              }}
            >
              <Text
                style={{
                  color: C.gold,
                  fontSize: 11,
                  fontWeight: "700",
                  letterSpacing: 1,
                  textTransform: "uppercase",
                }}
              >
                {t.adviceLabel}
              </Text>
              <Text
                style={{
                  color: "#EAE3D2",
                  fontSize: 14,
                  lineHeight: 21,
                }}
              >
                {displayedHoroscope.advice}
              </Text>
            </View>

            {/* Lucky Elements Pills */}
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                gap: 10,
                marginTop: 2,
              }}
            >
              <View
                style={{
                  flex: 1,
                  minWidth: 130,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  backgroundColor: "rgba(255, 255, 255, 0.04)",
                  borderWidth: 1,
                  borderColor: "rgba(255, 255, 255, 0.08)",
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                }}
              >
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: C.gold,
                  }}
                />
                <Text style={{ color: C.secondary, fontSize: 12 }}>
                  {t.luckyColorLabel}:{" "}
                  <Text style={{ color: C.text, fontWeight: "700" }}>
                    {displayedHoroscope.luckyColor}
                  </Text>
                </Text>
              </View>

              <View
                style={{
                  flex: 1,
                  minWidth: 130,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  backgroundColor: "rgba(255, 255, 255, 0.04)",
                  borderWidth: 1,
                  borderColor: "rgba(255, 255, 255, 0.08)",
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                }}
              >
                <Text style={{ color: C.gold, fontSize: 12 }}>✧</Text>
                <Text style={{ color: C.secondary, fontSize: 12 }}>
                  {t.luckyNumberLabel}:{" "}
                  <Text style={{ color: C.text, fontWeight: "700" }}>
                    {displayedHoroscope.luckyNumber}
                  </Text>
                </Text>
              </View>
            </View>
          </>
        ) : (
          <View style={{ gap: 8 }}>
            <Text style={s.sub}>
              {horoscopeError ||
                "Sign in and complete your profile to see your horoscope."}
            </Text>
            {!!token && (
              <Pressable accessibilityRole="button" onPress={onRetryHoroscope}>
                <Text style={{ color: C.gold, fontWeight: "700" }}>
                  Try again
                </Text>
              </Pressable>
            )}
          </View>
        )}
      </View>

      {/* 4 Cosmic Energy Meters */}
      <View
        style={{
          borderRadius: 22,
          borderWidth: 1,
          borderColor: C.border,
          backgroundColor: C.glass,
          padding: 18,
          gap: 12,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <Text
            style={{
              color: C.text,
              fontSize: 15,
              fontFamily: "CormorantGaramond_700Bold",
              letterSpacing: 0.4,
            }}
          >
            {pc.metersTitle}
          </Text>
          <Text style={{ color: C.muted, fontSize: 11 }}>
            {pc.rulerPrefix}: {activeMeta.ruler}
          </Text>
        </View>

        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            gap: 10,
            justifyContent: "space-between",
          }}
        >
          {[
            { label: pc.meters.love, val: energyMeters.love, color: "#F472B6" },
            { label: pc.meters.career, val: energyMeters.career, color: C.gold },
            { label: pc.meters.intuition, val: energyMeters.intuition, color: C.lavender },
            { label: pc.meters.vitality, val: energyMeters.vitality, color: C.online },
          ].map((meter) => (
            <View
              key={meter.label}
              style={{
                width: "48%",
                backgroundColor: "rgba(255, 255, 255, 0.035)",
                borderRadius: 14,
                borderWidth: 1,
                borderColor: "rgba(255, 255, 255, 0.06)",
                padding: 12,
                gap: 7,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <Text style={{ color: C.secondary, fontSize: 11.5 }}>
                  {meter.label}
                </Text>
                <Text style={{ color: C.text, fontSize: 12, fontWeight: "700" }}>
                  {meter.val}%
                </Text>
              </View>
              <View
                style={{
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: "rgba(255, 255, 255, 0.1)",
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    height: "100%",
                    width: `${meter.val}%`,
                    borderRadius: 3,
                    backgroundColor: meter.color,
                  }}
                />
              </View>
            </View>
          ))}
        </View>
      </View>

      {/* Lunar Phase Card */}
      <View
        style={{
          borderRadius: 22,
          borderWidth: 1,
          borderColor: C.border,
          backgroundColor: C.glass,
          padding: 16,
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
        }}
      >
        <View
          style={{
            width: 60,
            height: 60,
            borderRadius: 18,
            backgroundColor: "rgba(11, 13, 23, 0.82)",
            borderWidth: 1,
            borderColor: "rgba(167, 139, 250, 0.28)",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Svg width={44} height={44} viewBox="0 0 64 64">
            <Circle
              cx="32"
              cy="32"
              r="22"
              fill="#181C36"
              stroke={C.lavender}
              strokeWidth="1"
              strokeOpacity="0.38"
            />
            {lunar.illuminationPct >= 88 ? (
              <Circle cx="32" cy="32" r="20" fill="#E6C27A" fillOpacity="0.92" />
            ) : lunar.illuminationPct <= 10 ? (
              <Circle
                cx="32"
                cy="32"
                r="20"
                fill="#181C36"
                stroke="#E6C27A"
                strokeWidth="1.2"
                strokeOpacity="0.45"
              />
            ) : (
              <Path
                d={
                  lunar.isWaxing
                    ? "M28 11 A21 21 0 1 1 28 53 A15 21 0 1 0 28 11 Z"
                    : "M36 11 A21 21 0 1 0 36 53 A15 21 0 1 1 36 11 Z"
                }
                fill="#E6C27A"
              />
            )}
            <Circle cx="18" cy="18" r="1.2" fill="#F8FAFC" opacity="0.7" />
            <Circle cx="48" cy="44" r="1" fill={C.lavender} opacity="0.85" />
          </Svg>
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text
            style={{
              color: C.lavender,
              fontSize: 10.5,
              fontWeight: "700",
              letterSpacing: 1.5,
              textTransform: "uppercase",
            }}
          >
            {pc.lunarEyebrow(lunar.illuminationPct)}
          </Text>
          <Text
            style={{
              color: C.text,
              fontSize: 15,
              fontFamily: "CormorantGaramond_700Bold",
            }}
          >
            {lunar.phaseLabel} · {moonDisplaySign}
          </Text>
          <Text style={{ color: C.secondary, fontSize: 12, lineHeight: 17 }}>
            {kundli?.transits?.sadeSati?.summary ||
              (panchang
                ? `${panchang.tithi} · ${panchang.nakshatra.name} (${panchang.nakshatra.lord})`
                : pc.lunarTransitFallback)}
          </Text>
        </View>
      </View>

      {/* Today's Vedic Panchang Almanac Card */}
      {panchang && (
        <View
          style={{
            borderRadius: 22,
            borderWidth: 1,
            borderColor: "rgba(243, 197, 86, 0.25)",
            backgroundColor: "rgba(18, 16, 28, 0.72)",
            padding: 18,
            gap: 14,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <Text
              style={{
                color: C.gold,
                fontSize: 11,
                fontWeight: "700",
                letterSpacing: 1.5,
                textTransform: "uppercase",
              }}
            >
              {t.panchang.eyebrow}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={{ color: C.secondary, fontSize: 11 }}>
                {panchang.vara}
              </Text>
              <Pressable
                onPress={() => setShowPanchangGuide(!showPanchangGuide)}
                style={{
                  backgroundColor: showPanchangGuide
                    ? "rgba(243, 197, 86, 0.2)"
                    : "rgba(255, 255, 255, 0.06)",
                  borderWidth: 1,
                  borderColor: showPanchangGuide
                    ? C.gold
                    : "rgba(255, 255, 255, 0.14)",
                  borderRadius: 8,
                  paddingHorizontal: 7,
                  paddingVertical: 2,
                }}
              >
                <Text
                  style={{
                    color: showPanchangGuide ? C.gold : C.text,
                    fontSize: 10.5,
                    fontWeight: "600",
                  }}
                >
                  {showPanchangGuide ? t.panchang.guideOpen : t.panchang.guideClosed}
                </Text>
              </Pressable>
            </View>
          </View>

          {showPanchangGuide && (
            <View
              style={{
                backgroundColor: "rgba(243, 197, 86, 0.07)",
                borderRadius: 12,
                padding: 12,
                gap: 6,
                borderWidth: 1,
                borderColor: "rgba(243, 197, 86, 0.22)",
              }}
            >
              <Text style={{ color: C.gold, fontSize: 11, fontWeight: "700" }}>
                {t.panchang.guideHeading}
              </Text>
              {PANCHANG_GUIDE.map((item) => (
                <Text
                  key={item.label}
                  style={{ color: "#EAE3D2", fontSize: 11.5, lineHeight: 17 }}
                >
                  <Text style={{ color: "#F6E7B8", fontWeight: "700" }}>
                    {item.label}:{" "}
                  </Text>
                  {item.desc}
                </Text>
              ))}
            </View>
          )}

          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {[
              [t.panchang.tithi, `${panchang.tithi} (${panchang.paksha.replace(" Paksha", "")})`],
              [t.panchang.nakshatra, `${panchang.nakshatra.name} · P${panchang.nakshatra.pada}`],
              [t.panchang.yoga, panchang.yoga],
              [t.panchang.karana, panchang.karana],
            ].map(([lbl, val]) => (
              <View
                key={lbl}
                style={{
                  width: "48%",
                  backgroundColor: "rgba(255, 255, 255, 0.04)",
                  borderWidth: 1,
                  borderColor: "rgba(255, 255, 255, 0.07)",
                  borderRadius: 12,
                  paddingHorizontal: 11,
                  paddingVertical: 9,
                  gap: 2,
                }}
              >
                <Text style={{ color: C.muted, fontSize: 11 }}>{lbl}</Text>
                <Text style={{ color: C.text, fontSize: 13, fontWeight: "700" }}>
                  {val}
                </Text>
              </View>
            ))}
          </View>

          {/* Muhurat Timings */}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <View
              style={{
                flex: 1,
                minWidth: 140,
                backgroundColor: "rgba(127, 224, 168, 0.09)",
                borderWidth: 1,
                borderColor: "rgba(127, 224, 168, 0.3)",
                borderRadius: 12,
                paddingHorizontal: 11,
                paddingVertical: 8,
                gap: 2,
              }}
            >
              <Text style={{ color: "#7FE0A8", fontSize: 10.5, fontWeight: "700" }}>
                {t.panchang.abhijit}
              </Text>
              <Text style={{ color: C.text, fontSize: 12, fontWeight: "600" }}>
                {panchang.abhijitMuhurat}
              </Text>
            </View>
            <View
              style={{
                flex: 1,
                minWidth: 140,
                backgroundColor: "rgba(255, 180, 171, 0.08)",
                borderWidth: 1,
                borderColor: "rgba(255, 180, 171, 0.25)",
                borderRadius: 12,
                paddingHorizontal: 11,
                paddingVertical: 8,
                gap: 2,
              }}
            >
              <Text style={{ color: "#FFB4AB", fontSize: 10.5, fontWeight: "700" }}>
                {t.panchang.rahu}
              </Text>
              <Text style={{ color: C.text, fontSize: 12, fontWeight: "600" }}>
                {panchang.rahuKaal}
              </Text>
            </View>
          </View>
        </View>
      )}

      {/* 12-Sign Horizontal Quick Explorer */}
      <View style={{ gap: 10 }}>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <Text
            style={{
              color: C.text,
              fontSize: 15,
              fontFamily: "CormorantGaramond_700Bold",
              letterSpacing: 0.4,
            }}
          >
            {pc.exploreSignsTitle}
          </Text>
          <Text style={{ color: C.muted, fontSize: 11 }}>{pc.swipeHint}</Text>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
        >
          {ZODIAC_CATALOG.map((z) => {
            const active =
              z.name.toLowerCase() === activeMeta.name.toLowerCase();
            return (
              <Pressable
                key={z.id}
                accessibilityRole="button"
                accessibilityLabel={z.name}
                accessibilityState={{ selected: active }}
                onPress={() =>
                  setPreviewSign(
                    z.name.toLowerCase() === userDefaultSign.toLowerCase()
                      ? null
                      : z.name,
                  )
                }
                style={{
                  width: 68,
                  paddingVertical: 11,
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: active ? C.borderGold : C.border,
                  backgroundColor: active ? C.glassGold : C.glass,
                  alignItems: "center",
                  gap: 4,
                }}
              >
                <Text style={{ fontSize: 18 }}>{z.glyph}</Text>
                <Text
                  style={{
                    color: active ? C.gold : C.secondary,
                    fontSize: 10.5,
                    fontWeight: active ? "700" : "500",
                  }}
                >
                  {z.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

        <Text style={[s.disclaimer, { textAlign: "center", marginTop: 2 }]}>
          {disclaimer}
        </Text>
      </ScrollView>
      <ZodiacPickerModal
        visible={signPickerOpen}
        selectedSign={activeMeta.name}
        title={pc.pickerTitle}
        onSelect={(chosen) =>
          setPreviewSign(
            chosen.toLowerCase() === userDefaultSign.toLowerCase()
              ? null
              : chosen,
          )
        }
        onClose={() => setSignPickerOpen(false)}
      />
      <AppBannerAd bottomSpacing={86} />
    </View>
  );
}

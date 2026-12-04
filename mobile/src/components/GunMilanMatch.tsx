import React, { useEffect, useState } from "react";
import { Pressable, Share, Text, TextInput, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { ApiError, apiRequest } from "../../session";
import { adManager } from "../ads/AdManager";
import { getIsAdFreeUser, subscribeAdFreeUser } from "../ads/adConfig";
import { FeatureQuotaSnapshot, quotaManager } from "../ads/QuotaManager";
import { RewardedUnlockModal } from "../ads/RewardedUnlockModal";
import { entitlementService, useEntitlements } from "../billing/EntitlementService";
import { GunMilanResult, Language, Place } from "../types";
import { Button } from "./Button";
import { Field } from "./Field";
import { ZodiacPickerModal } from "./ZodiacPickerModal";
import { C } from "../theme/colors";
import { getCopy, getMonetizationCopy, getPrototypeCopy } from "../theme/i18n";
import { computeQuickSignSynastry } from "../theme/zodiacMeta";
import { s } from "../theme/styles";

function AnimatedScoreRing({
  targetPct,
  primaryText,
  subText,
  accentColor,
}: {
  targetPct: number;
  primaryText: string;
  subText: string;
  accentColor: string;
}) {
  const [animPct, setAnimPct] = useState(0);
  const clampedTarget = Math.max(0, Math.min(100, targetPct));

  useEffect(() => {
    let rafId: number | null = null;
    const start = Date.now();
    const duration = 720;
    const tick = () => {
      const t = Math.min(1, (Date.now() - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setAnimPct(clampedTarget * eased);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    setAnimPct(0);
    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [clampedTarget]);

  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (animPct / 100) * circumference;

  return (
    <View
      style={{
        width: 140,
        height: 140,
        justifyContent: "center",
        alignItems: "center",
        position: "relative",
      }}
    >
      <Svg
        width={140}
        height={140}
        viewBox="0 0 140 140"
        style={{ transform: [{ rotate: "-90deg" }] }}
      >
        <Circle
          cx={70}
          cy={70}
          r={radius}
          fill="none"
          stroke="rgba(255, 255, 255, 0.08)"
          strokeWidth={9}
        />
        <Circle
          cx={70}
          cy={70}
          r={radius}
          fill="none"
          stroke={accentColor}
          strokeWidth={9}
          strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={dashOffset}
        />
      </Svg>
      <View
        style={{
          position: "absolute",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text
          style={{
            fontSize: 30,
            fontWeight: "800",
            color: accentColor,
          }}
        >
          {primaryText}
        </Text>
        <Text style={{ color: C.secondary, fontSize: 11.5 }}>{subText}</Text>
      </View>
    </View>
  );
}

export function GunMilanMatch({
  language = "English",
  userScope = "default",
  onReportStateChange,
  onReportExited,
  onOpenStore,
}: {
  language?: Language;
  userScope?: string;
  onReportStateChange?: (hasResult: boolean) => void;
  onReportExited?: () => void;
  onOpenStore?: () => void;
}) {
  const t = getCopy(language).kundli.match;
  const sc = getMonetizationCopy(language).share;
  const uc = getMonetizationCopy(language).unlock;
  const pc = getPrototypeCopy(language).match;
  const { unlockedReports } = useEntitlements();
  const hasLoveReport = unlockedReports.includes("report_love_compatibility");
  const [matchMode, setMatchMode] = useState<"kundli" | "quick">("kundli");
  const [signA, setSignA] = useState("Pisces");
  const [signB, setSignB] = useState("Scorpio");
  const [pickingSlot, setPickingSlot] = useState<"A" | "B" | null>(null);
  const [partnerName, setPartnerName] = useState("");
  const [dob, setDob] = useState("");
  const [hour, setHour] = useState("");
  const [minute, setMinute] = useState("");
  const [period, setPeriod] = useState<"AM" | "PM">("AM");
  const [focusedTime, setFocusedTime] = useState<"hour" | "minute" | null>(null);
  const [placeText, setPlaceText] = useState("");
  const [places, setPlaces] = useState<Place[]>([]);
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<GunMilanResult | null>(null);
  const [showGuide, setShowGuide] = useState(false);
  const [adFree, setAdFree] = useState(getIsAdFreeUser);
  const [quota, setQuota] = useState<FeatureQuotaSnapshot | null>(null);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockMsg, setUnlockMsg] = useState("");

  useEffect(() => {
    const unsub = subscribeAdFreeUser((next) => {
      setAdFree(next);
      void quotaManager
        .getSnapshot("compatibility_check", userScope)
        .then(setQuota);
    });
    void quotaManager.getSnapshot("compatibility_check", userScope).then(setQuota);
    return unsub;
  }, [userScope]);

  useEffect(() => {
    onReportStateChange?.(Boolean(result));
  }, [result, onReportStateChange]);

  useEffect(() => {
    if (selectedPlace || placeText.trim().length < 2) {
      setPlaces([]);
      return;
    }
    let active = true;
    const t = setTimeout(() => {
      apiRequest(`/places/search?q=${encodeURIComponent(placeText.trim())}`)
        .then((res: Place[]) => {
          if (active) setPlaces(Array.isArray(res) ? res.slice(0, 3) : []);
        })
        .catch(() => {
          if (active) setPlaces([]);
        });
    }, 350);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [placeText, selectedPlace]);

  const calculateMatch = async (useWalletCredit = false) => {
    setError("");
    if (!partnerName.trim()) {
      return setError("Please enter partner's name.");
    }
    let day: number, month: number, year: number;
    const dmy = /^(\d{1,2})[\s/.-]+(\d{1,2})[\s/.-]+(\d{4})$/.exec(dob.trim());
    const ymd = /^(\d{4})[\s/.-]+(\d{1,2})[\s/.-]+(\d{1,2})$/.exec(dob.trim());
    if (dmy) {
      day = Number(dmy[1]);
      month = Number(dmy[2]);
      year = Number(dmy[3]);
    } else if (ymd) {
      year = Number(ymd[1]);
      month = Number(ymd[2]);
      day = Number(ymd[3]);
    } else {
      return setError("Enter date of birth as DD / MM / YYYY or YYYY-MM-DD.");
    }
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day ||
      date > new Date()
    ) {
      return setError("Please enter a valid birth date.");
    }

    let time24: string | null = null;
    if (hour.trim() || minute.trim()) {
      const hNum = Number(hour);
      const mNum = Number(minute);
      if (
        !hour.trim() ||
        !minute.trim() ||
        hNum < 1 ||
        hNum > 12 ||
        mNum < 0 ||
        mNum > 59
      ) {
        return setError("Enter valid 12-hour time (HH:MM) or leave blank.");
      }
      const h24 = (hNum % 12) + (period === "PM" ? 12 : 0);
      time24 = `${String(h24).padStart(2, "0")}:${String(mNum).padStart(2, "0")}`;
    }

    if (!selectedPlace && !placeText.trim()) {
      return setError("Please enter partner's place of birth.");
    }

    if (!useWalletCredit) {
      const canProceed = await quotaManager.canConsume(
        "compatibility_check",
        userScope,
      );
      if (!canProceed) {
        setUnlockMsg("");
        setUnlockOpen(true);
        return;
      }
    }

    setBusy(true);
    try {
      let place = selectedPlace;
      if (!place && placeText.trim()) {
        const found = await apiRequest(
          `/places/search?q=${encodeURIComponent(placeText.trim())}`,
        );
        if (found && found.length > 0) {
          place = found[0];
          setSelectedPlace(place);
        }
      }
      if (!place) {
        setBusy(false);
        return setError("Could not resolve coordinates for partner's birth city.");
      }

      const data: GunMilanResult = await apiRequest(
        "/kundli/match",
        {
          partnerName: partnerName.trim(),
          partner: {
            dob: date.toISOString(),
            time: time24,
            placeName: place.name,
            lat: place.lat,
            lng: place.lng,
            timezone: place.timezone,
          },
          ...(useWalletCredit ? { useCredit: true } : {}),
        },
        true,
        "POST",
      );
      if (useWalletCredit) {
        void entitlementService.refresh();
      } else {
        const nextQuota = await quotaManager.consumeCredit(
          "compatibility_check",
          userScope,
        );
        setQuota(nextQuota);
      }
      setResult(data);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 429 || e.status === 402)) {
        setUnlockMsg(e.message);
        setUnlockOpen(true);
        void entitlementService.refresh();
      } else {
        setError(
          e instanceof Error ? e.message : "Could not calculate compatibility.",
        );
      }
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    const scorePct = Math.round((result.totalScore / result.maxScore) * 100);
    const isGood = result.totalScore >= 18;

    return (
      <View style={{ gap: 16 }}>
        {/* Score Banner Card */}
        <View
          style={{
            borderRadius: 22,
            borderWidth: 1,
            borderColor: isGood
              ? "rgba(127, 224, 168, 0.4)"
              : "rgba(243, 197, 86, 0.35)",
            backgroundColor: "rgba(18, 16, 28, 0.85)",
            padding: 20,
            alignItems: "center",
            gap: 12,
          }}
        >
          <Text
            style={{
              color: C.gold,
              fontSize: 11,
              fontWeight: "700",
              letterSpacing: 1.6,
              textTransform: "uppercase",
            }}
          >
            {t.scoreReport}
          </Text>

          <AnimatedScoreRing
            targetPct={scorePct}
            primaryText={String(result.totalScore)}
            subText={`${t.outOf} ${result.maxScore} (${scorePct}%)`}
            accentColor={isGood ? "#7FE0A8" : C.gold}
          />

          <Text
            style={{
              color: "#F7F3EA",
              fontSize: 17,
              fontWeight: "700",
              textAlign: "center",
            }}
          >
            {result.verdict}
          </Text>

          {/* You vs Partner Summary */}
          <View
            style={{
              flexDirection: "row",
              width: "100%",
              gap: 10,
              marginTop: 4,
            }}
          >
            <View
              style={{
                flex: 1,
                backgroundColor: "rgba(255,255,255,0.04)",
                borderRadius: 12,
                padding: 10,
                gap: 2,
              }}
            >
              <Text style={{ color: C.gold, fontSize: 11, fontWeight: "700" }}>
                {t.youLabel}
              </Text>
              <Text style={{ color: C.text, fontSize: 13, fontWeight: "600" }}>
                {result.userSummary.moonSign}
              </Text>
              <Text style={{ color: C.muted, fontSize: 11 }}>
                {result.userSummary.nakshatra} (P{result.userSummary.pada})
              </Text>
            </View>
            <View
              style={{
                flex: 1,
                backgroundColor: "rgba(255,255,255,0.04)",
                borderRadius: 12,
                padding: 10,
                gap: 2,
              }}
            >
              <Text style={{ color: C.gold, fontSize: 11, fontWeight: "700" }}>
                {result.partnerName.toUpperCase()}
              </Text>
              <Text style={{ color: C.text, fontSize: 13, fontWeight: "600" }}>
                {result.partnerSummary.moonSign}
              </Text>
              <Text style={{ color: C.muted, fontSize: 11 }}>
                {result.partnerSummary.nakshatra} (P{result.partnerSummary.pada})
              </Text>
            </View>
          </View>

          {/* Manglik Verdict */}
          <View
            style={{
              width: "100%",
              backgroundColor: "rgba(243, 197, 86, 0.08)",
              borderLeftWidth: 2.5,
              borderLeftColor: C.gold,
              borderRadius: 8,
              paddingHorizontal: 12,
              paddingVertical: 8,
              gap: 2,
            }}
          >
            <Text style={{ color: C.gold, fontSize: 11, fontWeight: "700" }}>
              {t.manglikHeading}
            </Text>
            <Text style={{ color: "#EAE3D2", fontSize: 12.5 }}>
              {result.manglik.verdict}
            </Text>
          </View>
        </View>

        {/* 8 Kootas Breakdown */}
        <View
          style={{
            borderRadius: 20,
            borderWidth: 1,
            borderColor: "rgba(243, 197, 86, 0.25)",
            backgroundColor: "rgba(18, 16, 28, 0.8)",
            padding: 18,
            gap: 14,
          }}
        >
          <Text
            style={{
              color: C.gold,
              fontSize: 11,
              fontWeight: "700",
              letterSpacing: 1.4,
              textTransform: "uppercase",
            }}
          >
            {t.breakdownTitle}
          </Text>

          <Pressable
            onPress={() => setShowGuide(!showGuide)}
            style={{
              alignSelf: "flex-start",
              backgroundColor: showGuide ? "rgba(243, 197, 86, 0.2)" : "rgba(255, 255, 255, 0.06)",
              borderWidth: 1,
              borderColor: showGuide ? C.gold : "rgba(255, 255, 255, 0.14)",
              borderRadius: 8,
              paddingHorizontal: 9,
              paddingVertical: 4,
            }}
          >
            <Text style={{ color: showGuide ? C.gold : C.text, fontSize: 11, fontWeight: "600" }}>
              {showGuide ? t.hideGuide : t.showGuide}
            </Text>
          </Pressable>

          {showGuide && (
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
                INTERPRETING ASHTAKOOTA GUN MILAN (36 POINTS)
              </Text>
              <Text style={{ color: "#EAE3D2", fontSize: 11.5, lineHeight: 17 }}>
                • <Text style={{ color: "#7FE0A8", fontWeight: "700" }}>32–36 Points (Ati Uttama):</Text> Exceptional compatibility across mind, vitality, and harmony.
              </Text>
              <Text style={{ color: "#EAE3D2", fontSize: 11.5, lineHeight: 17 }}>
                • <Text style={{ color: "#7FE0A8", fontWeight: "700" }}>25–31 Points (Uttama):</Text> Very strong marriage &amp; partnership foundation.
              </Text>
              <Text style={{ color: "#EAE3D2", fontSize: 11.5, lineHeight: 17 }}>
                • <Text style={{ color: C.gold, fontWeight: "700" }}>18–24 Points (Madhyama):</Text> Good acceptable match with balanced understanding.
              </Text>
              <Text style={{ color: "#EAE3D2", fontSize: 11.5, lineHeight: 17 }}>
                • <Text style={{ color: "#FFB4AB", fontWeight: "700" }}>Below 18 Points:</Text> Differences in temperament/vitality; check Bhakoot/Nadi cancellations and consult AI Pandit.
              </Text>
            </View>
          )}

          {result.kootas.map((k) => {
            const ratio = k.score / k.max;
            return (
              <View key={k.name} style={{ gap: 6 }}>
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <View>
                    <Text style={{ color: C.text, fontSize: 13.5, fontWeight: "700" }}>
                      {k.name}
                    </Text>
                    <Text style={{ color: C.muted, fontSize: 11 }}>{k.meaning}</Text>
                  </View>
                  <Text
                    style={{
                      color: ratio >= 0.5 ? "#7FE0A8" : ratio > 0 ? C.gold : "#FFB4AB",
                      fontSize: 13.5,
                      fontWeight: "700",
                    }}
                  >
                    {k.score} / {k.max}
                  </Text>
                </View>
                <View
                  style={{
                    height: 6,
                    borderRadius: 3,
                    backgroundColor: "rgba(255,255,255,0.08)",
                    overflow: "hidden",
                  }}
                >
                  <View
                    style={{
                      height: "100%",
                      width: `${Math.round(ratio * 100)}%`,
                      borderRadius: 3,
                      backgroundColor:
                        ratio >= 0.5 ? "#7FE0A8" : ratio > 0 ? C.gold : "#FFB4AB",
                    }}
                  />
                </View>
              </View>
            );
          })}
        </View>

        {onOpenStore && (
          <View
            style={{
              borderRadius: 18,
              borderWidth: 1,
              borderColor: "rgba(243, 197, 86, 0.36)",
              backgroundColor: "rgba(243, 197, 86, 0.08)",
              padding: 16,
              gap: 8,
            }}
          >
            <Text
              style={{
                color: C.gold,
                fontSize: 10.5,
                fontWeight: "700",
                letterSpacing: 1.2,
                textTransform: "uppercase",
              }}
            >
              {sc.loveUpsellEyebrow}
            </Text>
            <Text style={{ color: C.text, fontSize: 15.5, fontWeight: "700" }}>
              {sc.loveUpsellTitle}
            </Text>
            <Text style={{ color: C.secondary, fontSize: 13, lineHeight: 19 }}>
              {sc.loveUpsellBody}
            </Text>
            <Button
              label={hasLoveReport ? sc.loveUpsellBtn : sc.loveUpsellBtn}
              onPress={onOpenStore}
            />
          </View>
        )}

        <Button
          label={sc.shareMatchBtn}
          variant="glass"
          onPress={() => {
            void Share.share({
              message: `✨ Astro Galaxa Gun Milan Match\nCompatibility: ${result.totalScore}/${result.maxScore} (${result.verdict})\n${result.userSummary.moonSign} (${result.userSummary.nakshatra}) ♥ ${result.partnerName} (${result.partnerSummary.moonSign}, ${result.partnerSummary.nakshatra})`,
            }).catch(() => {});
          }}
        />

        <Button
          label={t.anotherBtn}
          onPress={() => {
            setResult(null);
            onReportExited?.();
          }}
          variant="glass"
        />
      </View>
    );
  }

  const handleUnlockCompatibility = async () => {
    if (unlockBusy) return;
    setUnlockBusy(true);
    setUnlockMsg("");
    await adManager.showRewardedAd({
      onRewardEarned: async () => {
        const updated = await quotaManager.grantBonusCredit(
          "compatibility_check",
          1,
          userScope,
        );
        setQuota(updated);
        setUnlockBusy(false);
        setUnlockOpen(false);
      },
      onAdDismissedWithoutReward: () => {
        setUnlockBusy(false);
        setUnlockMsg(uc.videoIncomplete);
      },
      onAdUnavailable: (reason) => {
        setUnlockBusy(false);
        setUnlockMsg(reason || uc.videoUnavailable);
      },
    });
  };

  const quickComp = computeQuickSignSynastry(signA, signB);

  return (
    <View style={{ gap: 14 }}>
      {/* Sub-mode Toggle: Deep 36-Pt Vedic Match vs Quick Sign Check */}
      <View
        style={{
          flexDirection: "row",
          backgroundColor: C.glass,
          borderWidth: 1,
          borderColor: C.border,
          borderRadius: 14,
          padding: 4,
          gap: 4,
        }}
      >
        {(
          [
            { id: "kundli" as const, label: pc.kundliModeBtn },
            { id: "quick" as const, label: pc.quickSignBtn },
          ] as const
        ).map((m) => {
          const active = matchMode === m.id;
          return (
            <Pressable
              key={m.id}
              onPress={() => setMatchMode(m.id)}
              style={{
                flex: 1,
                paddingVertical: 8,
                borderRadius: 10,
                alignItems: "center",
                backgroundColor: active ? C.gold : "transparent",
              }}
            >
              <Text
                style={{
                  color: active ? C.onGold : C.secondary,
                  fontSize: 12,
                  fontWeight: active ? "700" : "600",
                }}
              >
                {m.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {matchMode === "quick" ? (
        <View style={{ gap: 14 }}>
          {/* Two-Sign Tap Picker */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
            }}
          >
            <Pressable
              accessibilityRole="button"
              onPress={() => setPickingSlot("A")}
              style={{
                flex: 1,
                borderRadius: 20,
                borderWidth: 1,
                borderColor: C.border,
                backgroundColor: C.glass,
                padding: 16,
                alignItems: "center",
                gap: 4,
              }}
            >
              <Text style={{ fontSize: 28 }}>{quickComp.signA.glyph}</Text>
              <Text
                style={{
                  color: C.text,
                  fontSize: 15,
                  fontFamily: "CormorantGaramond_700Bold",
                }}
              >
                {quickComp.signA.name}
              </Text>
              <Text style={{ color: C.muted, fontSize: 10.5 }}>
                {quickComp.signA.element} · {pc.tapToChange}
              </Text>
            </Pressable>

            <View
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: C.borderGold,
                backgroundColor: C.glassGold,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ color: C.gold, fontSize: 13, fontWeight: "700" }}>
                &amp;
              </Text>
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={() => setPickingSlot("B")}
              style={{
                flex: 1,
                borderRadius: 20,
                borderWidth: 1,
                borderColor: C.border,
                backgroundColor: C.glass,
                padding: 16,
                alignItems: "center",
                gap: 4,
              }}
            >
              <Text style={{ fontSize: 28, color: C.lavender }}>
                {quickComp.signB.glyph}
              </Text>
              <Text
                style={{
                  color: C.text,
                  fontSize: 15,
                  fontFamily: "CormorantGaramond_700Bold",
                }}
              >
                {quickComp.signB.name}
              </Text>
              <Text style={{ color: C.muted, fontSize: 10.5 }}>
                {quickComp.signB.element} · {pc.tapToChange}
              </Text>
            </Pressable>
          </View>

          {/* Animated Score Ring Card */}
          <View
            style={{
              borderRadius: 22,
              borderWidth: 1,
              borderColor: C.borderGold,
              backgroundColor: C.glassGold,
              padding: 20,
              alignItems: "center",
              gap: 10,
            }}
          >
            <AnimatedScoreRing
              targetPct={quickComp.score}
              primaryText={`${quickComp.score}%`}
              subText={pc.matchPctLabel.toUpperCase()}
              accentColor={C.gold}
            />
            <View
              style={{
                paddingHorizontal: 12,
                paddingVertical: 4,
                borderRadius: 999,
                backgroundColor: "rgba(167, 139, 250, 0.16)",
                borderWidth: 1,
                borderColor: "rgba(167, 139, 250, 0.34)",
              }}
            >
              <Text style={{ color: C.lavender, fontSize: 11.5, fontWeight: "700" }}>
                {quickComp.badge}
              </Text>
            </View>
            <Text
              style={{
                color: C.text,
                fontSize: 13,
                lineHeight: 19,
                textAlign: "center",
              }}
            >
              {quickComp.summary}
            </Text>
          </View>

          {/* Synastry Breakdown Bars */}
          <View
            style={{
              borderRadius: 20,
              borderWidth: 1,
              borderColor: C.border,
              backgroundColor: C.glass,
              padding: 16,
              gap: 12,
            }}
          >
            <Text
              style={{
                color: C.text,
                fontSize: 15,
                fontFamily: "CormorantGaramond_700Bold",
              }}
            >
              {pc.breakdownTitle}
            </Text>
            {[
              { label: pc.bars.emotional, val: quickComp.emotional, color: C.lavender },
              { label: pc.bars.communication, val: quickComp.communication, color: "#38BDF8" },
              { label: pc.bars.chemistry, val: quickComp.chemistry, color: "#F472B6" },
              { label: pc.bars.longTerm, val: quickComp.longTerm, color: C.gold },
            ].map((bar) => (
              <View key={bar.label} style={{ gap: 5 }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <Text style={{ color: C.secondary, fontSize: 12 }}>{bar.label}</Text>
                  <Text style={{ color: C.gold, fontSize: 12, fontWeight: "700" }}>
                    {bar.val}%
                  </Text>
                </View>
                <View
                  style={{
                    height: 7,
                    borderRadius: 4,
                    backgroundColor: "rgba(255, 255, 255, 0.1)",
                    overflow: "hidden",
                  }}
                >
                  <View
                    style={{
                      height: "100%",
                      width: `${bar.val}%`,
                      borderRadius: 4,
                      backgroundColor: bar.color,
                    }}
                  />
                </View>
              </View>
            ))}
          </View>

          <Button
            label={sc.shareMatchBtn}
            variant="glass"
            onPress={() => {
              void Share.share({
                message: `✨ Astro Galaxa Cosmic Synastry\n${quickComp.signA.name} ♥ ${quickComp.signB.name}: ${quickComp.score}% (${quickComp.badge})\n${quickComp.summary}`,
              }).catch(() => {});
            }}
          />

          {onOpenStore && (
            <Button
              label={sc.loveUpsellBtn}
              onPress={onOpenStore}
            />
          )}

          <ZodiacPickerModal
            visible={pickingSlot !== null}
            selectedSign={pickingSlot === "A" ? signA : signB}
            title={pc.pickSignTitle}
            onSelect={(chosen) => {
              if (pickingSlot === "A") setSignA(chosen);
              else setSignB(chosen);
            }}
            onClose={() => setPickingSlot(null)}
          />
        </View>
      ) : (
        <View
          style={{
            borderRadius: 20,
            borderWidth: 1,
            borderColor: C.borderGold,
            backgroundColor: C.glass,
            padding: 18,
            gap: 14,
          }}
        >
          <View style={{ gap: 4 }}>
        <Text
          style={{
            color: C.gold,
            fontSize: 11,
            fontWeight: "700",
            letterSpacing: 1.5,
            textTransform: "uppercase",
          }}
        >
          {t.eyebrow}
        </Text>
        <Text style={s.sub}>
          {t.formSub}
        </Text>
        {!adFree && quota && (
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4 }}>
            <Text
              style={{
                color: quota.remainingToday > 0 ? "#F6E7B8" : "#FFB4AB",
                fontSize: 11.5,
                fontWeight: "600",
              }}
            >
              {quota.remainingToday > 0
                ? `${quota.remainingToday} free daily match${quota.remainingToday === 1 ? "" : "es"} remaining`
                : "Free daily match limit reached · Watch video for +1"}
            </Text>
            {quota.remainingToday <= 0 && (
              <Pressable onPress={() => { setUnlockMsg(""); setUnlockOpen(true); }}>
                <Text style={{ color: C.gold, fontSize: 11.5, fontWeight: "700" }}>
                  Unlock +1
                </Text>
              </Pressable>
            )}
          </View>
        )}
      </View>

      <Field
        label={t.partnerName}
        value={partnerName}
        onChange={setPartnerName}
        placeholder="e.g. Ananya"
      />

      <Field
        label={t.partnerDob}
        value={dob}
        onChange={setDob}
        placeholder="DD / MM / YYYY or YYYY-MM-DD"
      />

      {/* Dedicated Non-Overflowing Time Input */}
      <View style={{ gap: 8 }}>
        <Text style={s.label}>{t.partnerTime}</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View
            style={{
              flex: 1,
              minWidth: 0,
              height: 48,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: focusedTime === "hour" ? C.gold : C.border,
              backgroundColor: C.glass,
              overflow: "hidden",
              justifyContent: "center",
            }}
          >
            <TextInput
              value={hour}
              onFocus={() => setFocusedTime("hour")}
              onBlur={() => setFocusedTime(null)}
              onChangeText={(v) => {
                const c = v.replace(/\D/g, "").slice(0, 2);
                if (c === "" || Number(c) <= 12) setHour(c);
              }}
              placeholder="HH"
              placeholderTextColor={C.muted}
              keyboardType="number-pad"
              maxLength={2}
              style={{
                width: "100%",
                height: "100%",
                color: C.text,
                fontSize: 15,
                textAlign: "center",
                fontWeight: "600",
                ...({ outlineStyle: "none" } as object),
              }}
            />
          </View>
          <Text style={{ color: C.muted, fontSize: 18, fontWeight: "700" }}>:</Text>
          <View
            style={{
              flex: 1,
              minWidth: 0,
              height: 48,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: focusedTime === "minute" ? C.gold : C.border,
              backgroundColor: C.glass,
              overflow: "hidden",
              justifyContent: "center",
            }}
          >
            <TextInput
              value={minute}
              onFocus={() => setFocusedTime("minute")}
              onBlur={() => setFocusedTime(null)}
              onChangeText={(v) => {
                const c = v.replace(/\D/g, "").slice(0, 2);
                if (c === "" || Number(c) <= 59) setMinute(c);
              }}
              placeholder="MM"
              placeholderTextColor={C.muted}
              keyboardType="number-pad"
              maxLength={2}
              style={{
                width: "100%",
                height: "100%",
                color: C.text,
                fontSize: 15,
                textAlign: "center",
                fontWeight: "600",
                ...({ outlineStyle: "none" } as object),
              }}
            />
          </View>
          <View
            style={{
              flexDirection: "row",
              height: 48,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: C.border,
              backgroundColor: C.glass,
              overflow: "hidden",
            }}
          >
            {(["AM", "PM"] as const).map((p) => (
              <Pressable
                key={p}
                onPress={() => setPeriod(p)}
                style={{
                  paddingHorizontal: 14,
                  justifyContent: "center",
                  alignItems: "center",
                  backgroundColor: period === p ? C.gold : "transparent",
                }}
              >
                <Text
                  style={{
                    color: period === p ? C.onGold : C.text,
                    fontWeight: "700",
                    fontSize: 13,
                  }}
                >
                  {p}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>

      <View style={{ gap: 8 }}>
        <Field
          label={t.partnerPlace}
          value={placeText}
          onChange={(x) => {
            setSelectedPlace(null);
            setPlaceText(x);
          }}
          placeholder="City / Town, State, Country"
        />
        {places.length > 0 && !selectedPlace && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {places.map((p) => (
              <Pressable
                key={`${p.lat}:${p.lng}`}
                onPress={() => {
                  setSelectedPlace(p);
                  setPlaceText(p.name);
                  setPlaces([]);
                }}
                style={{
                  backgroundColor: "rgba(243, 197, 86, 0.12)",
                  borderWidth: 1,
                  borderColor: "rgba(243, 197, 86, 0.35)",
                  borderRadius: 10,
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                }}
              >
                <Text style={{ color: "#F6E7B8", fontSize: 11.5 }}>
                  📍 {p.name}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>

      {!!error && (
        <Text style={{ color: "#FFB4AB", fontSize: 12.5 }}>{error}</Text>
      )}

      <Button
        label={busy ? t.submitBusy : t.submitBtn}
        onPress={() => void calculateMatch(false)}
        disabled={busy}
      />

      <RewardedUnlockModal
        visible={unlockOpen}
        language={language}
        title="Unlock Extra Compatibility Check"
        description="You have used today's free compatibility checks. Watch a short video for +1 free check or use 1 Cosmic Credit immediately."
        loading={unlockBusy}
        statusMessage={unlockMsg}
        onConfirm={() => void handleUnlockCompatibility()}
        onUseCredit={() => {
          setUnlockBusy(false);
          setUnlockOpen(false);
          void calculateMatch(true);
        }}
        onOpenStore={
          onOpenStore
            ? () => {
                setUnlockBusy(false);
                setUnlockOpen(false);
                onOpenStore();
              }
            : undefined
        }
        onDismiss={() => {
          setUnlockBusy(false);
          setUnlockOpen(false);
        }}
      />
        </View>
      )}
    </View>
  );
}

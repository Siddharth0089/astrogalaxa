import React, { useEffect, useState } from "react";
import { Image, Pressable, ScrollView, Text, View } from "react-native";
import { Button } from "../components/Button";
import { GoogleSignInButton } from "../components/GoogleSignInButton";
import { apiRequest } from "../../session";
import { getMonetizationCopy } from "../theme/i18n";
import type { Horoscope, Language, PanchangData } from "../types";
import { Field } from "../components/Field";
import { LegalModal, LegalTab } from "../components/LegalModal";
import { s } from "../theme/styles";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const appIcon = require("../../assets/icon.png");

export function LoginScreen({
  email,
  setEmail,
  busy,
  authError,
  language = "English",
  onLogin,
  onGoogleIdToken,
}: {
  email: string;
  setEmail: (email: string) => void;
  busy: boolean;
  authError: string;
  language?: Language;
  onLogin: () => void;
  onGoogleIdToken?: (idToken: string) => void | Promise<void>;
}) {
  const [legalVisible, setLegalVisible] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTab>("terms");
  const [peekSignIdx, setPeekSignIdx] = useState(0);
  const [peekData, setPeekData] = useState<{
    horoscope: Horoscope;
    panchang: PanchangData;
  } | null>(null);
  const lpc = getMonetizationCopy(language).loginPeek;
  const peekSigns = [
    "Aries",
    "Taurus",
    "Gemini",
    "Cancer",
    "Leo",
    "Virgo",
    "Libra",
    "Scorpio",
    "Sagittarius",
    "Capricorn",
    "Aquarius",
    "Pisces",
  ];
  const peekSign = peekSigns[peekSignIdx % peekSigns.length];

  useEffect(() => {
    let active = true;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
    apiRequest(
      `/public/preview?sign=${encodeURIComponent(peekSign)}&language=${encodeURIComponent(language)}&tz=${encodeURIComponent(tz)}`,
      undefined,
      false,
      "GET",
    )
      .then((res) => {
        if (active && res?.horoscope && res?.panchang) {
          setPeekData({ horoscope: res.horoscope, panchang: res.panchang });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [peekSign, language]);

  const openLegal = (tab: LegalTab) => {
    setLegalTab(tab);
    setLegalVisible(true);
  };

  return (
    <ScrollView
      contentContainerStyle={{
        paddingHorizontal: 28,
        paddingTop: 30,
        paddingBottom: 28,
        flexGrow: 1,
      }}
    >
      <View
        style={{
          height: 150,
          alignItems: "center",
          justifyContent: "center",
          marginBottom: 10,
        }}
      >
        <Image
          source={appIcon}
          style={{
            width: 108,
            height: 108,
            borderRadius: 24,
            borderWidth: 1.5,
            borderColor: "rgba(234, 179, 8, 0.4)",
          }}
          resizeMode="cover"
        />
      </View>
      <Text style={s.brand}>Astro Galaxa</Text>
      <Text style={[s.tagline, { marginTop: 8, marginBottom: 44 }]}>
        Your kundli, horoscope and guidance,{"\n"}written in the stars.
      </Text>
      <View style={{ gap: 14 }}>
        <Field
          label="Email address"
          value={email}
          onChange={setEmail}
          placeholder="Enter your email address"
          keyboardType="email-address"
        />
        <Button
          label={busy ? "Sending…" : "Send code"}
          disabled={busy}
          busy={busy}
          onPress={onLogin}
        />
        {!!authError && (
          <View
            style={{
              backgroundColor: "rgba(239, 68, 68, 0.12)",
              borderWidth: 1,
              borderColor: "rgba(239, 68, 68, 0.35)",
              borderRadius: 12,
              paddingVertical: 10,
              paddingHorizontal: 14,
            }}
          >
            <Text
              accessibilityRole="alert"
              style={{ color: "#FCA5A5", fontSize: 13, lineHeight: 18, textAlign: "center" }}
            >
              {authError}
            </Text>
          </View>
        )}
        <Text style={s.helper}>
          We will email you a 6-digit code. No password needed.
        </Text>

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            marginVertical: 4,
          }}
        >
          <View style={{ flex: 1, height: 1, backgroundColor: "rgba(255,255,255,0.12)" }} />
          <Text style={{ color: "#848096", fontSize: 11.5 }}>{lpc.orDivider}</Text>
          <View style={{ flex: 1, height: 1, backgroundColor: "rgba(255,255,255,0.12)" }} />
        </View>

        <GoogleSignInButton
          label={lpc.continueGoogle}
          setupHint={lpc.googleSetupHint}
          busy={busy}
          onIdToken={onGoogleIdToken}
        />
      </View>

      {peekData && (
        <View
          style={[
            s.card,
            {
              marginTop: 18,
              gap: 10,
              borderColor: "rgba(243, 197, 86, 0.28)",
              backgroundColor: "rgba(18, 16, 28, 0.72)",
            },
          ]}
        >
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 8,
            }}
          >
            <Text style={[s.cardTitle, { flex: 1 }]}>{lpc.peekEyebrow}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Switch sign (${peekSign})`}
              onPress={() => setPeekSignIdx((idx) => (idx + 1) % peekSigns.length)}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: "rgba(243, 197, 86, 0.42)",
                backgroundColor: "rgba(243, 197, 86, 0.12)",
              }}
            >
              <Text style={{ color: "#F6E7B8", fontSize: 11, fontWeight: "700" }}>
                {peekSign} ›
              </Text>
            </Pressable>
          </View>

          <Text style={{ color: "#D9D4C8", fontSize: 13.5, lineHeight: 20 }}>
            {peekData.horoscope.text}
          </Text>

          <Text style={{ color: "#9C97B2", fontSize: 11.5, lineHeight: 17 }}>
            {peekData.panchang.tithi} · {peekData.panchang.nakshatra.name} · Rahu Kaal{" "}
            {peekData.panchang.rahuKaal}
          </Text>
          <Text style={{ color: "#E8B64C", fontSize: 11.5, fontWeight: "600" }}>
            {lpc.peekCtaHint}
          </Text>
        </View>
      )}

      <Text style={[s.footer, { marginTop: 28 }]}>
        By continuing you agree to our{" "}
        <Text style={s.link} onPress={() => openLegal("terms")}>
          Terms
        </Text>{" "}
        and{" "}
        <Text style={s.link} onPress={() => openLegal("privacy")}>
          Privacy Policy
        </Text>
      </Text>

      <LegalModal
        visible={legalVisible}
        tab={legalTab}
        onClose={() => setLegalVisible(false)}
        onSwitchTab={setLegalTab}
      />
    </ScrollView>
  );
}

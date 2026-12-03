import React from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { C, disclaimer } from "../theme/colors";
import { s } from "../theme/styles";

export type LegalTab = "terms" | "privacy";

export function LegalModal({
  visible,
  tab,
  onClose,
  onSwitchTab,
}: {
  visible: boolean;
  tab: LegalTab;
  onClose: () => void;
  onSwitchTab: (tab: LegalTab) => void;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(0, 0, 0, 0.84)",
          justifyContent: "center",
          padding: 20,
        }}
      >
        <View
          style={{
            maxHeight: "84%",
            borderRadius: 24,
            borderWidth: 1,
            borderColor: "rgba(243, 197, 86, 0.34)",
            backgroundColor: "#11101C",
            padding: 20,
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
            <Text style={[s.sign, { fontSize: 24 }]}>
              {tab === "terms" ? "Terms of Service" : "Privacy Policy"}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close legal document"
              onPress={onClose}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: "rgba(255,255,255,0.16)",
              }}
            >
              <Text style={{ color: C.text, fontSize: 12, fontWeight: "700" }}>
                Close
              </Text>
            </Pressable>
          </View>

          <View
            style={{
              flexDirection: "row",
              backgroundColor: "rgba(255,255,255,0.05)",
              borderRadius: 12,
              padding: 4,
              gap: 4,
            }}
          >
            {(["terms", "privacy"] as const).map((item) => {
              const active = tab === item;
              return (
                <Pressable
                  key={item}
                  onPress={() => onSwitchTab(item)}
                  style={{
                    flex: 1,
                    paddingVertical: 8,
                    borderRadius: 9,
                    alignItems: "center",
                    backgroundColor: active ? C.gold : "transparent",
                  }}
                >
                  <Text
                    style={{
                      color: active ? C.onGold : C.secondary,
                      fontWeight: "700",
                      fontSize: 12,
                    }}
                  >
                    {item === "terms" ? "Terms of Service" : "Privacy Policy"}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {tab === "terms" ? (
              <View style={{ gap: 10 }}>
                <Text style={{ color: "#EAE3D2", fontSize: 13.5, lineHeight: 20 }}>
                  Welcome to Astro Galaxa. By using our Kundli charts, Daily Horoscopes, Tarot Sanctuary, Compatibility Match, AI Pandit, or Store services, you agree to these Terms.
                </Text>
                <Text style={{ color: C.gold, fontSize: 13, fontWeight: "700" }}>
                  1. Guidance, AI &amp; Entertainment Notice
                </Text>
                <Text style={{ color: C.secondary, fontSize: 13, lineHeight: 19 }}>
                  {disclaimer} Natal charts, Tarot narratives, AI Pandit chats, and Live Guide sessions incorporate automated Vedic calculations and AI-assisted synthesis for personal reflection only.
                </Text>
                <Text style={{ color: C.gold, fontSize: 13, fontWeight: "700" }}>
                  2. Free Tier, Ads, Credits &amp; Cosmic Pass Subscriptions
                </Text>
                <Text style={{ color: C.secondary, fontSize: 13, lineHeight: 19 }}>
                  Core features provide free daily allowances supported by optional Google AdMob ads. Users may optionally unlock extra sessions via rewarded video ads, purchase consumable Cosmic Credits or one-time reports, or subscribe to Cosmic Pass (`premium_pass` monthly/annual) via Google Play Billing.
                </Text>
                <Text style={{ color: C.gold, fontSize: 13, fontWeight: "700" }}>
                  3. Auto-Renewal &amp; Cancellation
                </Text>
                <Text style={{ color: C.secondary, fontSize: 13, lineHeight: 19 }}>
                  Google Play subscriptions automatically renew unless canceled at least 24 hours before the current period ends. You can manage or cancel anytime from Store → Manage Subscription or your Google Play account settings.
                </Text>
                <Text style={{ color: C.gold, fontSize: 13, fontWeight: "700" }}>
                  4. Respectful Conduct
                </Text>
                <Text style={{ color: C.secondary, fontSize: 13, lineHeight: 19 }}>
                  Abusive messages, fraud, chargeback abuse, automated scraping, or attempts to spoof purchase receipts/quotas may result in session revocation or account suspension.
                </Text>
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                <Text style={{ color: "#EAE3D2", fontSize: 13.5, lineHeight: 20 }}>
                  Astro Galaxa respects your privacy and handles personal, birth, billing, and advertising data transparently.
                </Text>
                <Text style={{ color: C.gold, fontSize: 13, fontWeight: "700" }}>
                  1. Data We Collect
                </Text>
                <Text style={{ color: C.secondary, fontSize: 13, lineHeight: 19 }}>
                  We store your email address (and optional Google Sign-In ID), display name, gender, preferred language, optional birth details/coordinates (to calculate your sidereal chart), Tarot journal, chat history, push device token, and Google Play order/purchase tokens (for entitlement verification &amp; anti-fraud).
                </Text>
                <Text style={{ color: C.gold, fontSize: 13, fontWeight: "700" }}>
                  2. Advertising (Google AdMob &amp; Consent)
                </Text>
                <Text style={{ color: C.secondary, fontSize: 13, lineHeight: 19 }}>
                  Free users may see Google AdMob Adaptive Banners, Interstitials, or opt-in Rewarded Videos. AdMob may process your Android Advertising ID (AD_ID) and coarse diagnostic signals subject to your User Messaging Platform (UMP) consent choice, which you can update anytime in Profile → Ad Privacy. Cosmic Pass subscribers are completely ad-free.
                </Text>
                <Text style={{ color: C.gold, fontSize: 13, fontWeight: "700" }}>
                  3. AI Processing &amp; Third-Party Services
                </Text>
                <Text style={{ color: C.secondary, fontSize: 13, lineHeight: 19 }}>
                  Only relevant chart summary placements and conversation text are sent to our AI inference providers to craft responses. We never sell your personal or birth details.
                </Text>
                <Text style={{ color: C.gold, fontSize: 13, fontWeight: "700" }}>
                  4. Export &amp; Permanent Deletion
                </Text>
                <Text style={{ color: C.secondary, fontSize: 13, lineHeight: 19 }}>
                  You can export your complete profile, Kundli, Tarot readings, and messages as JSON or permanently delete your account anytime in Profile &amp; Settings. Support: support@astrogalaxa.com.
                </Text>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

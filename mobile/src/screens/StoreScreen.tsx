import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { apiRequest } from "../../session";
import {
  CREDIT_PACK_PRODUCTS,
  PREMIUM_BASE_PLANS,
  PREMIUM_SUBSCRIPTION_ID,
  REPORT_UNLOCK_PRODUCTS,
} from "../billing/BillingConfig";
import {
  billingManager,
  PENDING_PAYMENT_NOTICE,
  useBillingState,
} from "../billing/BillingManager";
import {
  entitlementService,
  useEntitlements,
} from "../billing/EntitlementService";
import { Button } from "../components/Button";
import { C, disclaimer } from "../theme/colors";
import { s } from "../theme/styles";
import type { UnlockedReportContent } from "../types";

export function StoreScreen({
  authenticated,
  userScope = "default",
  onBack,
  onLoginRequired,
}: {
  authenticated: boolean;
  userScope?: string;
  onBack: () => void;
  onLoginRequired?: () => void;
}) {
  const billing = useBillingState();
  const entitlements = useEntitlements();

  const [reportModal, setReportModal] = useState<UnlockedReportContent | null>(null);
  const [reportLoadingId, setReportLoadingId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    billingManager.setUserScope(userScope);
    void billingManager.initialize({ userId: userScope });
    if (authenticated) {
      void entitlementService.refresh(userScope);
    }
  }, [authenticated, userScope]);

  const requireSignedIn = (): boolean => {
    if (authenticated) return true;
    setLocalError("Please sign in first so purchases link to your account.");
    onLoginRequired?.();
    return false;
  };

  const openUnlockedReport = async (reportId: string) => {
    if (!requireSignedIn() || reportLoadingId) return;
    setLocalError(null);
    setReportLoadingId(reportId);
    try {
      const content = (await apiRequest(
        `/billing/reports/${encodeURIComponent(reportId)}`,
        undefined,
        true,
        "GET",
      )) as UnlockedReportContent;
      setReportModal(content);
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : "Could not load your unlocked report right now.",
      );
    } finally {
      setReportLoadingId(null);
    }
  };

  const isPurchasing = (id: string) => billing.purchasingProductId === id;
  const anyPurchasing = Boolean(billing.purchasingProductId);

  const formattedExpiry = entitlements.premiumExpiresAt
    ? new Date(entitlements.premiumExpiresAt).toLocaleDateString()
    : null;

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[s.page, { paddingBottom: 40, gap: 18 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={onBack}
            style={s.back}
          >
            <Text style={s.backText}>‹</Text>
          </Pressable>
          <Text style={s.headerTitle}>Cosmic Store</Text>
          <View style={{ width: 44 }} />
        </View>

        {/* Active Status & Credit Wallet */}
        <View
          style={{
            borderRadius: 22,
            borderWidth: 1,
            borderColor: entitlements.isPremium
              ? "rgba(232, 182, 76, 0.55)"
              : C.border,
            backgroundColor: entitlements.isPremium
              ? "rgba(232, 182, 76, 0.12)"
              : C.glass,
            padding: 18,
            gap: 10,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <Text style={s.cardTitle}>
              {entitlements.isPremium
                ? "✦ COSMIC PASS ACTIVE"
                : "YOUR SANCTUARY WALLET"}
            </Text>
            <View
              style={{
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 12,
                backgroundColor: "rgba(232, 182, 76, 0.18)",
                borderWidth: 1,
                borderColor: "rgba(232, 182, 76, 0.45)",
              }}
            >
              <Text style={{ color: "#F6E7B8", fontWeight: "700", fontSize: 12 }}>
                {entitlements.creditsBalance}{" "}
                {entitlements.creditsBalance === 1 ? "Credit" : "Credits"}
              </Text>
            </View>
          </View>

          <Text style={{ color: C.text, fontSize: 14.5, lineHeight: 21 }}>
            {entitlements.isPremium
              ? `Ad-free calm, unlimited daily tarot spreads, and ${entitlements.aiDailyLimit} daily AI Pandit questions are unlocked.${formattedExpiry ? ` Renews ${formattedExpiry}.` : ""}`
              : "Explore calm, optional ways to deepen your readings — go ad-free with Cosmic Pass or keep flexible Credits on hand."}
          </Text>

          {entitlements.isPremium && (
            <Pressable
              accessibilityRole="button"
              onPress={() => void billingManager.openManageSubscriptions()}
              style={{ alignSelf: "flex-start", paddingTop: 2 }}
            >
              <Text style={s.link}>Manage Subscription in Google Play →</Text>
            </Pressable>
          )}
        </View>

        {/* Pending / Status / Unavailable Banner */}
        {(billing.pendingProducts.length > 0 ||
          Boolean(billing.statusMessage) ||
          Boolean(localError) ||
          billing.billingUnavailable) && (
          <View
            style={{
              borderRadius: 16,
              borderWidth: 1,
              borderColor: "rgba(243, 197, 86, 0.35)",
              backgroundColor: "rgba(243, 197, 86, 0.09)",
              padding: 14,
              gap: 6,
            }}
          >
            <Text style={{ color: "#F6E7B8", fontSize: 13, lineHeight: 19 }}>
              {localError ||
                billing.statusMessage ||
                (billing.pendingProducts.length > 0
                  ? PENDING_PAYMENT_NOTICE
                  : "Google Play Billing is unavailable right now on this runtime. Store purchases work in the Play-enabled Android build.")}
            </Text>
          </View>
        )}

        {/* Section 1: Cosmic Pass Subscription */}
        <View style={{ gap: 10 }}>
          <Text style={s.cardTitle}>COSMIC PASS • AD-FREE SANCTUARY</Text>
          <View style={[s.card, { gap: 8 }]}>
            <Text style={{ color: C.text, fontWeight: "700", fontSize: 16 }}>
              Everything included in Cosmic Pass
            </Text>
            {[
              "Ad-Free Experience — hides banners & interstitials immediately",
              "Unlimited Tarot Spreads (3-Card, Daily & Yes/No) every day",
              "50 Daily AI Pandit Questions & unlimited compatibility checks",
            ].map((perk) => (
              <Text key={perk} style={{ color: C.secondary, fontSize: 13.5, lineHeight: 20 }}>
                ✦ {perk}
              </Text>
            ))}

            <View style={{ gap: 10, marginTop: 6 }}>
              {PREMIUM_BASE_PLANS.map((meta) => {
                const plan = billing.subscriptionPlans[meta.basePlanId];
                const skuKey = `${PREMIUM_SUBSCRIPTION_ID}:${meta.basePlanId}`;
                const buyingThis = isPurchasing(skuKey);
                const isCurrentPlan =
                  entitlements.isPremium &&
                  entitlements.premiumBasePlanId === meta.basePlanId;
                const priceText = plan.displayPrice
                  ? `${plan.displayPrice} ${meta.periodLabel}`
                  : billing.loadingCatalog
                    ? "Fetching Play price…"
                    : "Play price unavailable";

                return (
                  <View
                    key={meta.basePlanId}
                    style={{
                      borderRadius: 16,
                      borderWidth: 1,
                      borderColor: isCurrentPlan
                        ? C.online
                        : meta.badge
                          ? "rgba(232, 182, 76, 0.55)"
                          : C.border,
                      backgroundColor: "rgba(18, 16, 28, 0.72)",
                      padding: 14,
                      gap: 8,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <Text style={{ color: C.text, fontWeight: "700", fontSize: 15 }}>
                        {meta.title}
                      </Text>
                      {(isCurrentPlan || plan.introBadge || meta.badge) && (
                        <View
                          style={{
                            paddingHorizontal: 8,
                            paddingVertical: 3,
                            borderRadius: 10,
                            backgroundColor: isCurrentPlan
                              ? "rgba(127, 224, 168, 0.16)"
                              : "rgba(232, 182, 76, 0.18)",
                          }}
                        >
                          <Text
                            style={{
                              color: isCurrentPlan ? C.online : C.gold,
                              fontSize: 11,
                              fontWeight: "700",
                            }}
                          >
                            {isCurrentPlan
                              ? "Active"
                              : plan.introBadge || meta.badge}
                          </Text>
                        </View>
                      )}
                    </View>

                    <Text style={{ color: C.secondary, fontSize: 12.5, lineHeight: 18 }}>
                      {meta.subtitle}
                    </Text>

                    <View
                      style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginTop: 2,
                      }}
                    >
                      <Text style={{ color: C.gold, fontWeight: "700", fontSize: 16 }}>
                        {priceText}
                      </Text>

                      <Pressable
                        accessibilityRole="button"
                        disabled={anyPurchasing || isCurrentPlan}
                        onPress={() => {
                          if (!requireSignedIn()) return;
                          setLocalError(null);
                          void billingManager.purchaseSubscription(meta.basePlanId);
                        }}
                        style={{
                          minHeight: 40,
                          paddingHorizontal: 14,
                          borderRadius: 12,
                          backgroundColor: isCurrentPlan
                            ? "rgba(127, 224, 168, 0.18)"
                            : C.gold,
                          alignItems: "center",
                          justifyContent: "center",
                          flexDirection: "row",
                          gap: 6,
                          opacity: anyPurchasing && !buyingThis ? 0.6 : 1,
                        }}
                      >
                        {buyingThis && (
                          <ActivityIndicator size="small" color={C.onGold} />
                        )}
                        <Text
                          style={{
                            color: isCurrentPlan ? C.online : C.onGold,
                            fontWeight: "700",
                            fontSize: 13.5,
                          }}
                        >
                          {isCurrentPlan
                            ? "Subscribed"
                            : plan.hasFreeTrial
                              ? "Start Free Trial"
                              : "Subscribe"}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>

            <Text style={[s.helper, { marginTop: 4 }]}>
              Payment is charged to your Google Play account. Subscriptions auto-renew
              unless canceled at least 24 hours before renewal in Google Play.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => void billingManager.openManageSubscriptions()}
              style={{ alignSelf: "flex-start" }}
            >
              <Text style={s.link}>Manage Subscription →</Text>
            </Pressable>
          </View>
        </View>

        {/* Section 2: Credit Packs (Consumables) */}
        <View style={{ gap: 10 }}>
          <Text style={s.cardTitle}>COSMIC CREDIT PACKS • NO EXPIRY</Text>
          {CREDIT_PACK_PRODUCTS.map((pack) => {
            const storeProduct = billing.products[pack.productId];
            const buyingThis = isPurchasing(pack.productId);
            const isPending = billing.pendingProducts.includes(pack.productId);
            const priceText = storeProduct?.displayPrice
              ? storeProduct.displayPrice
              : billing.loadingCatalog
                ? "Fetching Play price…"
                : "Play price unavailable";

            return (
              <View
                key={pack.productId}
                style={[
                  s.card,
                  {
                    borderColor: pack.badge
                      ? "rgba(232, 182, 76, 0.45)"
                      : C.border,
                    gap: 8,
                  },
                ]}
              >
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: C.text, fontWeight: "700", fontSize: 15.5 }}>
                    {pack.title}
                  </Text>
                  {pack.badge && (
                    <View
                      style={{
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 10,
                        backgroundColor: "rgba(232, 182, 76, 0.18)",
                      }}
                    >
                      <Text style={{ color: C.gold, fontSize: 11, fontWeight: "700" }}>
                        {pack.badge}
                      </Text>
                    </View>
                  )}
                </View>

                <Text style={{ color: C.secondary, fontSize: 13, lineHeight: 19 }}>
                  {pack.subtitle}
                </Text>

                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginTop: 2,
                  }}
                >
                  <Text style={{ color: C.gold, fontWeight: "700", fontSize: 16 }}>
                    {priceText}
                  </Text>

                  <Pressable
                    accessibilityRole="button"
                    disabled={anyPurchasing || isPending}
                    onPress={() => {
                      if (!requireSignedIn()) return;
                      setLocalError(null);
                      void billingManager.purchaseInAppProduct(pack.productId);
                    }}
                    style={{
                      minHeight: 40,
                      paddingHorizontal: 16,
                      borderRadius: 12,
                      backgroundColor: isPending
                        ? "rgba(243, 197, 86, 0.18)"
                        : C.gold,
                      alignItems: "center",
                      justifyContent: "center",
                      flexDirection: "row",
                      gap: 6,
                      opacity: anyPurchasing && !buyingThis ? 0.6 : 1,
                    }}
                  >
                    {buyingThis && (
                      <ActivityIndicator size="small" color={C.onGold} />
                    )}
                    <Text
                      style={{
                        color: isPending ? "#F6E7B8" : C.onGold,
                        fontWeight: "700",
                        fontSize: 13.5,
                      }}
                    >
                      {isPending ? "Pending…" : `Add ${pack.credits} Credits`}
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </View>

        {/* Section 3: One-Time Report Unlocks */}
        <View style={{ gap: 10 }}>
          <Text style={s.cardTitle}>PERSONALIZED VEDIC REPORTS • ONE-TIME</Text>
          {REPORT_UNLOCK_PRODUCTS.map((report) => {
            const storeProduct = billing.products[report.productId];
            const unlocked = entitlements.unlockedReports.includes(report.reportId);
            const isPending = billing.pendingProducts.includes(report.productId);
            const buyingThis = isPurchasing(report.productId);
            const loadingThis = reportLoadingId === report.reportId;
            const priceText = storeProduct?.displayPrice
              ? storeProduct.displayPrice
              : billing.loadingCatalog
                ? "Fetching Play price…"
                : "Play price unavailable";

            return (
              <View key={report.productId} style={[s.card, { gap: 8 }]}>
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <Text
                    style={{
                      color: C.text,
                      fontWeight: "700",
                      fontSize: 15.5,
                      flex: 1,
                    }}
                  >
                    {report.title}
                  </Text>
                  {unlocked && (
                    <View
                      style={{
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 10,
                        backgroundColor: "rgba(127, 224, 168, 0.16)",
                      }}
                    >
                      <Text style={{ color: C.online, fontSize: 11, fontWeight: "700" }}>
                        Unlocked
                      </Text>
                    </View>
                  )}
                </View>

                <Text style={{ color: C.secondary, fontSize: 13, lineHeight: 19 }}>
                  {report.subtitle}
                </Text>

                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginTop: 2,
                  }}
                >
                  <Text style={{ color: C.gold, fontWeight: "700", fontSize: 15.5 }}>
                    {unlocked ? "Lifetime Access" : priceText}
                  </Text>

                  {unlocked ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={loadingThis}
                      onPress={() => void openUnlockedReport(report.reportId)}
                      style={{
                        minHeight: 40,
                        paddingHorizontal: 14,
                        borderRadius: 12,
                        backgroundColor: C.gold,
                        alignItems: "center",
                        justifyContent: "center",
                        flexDirection: "row",
                        gap: 6,
                      }}
                    >
                      {loadingThis && (
                        <ActivityIndicator size="small" color={C.onGold} />
                      )}
                      <Text
                        style={{ color: C.onGold, fontWeight: "700", fontSize: 13.5 }}
                      >
                        Read Report →
                      </Text>
                    </Pressable>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      disabled={anyPurchasing || isPending}
                      onPress={() => {
                        if (!requireSignedIn()) return;
                        setLocalError(null);
                        void billingManager.purchaseInAppProduct(report.productId);
                      }}
                      style={{
                        minHeight: 40,
                        paddingHorizontal: 14,
                        borderRadius: 12,
                        backgroundColor: isPending
                          ? "rgba(243, 197, 86, 0.18)"
                          : C.gold,
                        alignItems: "center",
                        justifyContent: "center",
                        flexDirection: "row",
                        gap: 6,
                        opacity: anyPurchasing && !buyingThis ? 0.6 : 1,
                      }}
                    >
                      {buyingThis && (
                        <ActivityIndicator size="small" color={C.onGold} />
                      )}
                      <Text
                        style={{
                          color: isPending ? "#F6E7B8" : C.onGold,
                          fontWeight: "700",
                          fontSize: 13.5,
                        }}
                      >
                        {isPending ? "Pending…" : "Unlock Report"}
                      </Text>
                    </Pressable>
                  )}
                </View>
              </View>
            );
          })}
        </View>

        {/* Restore & Management Actions */}
        <View style={{ gap: 10 }}>
          <Button
            label={billing.restoring ? "Restoring Purchases…" : "Restore Purchases"}
            disabled={billing.restoring || anyPurchasing}
            variant="glass"
            onPress={() => {
              setLocalError(null);
              void billingManager.syncPurchases({ silent: false });
            }}
          />
          <Button
            label="Manage Subscription on Google Play"
            variant="glass"
            onPress={() => void billingManager.openManageSubscriptions()}
          />
        </View>

        <Text style={s.disclaimer}>{disclaimer}</Text>
      </ScrollView>

      {/* Unlocked Report Reader Modal */}
      <Modal
        visible={Boolean(reportModal)}
        transparent
        animationType="slide"
        onRequestClose={() => setReportModal(null)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(6, 5, 14, 0.92)",
            paddingTop: 48,
            paddingHorizontal: 20,
            paddingBottom: 24,
          }}
        >
          <View
            style={{
              flex: 1,
              borderRadius: 24,
              borderWidth: 1,
              borderColor: "rgba(232, 182, 76, 0.42)",
              backgroundColor: "#141221",
              padding: 20,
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
              <Text style={s.cardTitle}>✦ PERSONALIZED DOSSIER</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setReportModal(null)}
                style={{ paddingHorizontal: 10, paddingVertical: 6 }}
              >
                <Text style={s.link}>Close</Text>
              </Pressable>
            </View>

            <Text
              style={{
                color: C.text,
                fontSize: 24,
                fontFamily: "CormorantGaramond_700Bold",
                lineHeight: 30,
              }}
            >
              {reportModal?.title}
            </Text>
            {!!reportModal?.subtitle && (
              <Text style={{ color: C.secondary, fontSize: 13.5, lineHeight: 20 }}>
                {reportModal.subtitle}
              </Text>
            )}

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ gap: 14, paddingVertical: 8 }}
            >
              {reportModal?.sections.map((section) => (
                <View
                  key={section.heading}
                  style={{
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: C.border,
                    backgroundColor: "rgba(255, 255, 255, 0.04)",
                    padding: 14,
                    gap: 6,
                  }}
                >
                  <Text
                    style={{
                      color: C.gold,
                      fontWeight: "700",
                      fontSize: 14.5,
                    }}
                  >
                    {section.heading}
                  </Text>
                  <Text style={{ color: C.text, fontSize: 14, lineHeight: 22 }}>
                    {section.body}
                  </Text>
                </View>
              ))}
            </ScrollView>

            <Button label="Done Reading" onPress={() => setReportModal(null)} />
          </View>
        </View>
      </Modal>
    </View>
  );
}

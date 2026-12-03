import React from "react";
import { ActivityIndicator, Modal, Pressable, Text, View } from "react-native";
import { useEntitlements } from "../billing/EntitlementService";
import { C } from "../theme/colors";
import { getMonetizationCopy } from "../theme/i18n";
import type { Language } from "../types";

export function RewardedUnlockModal({
  visible,
  title,
  description,
  primaryLabel,
  creditLabel,
  dismissLabel,
  language = "English",
  loading = false,
  creditLoading = false,
  statusMessage = "",
  onConfirm,
  onUseCredit,
  onOpenStore,
  onDismiss,
}: {
  visible: boolean;
  title: string;
  description: string;
  primaryLabel?: string;
  creditLabel?: string;
  dismissLabel?: string;
  language?: Language;
  loading?: boolean;
  creditLoading?: boolean;
  statusMessage?: string;
  onConfirm: () => void;
  onUseCredit?: () => void;
  onOpenStore?: () => void;
  onDismiss: () => void;
}) {
  const { creditsBalance, isPremium } = useEntitlements();
  const u = getMonetizationCopy(language).unlock;
  const resolvedPrimaryLabel = primaryLabel || u.watchVideoDefault;
  const resolvedDismissLabel = dismissLabel || u.maybeLater;
  const hasCredits = creditsBalance > 0;
  const busy = loading || creditLoading;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onDismiss}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(6, 5, 14, 0.82)",
          justifyContent: "center",
          alignItems: "center",
          padding: 24,
        }}
      >
        <View
          style={{
            width: "100%",
            maxWidth: 388,
            borderRadius: 24,
            borderWidth: 1,
            borderColor: "rgba(243, 197, 86, 0.36)",
            backgroundColor: "#141221",
            padding: 22,
            gap: 13,
            shadowColor: C.gold,
            shadowOffset: { width: 0, height: 6 },
            shadowOpacity: 0.16,
            shadowRadius: 20,
            elevation: 8,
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
                letterSpacing: 1.4,
                textTransform: "uppercase",
              }}
            >
              ✦ {u.eyebrow.replace(/^✦\s*/, "")}
            </Text>

            <View
              style={{
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: hasCredits
                  ? "rgba(243, 197, 86, 0.45)"
                  : "rgba(255, 255, 255, 0.16)",
                backgroundColor: hasCredits
                  ? "rgba(243, 197, 86, 0.12)"
                  : "rgba(255, 255, 255, 0.05)",
              }}
            >
              <Text
                style={{
                  color: hasCredits ? "#F6E7B8" : C.secondary,
                  fontSize: 11,
                  fontWeight: "600",
                }}
              >
                {u.creditUnit(creditsBalance)}
              </Text>
            </View>
          </View>

          <Text
            style={{
              color: "#F7F3EA",
              fontSize: 22,
              fontFamily: "CormorantGaramond_700Bold",
              lineHeight: 28,
            }}
          >
            {title}
          </Text>

          <Text
            style={{
              color: "#D9D4C8",
              fontSize: 14,
              lineHeight: 21,
            }}
          >
            {description}
          </Text>

          {!!statusMessage && (
            <View
              style={{
                borderRadius: 12,
                borderWidth: 1,
                borderColor: "rgba(243, 197, 86, 0.25)",
                backgroundColor: "rgba(243, 197, 86, 0.08)",
                paddingHorizontal: 12,
                paddingVertical: 9,
              }}
            >
              <Text style={{ color: "#F6E7B8", fontSize: 12.5, lineHeight: 18 }}>
                {statusMessage}
              </Text>
            </View>
          )}

          <View style={{ gap: 9, marginTop: 2 }}>
            {hasCredits && onUseCredit && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  creditLabel || u.useCreditDefault(creditsBalance)
                }
                disabled={busy}
                onPress={onUseCredit}
                style={{
                  minHeight: 50,
                  borderRadius: 14,
                  backgroundColor: C.gold,
                  alignItems: "center",
                  justifyContent: "center",
                  flexDirection: "row",
                  gap: 8,
                  paddingHorizontal: 16,
                  opacity: busy ? 0.72 : 1,
                }}
              >
                {creditLoading && (
                  <ActivityIndicator size="small" color={C.onGold} />
                )}
                <Text
                  style={{ color: C.onGold, fontWeight: "700", fontSize: 15 }}
                >
                  {creditLoading
                    ? u.unlocking
                    : creditLabel || u.useCreditDefault(creditsBalance)}
                </Text>
              </Pressable>
            )}

            {!isPremium && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={resolvedPrimaryLabel}
                disabled={busy}
                onPress={onConfirm}
                style={{
                  minHeight: 48,
                  borderRadius: 14,
                  backgroundColor:
                    hasCredits && onUseCredit
                      ? "rgba(243, 197, 86, 0.14)"
                      : C.gold,
                  borderWidth: hasCredits && onUseCredit ? 1 : 0,
                  borderColor: "rgba(243, 197, 86, 0.42)",
                  alignItems: "center",
                  justifyContent: "center",
                  flexDirection: "row",
                  gap: 8,
                  paddingHorizontal: 16,
                  opacity: busy ? 0.72 : 1,
                }}
              >
                {loading && (
                  <ActivityIndicator
                    size="small"
                    color={hasCredits && onUseCredit ? "#F6E7B8" : C.onGold}
                  />
                )}
                <Text
                  style={{
                    color: hasCredits && onUseCredit ? "#F6E7B8" : C.onGold,
                    fontWeight: "700",
                    fontSize: 14.5,
                  }}
                >
                  {loading ? u.preparingVideo : resolvedPrimaryLabel}
                </Text>
              </Pressable>
            )}

            {onOpenStore && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Get Credits or Go Ad-Free"
                disabled={busy}
                onPress={onOpenStore}
                style={{
                  minHeight: 44,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: "rgba(243, 197, 86, 0.34)",
                  backgroundColor: "rgba(243, 197, 86, 0.08)",
                  alignItems: "center",
                  justifyContent: "center",
                  paddingHorizontal: 14,
                }}
              >
                <Text
                  style={{ color: C.gold, fontWeight: "700", fontSize: 13.5 }}
                >
                  {hasCredits
                    ? u.visitStoreWithCredits
                    : u.visitStoreNoCredits}
                </Text>
              </Pressable>
            )}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={resolvedDismissLabel}
              onPress={onDismiss}
              style={{
                minHeight: 42,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: "rgba(255, 255, 255, 0.14)",
                backgroundColor: "rgba(255, 255, 255, 0.03)",
                alignItems: "center",
                justifyContent: "center",
                paddingHorizontal: 16,
              }}
            >
              <Text
                style={{ color: C.secondary, fontWeight: "600", fontSize: 13.5 }}
              >
                {resolvedDismissLabel}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

import React from "react";
import { ActivityIndicator, Modal, Pressable, Text, View } from "react-native";
import { useEntitlements } from "../billing/EntitlementService";
import { C } from "../theme/colors";

export function RewardedUnlockModal({
  visible,
  title,
  description,
  primaryLabel = "Watch Short Video for +1 Free",
  creditLabel,
  dismissLabel = "Maybe Later",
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
  loading?: boolean;
  creditLoading?: boolean;
  statusMessage?: string;
  onConfirm: () => void;
  onUseCredit?: () => void;
  onOpenStore?: () => void;
  onDismiss: () => void;
}) {
  const { creditsBalance, isPremium } = useEntitlements();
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
              ✦ Cosmic Unlock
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
                {creditsBalance} {creditsBalance === 1 ? "Credit" : "Credits"}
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
                  creditLabel || `Use 1 Credit (${creditsBalance} left)`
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
                    ? "Unlocking…"
                    : creditLabel ||
                      `✦ Use 1 Credit Instantly (${creditsBalance} left)`}
                </Text>
              </Pressable>
            )}

            {!isPremium && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={primaryLabel}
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
                  {loading ? "Preparing video…" : primaryLabel}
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
                    ? "Visit Cosmic Store (Credits & Ad-Free)"
                    : "Get Credits / Go Ad-Free →"}
                </Text>
              </Pressable>
            )}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={dismissLabel}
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
                {dismissLabel}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

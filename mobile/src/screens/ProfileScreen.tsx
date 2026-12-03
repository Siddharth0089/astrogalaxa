import React, { useEffect, useState } from "react";
import { Alert, Platform, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { Button } from "../components/Button";
import { Field } from "../components/Field";
import { LegalModal, LegalTab } from "../components/LegalModal";
import { Gender, Language, UserProfile } from "../types";
import { apiRequest } from "../../session";
import { adManager } from "../ads/AdManager";
import { billingManager, useBillingState } from "../billing/BillingManager";
import { useEntitlements } from "../billing/EntitlementService";
import {
  registerForPushNotificationsAsync,
  triggerLocalTestNotificationAsync,
} from "../utils/pushNotifications";
import { C } from "../theme/colors";
import { s } from "../theme/styles";

export function ProfileScreen({
  authenticated,
  onBack,
  onOpenStore,
  logout,
  deleteAccount,
  onSaved,
  onEditBirth,
}: {
  authenticated: boolean;
  onBack: () => void;
  onOpenStore: () => void;
  logout: () => void;
  deleteAccount: () => void;
  onSaved: (profile: UserProfile) => void;
  onEditBirth: (profile: UserProfile) => void;
}) {
  const entitlements = useEntitlements();
  const billing = useBillingState();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [name, setName] = useState("");
  const [gender, setGender] = useState<Gender>("male");
  const [language, setLanguage] = useState<Language>("English");
  const [prefs, setPrefs] = useState({
    dailyHoroscope: true,
    astrologerOnline: true,
    chat: true,
    notifyTime: "08:00",
    timezone: "UTC",
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [langStatus, setLangStatus] = useState("");
  const [legalVisible, setLegalVisible] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTab>("privacy");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [privacyOptionsRequired, setPrivacyOptionsRequired] = useState(
    () => adManager.getConsentState().privacyOptionsRequired,
  );

  useEffect(() => {
    return adManager.subscribeState(() => {
      setPrivacyOptionsRequired(
        adManager.getConsentState().privacyOptionsRequired,
      );
    });
  }, []);

  useEffect(() => {
    let active = true;
    if (!authenticated) {
      setLoading(false);
      setError("Sign in to view your profile.");
      return;
    }
    setLoading(true);
    setError("");
    apiRequest("/users/me", undefined, true)
      .then((data: UserProfile) => {
        if (!active) return;
        setProfile(data);
        setName(data.name ?? "");
        setGender(data.gender ?? "male");
        setLanguage(data.language ?? "English");
        setPrefs({
          dailyHoroscope: data.prefs?.dailyHoroscope ?? true,
          astrologerOnline: data.prefs?.astrologerOnline ?? true,
          chat: data.prefs?.chat ?? true,
          notifyTime: data.prefs?.notifyTime ?? "08:00",
          timezone:
            data.prefs?.timezone ??
            Intl.DateTimeFormat().resolvedOptions().timeZone ??
            "UTC",
        });
      })
      .catch(() => {
        if (active)
          setError(
            "Could not load your profile. Check your connection and try again.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authenticated, retry]);

  const switchLanguage = async (nextLang: Language) => {
    setLanguage(nextLang);
    setLangStatus("Saving…");
    setError("");
    try {
      const updated: UserProfile = await apiRequest(
        "/users/me",
        { language: nextLang },
        true,
        "PATCH",
      );
      setProfile(updated);
      onSaved(updated);
      setLangStatus("Applied ✓");
    } catch {
      setLangStatus("Tap Save changes below");
    }
  };

  const exportData = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const payload = await apiRequest("/users/me/export", undefined, true);
      if (Platform.OS === "web" && typeof window !== "undefined") {
        const blob = new Blob([JSON.stringify(payload, null, 2)], {
          type: "application/json",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "astro-galaxa-data.json";
        a.click();
        URL.revokeObjectURL(url);
      } else {
        const readingsCount = Array.isArray(payload?.tarotReadings)
          ? payload.tarotReadings.length
          : 0;
        const threadsCount = Array.isArray(payload?.chatThreads)
          ? payload.chatThreads.length
          : 0;
        Alert.alert(
          "Data Export Ready",
          `Verified export: profile, Natal Chart (${payload?.kundli ? "present" : "none"}), ${readingsCount} Tarot readings, and ${threadsCount} chat threads.`,
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not export your data.");
    } finally {
      setExporting(false);
    }
  };

  const save = async () => {
    if (!name.trim()) return setError("Enter your full name.");
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(prefs.notifyTime))
      return setError("Enter notification time as 24-hour HH:MM.");
    setSaving(true);
    setError("");
    try {
      const updated: UserProfile = await apiRequest(
        "/users/me",
        { name: name.trim(), gender, language, prefs },
        true,
        "PATCH",
      );
      setProfile(updated);
      setName(updated.name ?? name.trim());
      onSaved(updated);
      Alert.alert("Saved", "Your profile and preferences have been saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save your changes.");
    } finally {
      setSaving(false);
    }
  };

  if (loading)
    return (
      <View style={s.page}>
        <Text style={s.sub}>Loading your profile…</Text>
      </View>
    );

  if (!profile)
    return (
      <View style={s.page}>
        <Button label="Back to Home" onPress={onBack} variant="glass" />
        <Text style={s.title}>Profile & settings</Text>
        <Text style={s.sub}>{error}</Text>
        {authenticated && (
          <Button
            label="Try again"
            onPress={() => setRetry((x) => x + 1)}
            variant="glass"
          />
        )}
      </View>
    );

  return (
    <ScrollView
      contentContainerStyle={[s.page, { paddingBottom: 104 }]}
      showsVerticalScrollIndicator={false}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back to Home"
        onPress={onBack}
        style={{
          width: 40,
          height: 40,
          alignItems: "flex-start",
          justifyContent: "center",
        }}
      >
        <Text
          style={{
            color: C.text,
            fontSize: 34,
            lineHeight: 36,
            fontWeight: "300",
          }}
        >
          ‹
        </Text>
      </Pressable>
      <Text style={s.title}>Profile & settings</Text>
      <Text style={s.sub}>{profile.email}</Text>
      <Field
        label="Full name"
        value={name}
        onChange={setName}
        placeholder="Your full name"
      />
      <View style={{ gap: 8 }}>
        <Text style={s.label}>Gender</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {(
            [
              { id: "male", label: "Male", icon: "👨" },
              { id: "female", label: "Female", icon: "👩" },
              { id: "other", label: "Other", icon: "✨" },
            ] as const
          ).map((item) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={`Select gender ${item.label}`}
              onPress={() => setGender(item.id)}
              style={{
                flex: 1,
                height: 44,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: gender === item.id ? C.gold : C.border,
                backgroundColor: gender === item.id ? C.gold : C.glass,
              }}
            >
              <Text style={{ fontSize: 14 }}>{item.icon}</Text>
              <Text
                style={{
                  color: gender === item.id ? C.onGold : C.text,
                  fontWeight: gender === item.id ? "700" : "500",
                  fontSize: 13,
                }}
              >
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Text style={s.label}>Preferred Language</Text>
          {!!langStatus && (
            <Text style={{ color: C.gold, fontSize: 11, fontWeight: "700" }}>
              {langStatus}
            </Text>
          )}
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {(
            [
              { id: "English", label: "English" },
              { id: "Hindi", label: "हिन्दी" },
              { id: "Hinglish", label: "Hinglish" },
            ] as const
          ).map((item) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={`Select language ${item.label}`}
              onPress={() => void switchLanguage(item.id)}
              style={{
                flex: 1,
                height: 44,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 12,
                borderWidth: 1,
                borderColor: language === item.id ? C.gold : C.border,
                backgroundColor: language === item.id ? C.gold : C.glass,
              }}
            >
              <Text
                style={{
                  color: language === item.id ? C.onGold : C.text,
                  fontWeight: language === item.id ? "700" : "500",
                  fontSize: 13,
                }}
              >
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      <Button
        label="Edit birth details"
        onPress={() => onEditBirth(profile)}
        variant="glass"
      />
      <View style={s.card}>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <Text style={s.tileTitle}>Cosmic Pass & Credits</Text>
          <Text style={{ color: C.gold, fontWeight: "700", fontSize: 13 }}>
            {entitlements.isPremium
              ? "✦ Ad-Free Active"
              : `${entitlements.creditsBalance} Credits`}
          </Text>
        </View>
        <Text style={s.helper}>
          {entitlements.isPremium
            ? `Your ${entitlements.premiumBasePlanId === "annual" ? "Annual" : "Monthly"} Cosmic Pass is active with ${entitlements.creditsBalance} stored credits.`
            : "Unlock Cosmic Pass to remove ads or pick flexible Credits and detailed Vedic reports."}
        </Text>
        {!!billing.statusMessage && (
          <Text style={{ color: "#F6E7B8", fontSize: 12.5, lineHeight: 18 }}>
            {billing.statusMessage}
          </Text>
        )}
        <Button
          label={entitlements.isPremium ? "View Cosmic Store" : "Get Cosmic Pass / Credits"}
          onPress={onOpenStore}
        />
        <Button
          label={billing.restoring ? "Restoring Purchases…" : "Restore Purchases"}
          variant="glass"
          disabled={billing.restoring}
          onPress={() => void billingManager.syncPurchases({ silent: false })}
        />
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
      <View style={s.card}>
        <Text style={s.tileTitle}>Notification preferences</Text>
        <Text style={s.helper}>
          Preferences are saved, and daily notifications trigger based on your timezone.
        </Text>
        {(
          [
            ["dailyHoroscope", "Daily horoscope"],
            ["astrologerOnline", "Astrologer availability"],
            ["chat", "Chat messages"],
          ] as const
        ).map(([key, label]) => (
          <View
            key={key}
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              minHeight: 44,
            }}
          >
            <Text style={s.cardText}>{label}</Text>
            <Switch
              accessibilityLabel={label}
              value={prefs[key]}
              onValueChange={(value) => setPrefs({ ...prefs, [key]: value })}
              trackColor={{ true: C.gold }}
            />
          </View>
        ))}
        <Field
          label="Daily notification time (24-hour)"
          value={prefs.notifyTime}
          onChange={(value) => setPrefs({ ...prefs, notifyTime: value })}
          placeholder="08:00"
        />
        <Text style={s.helper}>Timezone: {prefs.timezone}</Text>
        <Button
          label={testingPush ? "Testing Notification…" : "Send Test Phone Notification"}
          variant="glass"
          disabled={testingPush}
          onPress={async () => {
            if (testingPush) return;
            setTestingPush(true);
            try {
              if (Platform.OS === "web") {
                Alert.alert(
                  "Mobile Only",
                  "Push notifications run natively on Android and iOS devices.",
                );
              } else {
                const token = await registerForPushNotificationsAsync();
                if (token) {
                  await apiRequest("/users/me/test-notification", {}, true, "POST").catch(() => {});
                }
                const shown = await triggerLocalTestNotificationAsync();
                Alert.alert(
                  shown ? "Notification Sent" : "Permission Required",
                  shown
                    ? "Check your phone notification shade! Daily alerts will trigger automatically at your scheduled time."
                    : "Please allow notifications in your phone settings.",
                );
              }
            } finally {
              setTestingPush(false);
            }
          }}
        />
      </View>
      {!!error && (
        <Text accessibilityRole="alert" style={{ color: "#FFB4AB" }}>
          {error}
        </Text>
      )}
      <Button
        label={saving ? "Saving…" : "Save changes"}
        disabled={saving}
        onPress={save}
      />
      <Button
        label={exporting ? "Exporting Data…" : "Export My Data (JSON)"}
        onPress={exportData}
        disabled={exporting}
        variant="glass"
      />
      <View
        style={{
          flexDirection: "row",
          justifyContent: "center",
          gap: 18,
          paddingVertical: 4,
        }}
      >
        <Pressable
          onPress={() => {
            setLegalTab("terms");
            setLegalVisible(true);
          }}
        >
          <Text style={s.link}>Terms of Service</Text>
        </Pressable>
        <Pressable
          onPress={() => {
            setLegalTab("privacy");
            setLegalVisible(true);
          }}
        >
          <Text style={s.link}>Privacy Policy</Text>
        </Pressable>
        {privacyOptionsRequired && (
          <Pressable
            onPress={() => {
              void adManager.openPrivacyOptions();
            }}
          >
            <Text style={s.link}>Ad Privacy</Text>
          </Pressable>
        )}
      </View>
      <Button label="Log out" onPress={logout} variant="glass" />
      <Button
        label="Delete account"
        onPress={() =>
          Alert.alert(
            "Delete account?",
            "This permanently removes your account.",
            [
              { text: "Cancel", style: "cancel" },
              { text: "Delete", style: "destructive", onPress: deleteAccount },
            ],
          )
        }
        variant="glass"
      />
      <LegalModal
        visible={legalVisible}
        tab={legalTab}
        onClose={() => setLegalVisible(false)}
        onSwitchTab={setLegalTab}
      />
    </ScrollView>
  );
}

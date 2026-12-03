import * as Google from "expo-auth-session/providers/google";
import * as WebBrowser from "expo-web-browser";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { C } from "../theme/colors";

WebBrowser.maybeCompleteAuthSession();

const GOOGLE_WEB_CLIENT_ID = (
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || ""
).trim();
const GOOGLE_ANDROID_CLIENT_ID = (
  process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || ""
).trim();
const GOOGLE_IOS_CLIENT_ID = (
  process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || ""
).trim();

const HAS_GOOGLE_CLIENT = Boolean(
  GOOGLE_WEB_CLIENT_ID || GOOGLE_ANDROID_CLIENT_ID || GOOGLE_IOS_CLIENT_ID,
);

function ConfiguredGoogleButton({
  label,
  busy,
  onIdToken,
}: {
  label: string;
  busy: boolean;
  onIdToken: (idToken: string) => void | Promise<void>;
}) {
  const [request, response, promptAsync] = Google.useIdTokenAuthRequest({
    ...(GOOGLE_WEB_CLIENT_ID ? { webClientId: GOOGLE_WEB_CLIENT_ID } : {}),
    ...(GOOGLE_ANDROID_CLIENT_ID
      ? { androidClientId: GOOGLE_ANDROID_CLIENT_ID }
      : {}),
    ...(GOOGLE_IOS_CLIENT_ID ? { iosClientId: GOOGLE_IOS_CLIENT_ID } : {}),
  });

  useEffect(() => {
    if (response?.type === "success") {
      const token =
        response.authentication?.idToken || response.params?.id_token;
      if (typeof token === "string" && token.length > 10) {
        void onIdToken(token);
      }
    }
  }, [response, onIdToken]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy || !request}
      onPress={() => void promptAsync()}
      style={{
        minHeight: 48,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: "rgba(255, 255, 255, 0.22)",
        backgroundColor: "rgba(255, 255, 255, 0.08)",
        alignItems: "center",
        justifyContent: "center",
        flexDirection: "row",
        gap: 10,
        paddingHorizontal: 16,
        opacity: busy || !request ? 0.65 : 1,
      }}
    >
      {busy ? (
        <ActivityIndicator size="small" color={C.gold} />
      ) : (
        <Text style={{ color: C.gold, fontWeight: "800", fontSize: 15 }}>G</Text>
      )}
      <Text style={{ color: C.text, fontWeight: "700", fontSize: 14.5 }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function GoogleSignInButton({
  label,
  setupHint,
  busy,
  onIdToken,
}: {
  label: string;
  setupHint: string;
  busy: boolean;
  onIdToken?: (idToken: string) => void | Promise<void>;
}) {
  const [showHint, setShowHint] = useState(false);

  if (HAS_GOOGLE_CLIENT && onIdToken) {
    return (
      <ConfiguredGoogleButton
        label={label}
        busy={busy}
        onIdToken={onIdToken}
      />
    );
  }

  return (
    <View style={{ gap: 6 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        disabled={busy}
        onPress={() => setShowHint((v) => !v)}
        style={{
          minHeight: 48,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: "rgba(255, 255, 255, 0.18)",
          backgroundColor: "rgba(255, 255, 255, 0.05)",
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "row",
          gap: 10,
          paddingHorizontal: 16,
          opacity: busy ? 0.65 : 1,
        }}
      >
        <Text style={{ color: C.gold, fontWeight: "800", fontSize: 15 }}>G</Text>
        <Text style={{ color: C.text, fontWeight: "700", fontSize: 14.5 }}>
          {label}
        </Text>
      </Pressable>
      {showHint && (
        <Text style={{ color: C.secondary, fontSize: 12, lineHeight: 17 }}>
          {setupHint}
        </Text>
      )}
    </View>
  );
}

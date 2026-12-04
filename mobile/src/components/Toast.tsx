import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, Platform, Text, View } from "react-native";
import { C } from "../theme/colors";

type ToastListener = (message: string) => void;
const listeners = new Set<ToastListener>();

export function showToast(message: string): void {
  const trimmed = message.trim();
  if (!trimmed) return;
  for (const listener of listeners) {
    listener(trimmed);
  }
}

export function ToastHost({ bottomOffset = 88 }: { bottomOffset?: number }) {
  const [message, setMessage] = useState<string | null>(null);
  const anim = useRef(new Animated.Value(0)).current;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nativeDriver = Platform.OS !== "web";

  useEffect(() => {
    const handler: ToastListener = (msg) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      setMessage(msg);
      anim.setValue(0);
      Animated.timing(anim, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: nativeDriver,
      }).start();
      timerRef.current = setTimeout(() => {
        Animated.timing(anim, {
          toValue: 0,
          duration: 220,
          useNativeDriver: nativeDriver,
        }).start(({ finished }) => {
          if (finished) setMessage(null);
        });
      }, 2600);
    };

    listeners.add(handler);
    return () => {
      listeners.delete(handler);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [anim, nativeDriver]);

  if (!message) return null;

  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        bottom: bottomOffset,
        left: 20,
        right: 20,
        alignItems: "center",
        zIndex: 80,
      }}
    >
      <Animated.View
        style={{
          paddingHorizontal: 18,
          paddingVertical: 10,
          borderRadius: 999,
          backgroundColor: "rgba(19, 22, 41, 0.94)",
          borderWidth: 1,
          borderColor: C.borderGold,
          shadowColor: "#000",
          shadowOffset: { width: 0, height: 8 },
          shadowOpacity: 0.45,
          shadowRadius: 16,
          elevation: 8,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          opacity: anim,
          transform: [
            {
              translateY: anim.interpolate({
                inputRange: [0, 1],
                outputRange: [12, 0],
              }),
            },
          ],
        }}
      >
        <Text style={{ color: C.gold, fontSize: 12 }}>✦</Text>
        <Text style={{ color: C.text, fontSize: 12.5, fontWeight: "600" }}>
          {message}
        </Text>
      </Animated.View>
    </View>
  );
}

export function ScreenFadeView({
  screenKey,
  children,
}: {
  screenKey: string;
  children: React.ReactNode;
}) {
  const anim = useRef(new Animated.Value(1)).current;
  const nativeDriver = Platform.OS !== "web";

  useEffect(() => {
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: nativeDriver,
    }).start();
  }, [screenKey, anim, nativeDriver]);

  return (
    <Animated.View
      style={{
        flex: 1,
        opacity: anim,
        transform: [
          {
            translateY: anim.interpolate({
              inputRange: [0, 1],
              outputRange: [8, 0],
            }),
          },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}

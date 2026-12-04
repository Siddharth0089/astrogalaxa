import React, { useEffect, useMemo, useRef } from "react";
import {
  Animated,
  Easing,
  Platform,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import Svg, { Circle, Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { C } from "../theme/colors";

type StarSpec = {
  id: number;
  xRatio: number;
  yRatio: number;
  size: number;
  duration: number;
  delay: number;
};

// CSS `ease-in-out` cubic bezier matching `.star-dot` in astrology_app_ui_prototype.html
const CSS_EASE_IN_OUT = Easing.bezier(0.42, 0, 0.58, 1);

const StarDot = React.memo(function StarDot({
  star,
  screenWidth,
  screenHeight,
}: {
  star: StarSpec;
  screenWidth: number;
  screenHeight: number;
}) {
  const nativeDriver = Platform.OS !== "web";
  const half = star.duration / 2;
  const phasePos = (star.delay % star.duration) / star.duration; // [0, 1)
  const initialProgress =
    phasePos < 0.5 ? phasePos / 0.5 : 1 - (phasePos - 0.5) / 0.5;

  const progress = useRef(new Animated.Value(initialProgress)).current;

  useEffect(() => {
    let active = true;
    let initialAnim: Animated.CompositeAnimation | null = null;
    let loopAnim: Animated.CompositeAnimation | null = null;

    const createLoop = () =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(progress, {
            toValue: 1,
            duration: half,
            easing: CSS_EASE_IN_OUT,
            useNativeDriver: nativeDriver,
          }),
          Animated.timing(progress, {
            toValue: 0,
            duration: half,
            easing: CSS_EASE_IN_OUT,
            useNativeDriver: nativeDriver,
          }),
        ]),
      );

    if (phasePos < 0.5) {
      const remainingRise = Math.max(16, (1 - initialProgress) * half);
      initialAnim = Animated.sequence([
        Animated.timing(progress, {
          toValue: 1,
          duration: remainingRise,
          easing: CSS_EASE_IN_OUT,
          useNativeDriver: nativeDriver,
        }),
        Animated.timing(progress, {
          toValue: 0,
          duration: half,
          easing: CSS_EASE_IN_OUT,
          useNativeDriver: nativeDriver,
        }),
      ]);
    } else {
      const remainingFall = Math.max(16, initialProgress * half);
      initialAnim = Animated.timing(progress, {
        toValue: 0,
        duration: remainingFall,
        easing: CSS_EASE_IN_OUT,
        useNativeDriver: nativeDriver,
      });
    }

    initialAnim.start(({ finished }) => {
      if (!active || !finished) return;
      loopAnim = createLoop();
      loopAnim.start();
    });

    return () => {
      active = false;
      initialAnim?.stop();
      loopAnim?.stop();
    };
  }, [half, initialProgress, nativeDriver, phasePos, progress]);

  const opacity = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.2, 0.95],
  });

  const scale = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.85, 1.2],
  });

  return (
    <Animated.View
      style={[
        styles.star,
        {
          left: star.xRatio * screenWidth,
          top: star.yRatio * screenHeight,
          width: star.size,
          height: star.size,
          borderRadius: star.size / 2,
          backgroundColor: "#F8FAFC",
          opacity,
          transform: [{ scale }],
        },
      ]}
    />
  );
});

function createPrng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function Galaxy({ children }: { children: React.ReactNode }) {
  const dims = useWindowDimensions();
  const w = dims.width > 0 ? dims.width : 410;
  const h = dims.height > 0 ? dims.height : 850;

  // Organic non-linear starfield matching astrology_app_ui_prototype.html (42 #F8FAFC stars)
  const stars = useMemo<StarSpec[]>(() => {
    const rand = createPrng(20261204);
    const list: StarSpec[] = [];
    const count = 42;
    for (let i = 0; i < count; i++) {
      const xRatio = rand();
      const yRatio = rand();
      const size = Number((1 + rand() * 2).toFixed(1));
      const duration = Math.round((2.5 + rand() * 3.5) * 1000);
      const delay = Math.round(rand() * 4000);
      list.push({ id: i, xRatio, yRatio, size, duration, delay });
    }
    return list;
  }, []);

  // Gaussian blur-3xl nebula orb geometry matching prototype lines 173–175:
  // 1) -top-24 -left-20 w-72 h-72 bg-lavender/10 blur-3xl
  // 2) top-1/3 -right-24 w-72 h-72 bg-gold/10 blur-3xl
  // 3) bottom-10 left-1/4 w-64 h-64 bg-indigo-500/10 blur-3xl
  const orb1Cx = w <= 480 ? 64 : w * 0.15;
  const orb1Cy = h <= 920 ? 48 : h * 0.06;
  const orb1R = Math.max(208, Math.min(w, h) * 0.51);

  const orb2Cx = w <= 480 ? w - 48 : w * 0.88;
  const orb2Cy = h / 3 + 144;
  const orb2R = Math.max(208, Math.min(w, h) * 0.51);

  const orb3Cx = w * 0.25 + 128;
  const orb3Cy = h - 168;
  const orb3R = Math.max(192, Math.min(w, h) * 0.47);

  return (
    <View
      style={{
        flex: 1,
        width: "100%",
        backgroundColor: C.bg,
        overflow: "hidden",
      }}
    >
      {/* Prototype Midnight Sky + Radial Gradient + 3 Blurred Nebula Glow Orbs */}
      <Svg
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
      >
        <Defs>
          <RadialGradient
            id="prototypeBodyBg"
            gradientUnits="userSpaceOnUse"
            cx={w * 0.2}
            cy={h * 0.15}
            r={Math.max(w, h) * 0.9}
          >
            <Stop offset="0" stopColor="#191d38" stopOpacity="0.45" />
            <Stop offset="0.55" stopColor="#0B0D17" stopOpacity="0.4" />
            <Stop offset="0.82" stopColor="#070912" stopOpacity="0.5" />
            <Stop offset="1" stopColor="#04050a" stopOpacity="0.65" />
          </RadialGradient>

          <RadialGradient
            id="orbLavender"
            gradientUnits="userSpaceOnUse"
            cx={orb1Cx}
            cy={orb1Cy}
            r={orb1R}
          >
            <Stop offset="0" stopColor="#A78BFA" stopOpacity="0.11" />
            <Stop offset="0.42" stopColor="#A78BFA" stopOpacity="0.088" />
            <Stop offset="0.72" stopColor="#A78BFA" stopOpacity="0.038" />
            <Stop offset="1" stopColor="#A78BFA" stopOpacity="0" />
          </RadialGradient>

          <RadialGradient
            id="orbGold"
            gradientUnits="userSpaceOnUse"
            cx={orb2Cx}
            cy={orb2Cy}
            r={orb2R}
          >
            <Stop offset="0" stopColor="#E6C27A" stopOpacity="0.105" />
            <Stop offset="0.42" stopColor="#E6C27A" stopOpacity="0.082" />
            <Stop offset="0.72" stopColor="#E6C27A" stopOpacity="0.035" />
            <Stop offset="1" stopColor="#E6C27A" stopOpacity="0" />
          </RadialGradient>

          <RadialGradient
            id="orbIndigo"
            gradientUnits="userSpaceOnUse"
            cx={orb3Cx}
            cy={orb3Cy}
            r={orb3R}
          >
            <Stop offset="0" stopColor="#6366F1" stopOpacity="0.105" />
            <Stop offset="0.42" stopColor="#6366F1" stopOpacity="0.082" />
            <Stop offset="0.72" stopColor="#6366F1" stopOpacity="0.035" />
            <Stop offset="1" stopColor="#6366F1" stopOpacity="0" />
          </RadialGradient>
        </Defs>

        <Rect width={w} height={h} fill="#0B0D17" />
        <Rect width={w} height={h} fill="url(#prototypeBodyBg)" />
        <Circle cx={orb1Cx} cy={orb1Cy} r={orb1R} fill="url(#orbLavender)" />
        <Circle cx={orb2Cx} cy={orb2Cy} r={orb2R} fill="url(#orbGold)" />
        <Circle cx={orb3Cx} cy={orb3Cy} r={orb3R} fill="url(#orbIndigo)" />
      </Svg>

      {/* Edge-to-Edge Individual Per-Star Twinkle Layer (0.2/0.85x <-> 0.95/1.2x) */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {stars.map((star) => (
          <StarDot
            key={star.id}
            star={star}
            screenWidth={w}
            screenHeight={h}
          />
        ))}
      </View>

      {/* Screen Content Layer - Full edge-to-edge on phones/tablets, centered on wide monitors */}
      <View
        style={{
          flex: 1,
          width: "100%",
          maxWidth: w > 1024 ? 640 : "100%",
          alignSelf: "center",
        }}
      >
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  star: {
    position: "absolute",
  },
});

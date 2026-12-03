import AsyncStorage from "@react-native-async-storage/async-storage";
import * as StoreReview from "expo-store-review";
import { Platform } from "react-native";

const REVIEW_STATE_KEY = "astro_galaxa_store_review_v1";
const REVIEW_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Gently triggers Google Play In-App Review after genuine delight moments
 * (e.g., completed tarot reading or 5-star consultation rating), throttled
 * to at most once every 30 days and skipped cleanly on web/unsupported builds.
 */
export async function maybeRequestStoreReview(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  try {
    const raw = await AsyncStorage.getItem(REVIEW_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { lastPromptedAt?: number };
      if (
        typeof parsed?.lastPromptedAt === "number" &&
        Date.now() - parsed.lastPromptedAt < REVIEW_COOLDOWN_MS
      ) {
        return false;
      }
    }

    const available = await StoreReview.isAvailableAsync();
    const hasAction = await StoreReview.hasAction();
    if (!available || !hasAction) {
      return false;
    }

    await AsyncStorage.setItem(
      REVIEW_STATE_KEY,
      JSON.stringify({ lastPromptedAt: Date.now() }),
    );
    await StoreReview.requestReview();
    return true;
  } catch {
    return false;
  }
}

import { useEffect, useState } from "react";
import { Linking } from "react-native";
import {
  ANDROID_PACKAGE_NAME,
  CREDIT_PACK_PRODUCTS,
  PLAY_STORE_SUBSCRIPTIONS_URL,
  PREMIUM_BASE_PLANS,
  PREMIUM_SUBSCRIPTION_ID,
  PremiumBasePlanId,
  REPORT_UNLOCK_PRODUCTS,
} from "./BillingConfig";
import type {
  BillingState,
  BillingStoreProduct,
  BillingSubscriptionPlanView,
  PurchaseFlowOutcome,
} from "./BillingManager";
import { entitlementService } from "./EntitlementService";

export const PENDING_PAYMENT_NOTICE =
  "Payment is processing—your items will unlock automatically once Google Play confirms it.";

function buildWebProducts(): Record<string, BillingStoreProduct> {
  const map: Record<string, BillingStoreProduct> = {};
  for (const item of [...CREDIT_PACK_PRODUCTS, ...REPORT_UNLOCK_PRODUCTS]) {
    map[item.productId] = {
      productId: item.productId,
      title: item.title,
      description: item.subtitle,
      displayPrice: null,
      currency: null,
      priceAmount: null,
      loadedFromStore: false,
    };
  }
  return map;
}

function buildWebPlans(): Record<
  PremiumBasePlanId,
  BillingSubscriptionPlanView
> {
  const monthly = PREMIUM_BASE_PLANS.find((p) => p.basePlanId === "monthly")!;
  const annual = PREMIUM_BASE_PLANS.find((p) => p.basePlanId === "annual")!;
  return {
    monthly: {
      productId: PREMIUM_SUBSCRIPTION_ID,
      basePlanId: "monthly",
      title: monthly.title,
      subtitle: monthly.subtitle,
      periodLabel: monthly.periodLabel,
      badge: monthly.badge,
      displayPrice: null,
      currency: null,
      priceAmount: null,
      priceMicros: null,
      introBadge: null,
      hasFreeTrial: false,
      offerToken: null,
      loadedFromStore: false,
    },
    annual: {
      productId: PREMIUM_SUBSCRIPTION_ID,
      basePlanId: "annual",
      title: annual.title,
      subtitle: annual.subtitle,
      periodLabel: annual.periodLabel,
      badge: annual.badge,
      displayPrice: null,
      currency: null,
      priceAmount: null,
      priceMicros: null,
      introBadge: null,
      hasFreeTrial: false,
      offerToken: null,
      loadedFromStore: false,
    },
  };
}

class BillingManagerWebService {
  private state: BillingState = {
    ready: true,
    billingUnavailable: true,
    loadingCatalog: false,
    purchasingProductId: null,
    restoring: false,
    pendingProducts: [],
    statusMessage: null,
    products: buildWebProducts(),
    subscriptionPlans: buildWebPlans(),
  };

  private readonly listeners = new Set<(snapshot: BillingState) => void>();

  getState(): BillingState {
    return this.state;
  }

  subscribe(listener: (snapshot: BillingState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private setState(patch: Partial<BillingState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  setUserScope(): void {}

  clearStatusMessage(): void {
    if (this.state.statusMessage) {
      this.setState({ statusMessage: null });
    }
  }

  async initialize(): Promise<void> {}

  async loadCatalog(): Promise<void> {}

  async purchaseInAppProduct(): Promise<PurchaseFlowOutcome> {
    const message =
      "Google Play purchases are available in the Android app.";
    this.setState({ statusMessage: message });
    return { status: "unavailable", message };
  }

  async purchaseSubscription(): Promise<PurchaseFlowOutcome> {
    const message =
      "Google Play subscriptions are managed inside the Android app.";
    this.setState({ statusMessage: message });
    return { status: "unavailable", message };
  }

  async syncPurchases(options?: { silent?: boolean }): Promise<number> {
    if (!options?.silent) {
      this.setState({ restoring: true });
      await entitlementService.refresh();
      this.setState({
        restoring: false,
        statusMessage: "Account entitlements synced.",
      });
    }
    return 0;
  }

  async openManageSubscriptions(): Promise<void> {
    const url = `${PLAY_STORE_SUBSCRIPTIONS_URL}?sku=${encodeURIComponent(PREMIUM_SUBSCRIPTION_ID)}&package=${encodeURIComponent(ANDROID_PACKAGE_NAME)}`;
    await Linking.openURL(url);
  }

  async dispose(): Promise<void> {}
}

export const billingManager = new BillingManagerWebService();

export function useBillingState(): BillingState {
  const [state, setState] = useState<BillingState>(() => billingManager.getState());

  useEffect(() => {
    return billingManager.subscribe(setState);
  }, []);

  return state;
}

import { useEffect, useState } from "react";
import { AppState, AppStateStatus, Linking, Platform } from "react-native";
import type * as ExpoIapModule from "expo-iap";
import { apiRequest, getAccessToken } from "../../session";
import {
  ANDROID_PACKAGE_NAME,
  CREDIT_PACK_PRODUCTS,
  extractSubscriptionOfferPrice,
  IN_APP_PRODUCT_IDS,
  isConsumableProduct,
  isSubscriptionProduct,
  PLAY_STORE_SUBSCRIPTIONS_URL,
  PREMIUM_BASE_PLANS,
  PREMIUM_SUBSCRIPTION_ID,
  PremiumBasePlanId,
  REPORT_UNLOCK_PRODUCTS,
  resolveSubscriptionBasePlanOffer,
  SUBSCRIPTION_PRODUCT_IDS,
} from "./BillingConfig";
import { entitlementService } from "./EntitlementService";
import type { BillingEntitlements } from "../types";

type ExpoIapSdk = typeof ExpoIapModule;
type Purchase = ExpoIapModule.Purchase;
type ProductSubscription = ExpoIapModule.ProductSubscription;

export type BillingStoreProduct = {
  productId: string;
  title: string;
  description: string;
  displayPrice: string | null;
  currency: string | null;
  priceAmount: number | null;
  loadedFromStore: boolean;
};

export type BillingSubscriptionPlanView = {
  productId: typeof PREMIUM_SUBSCRIPTION_ID;
  basePlanId: PremiumBasePlanId;
  title: string;
  subtitle: string;
  periodLabel: string;
  badge?: string;
  displayPrice: string | null;
  currency: string | null;
  priceAmount: number | null;
  priceMicros: number | null;
  introBadge: string | null;
  hasFreeTrial: boolean;
  offerToken: string | null;
  loadedFromStore: boolean;
};

export type BillingState = {
  ready: boolean;
  billingUnavailable: boolean;
  loadingCatalog: boolean;
  purchasingProductId: string | null;
  restoring: boolean;
  pendingProducts: string[];
  statusMessage: string | null;
  products: Record<string, BillingStoreProduct>;
  subscriptionPlans: Record<PremiumBasePlanId, BillingSubscriptionPlanView>;
};

export type PurchaseFlowOutcome = {
  status: "purchased" | "pending" | "cancelled" | "unavailable" | "error";
  message?: string;
};

export const PENDING_PAYMENT_NOTICE =
  "Payment is processing—your items will unlock automatically once Google Play confirms it.";

function logBilling(event: string, data?: Record<string, unknown>) {
  const isDev =
    typeof __DEV__ !== "undefined"
      ? __DEV__
      : process.env.NODE_ENV !== "production";
  if (!isDev) return;
  if (data) {
    console.log(`[BillingManager] ${event}`, data);
  } else {
    console.log(`[BillingManager] ${event}`);
  }
}

function loadExpoIap(): ExpoIapSdk | null {
  if (Platform.OS !== "android") return null;
  try {
    // Require lazily so non-Android/Expo Go runtimes without the native module fail gracefully.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-iap") as ExpoIapSdk;
  } catch (err) {
    logBilling("native_module_unavailable", {
      message: err instanceof Error ? err.message : "expo-iap not linked",
    });
    return null;
  }
}

function createInitialProducts(): Record<string, BillingStoreProduct> {
  const map: Record<string, BillingStoreProduct> = {};
  for (const item of CREDIT_PACK_PRODUCTS) {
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
  for (const item of REPORT_UNLOCK_PRODUCTS) {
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

function createInitialSubscriptionPlans(): Record<
  PremiumBasePlanId,
  BillingSubscriptionPlanView
> {
  const monthlyMeta = PREMIUM_BASE_PLANS.find((p) => p.basePlanId === "monthly")!;
  const annualMeta = PREMIUM_BASE_PLANS.find((p) => p.basePlanId === "annual")!;
  return {
    monthly: {
      productId: PREMIUM_SUBSCRIPTION_ID,
      basePlanId: "monthly",
      title: monthlyMeta.title,
      subtitle: monthlyMeta.subtitle,
      periodLabel: monthlyMeta.periodLabel,
      badge: monthlyMeta.badge,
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
      title: annualMeta.title,
      subtitle: annualMeta.subtitle,
      periodLabel: annualMeta.periodLabel,
      badge: annualMeta.badge,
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

class BillingManagerService {
  private sdk: ExpoIapSdk | null = null;
  private state: BillingState = {
    ready: false,
    billingUnavailable: Platform.OS !== "android",
    loadingCatalog: false,
    purchasingProductId: null,
    restoring: false,
    pendingProducts: [],
    statusMessage: null,
    products: createInitialProducts(),
    subscriptionPlans: createInitialSubscriptionPlans(),
  };

  private readonly listeners = new Set<(snapshot: BillingState) => void>();
  private initPromise: Promise<void> | null = null;
  private connected = false;
  private purchaseUpdateSub: { remove(): void } | null = null;
  private purchaseErrorSub: { remove(): void } | null = null;
  private billingIssueSub: { remove(): void } | null = null;
  private appStateSub: { remove(): void } | null = null;
  private readonly processingTokens = new Set<string>();
  private readonly requestedBasePlanBySku = new Map<string, PremiumBasePlanId>();
  private userScopeId: string | null = null;
  private pendingFlowResolver:
    | {
        productId: string;
        resolve: (outcome: PurchaseFlowOutcome) => void;
      }
    | null = null;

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

  setUserScope(userId?: string | null): void {
    this.userScopeId = userId ?? null;
  }

  clearStatusMessage(): void {
    if (this.state.statusMessage) {
      this.setState({ statusMessage: null });
    }
  }

  async initialize(options?: { userId?: string | null }): Promise<void> {
    if (options?.userId !== undefined) {
      this.userScopeId = options.userId ?? null;
    }
    if (Platform.OS !== "android") {
      this.setState({ ready: true, billingUnavailable: true });
      return;
    }
    if (this.connected) {
      await this.syncPurchases({ silent: true });
      return;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = this.performInitialize().finally(() => {
      this.initPromise = null;
    });
    return this.initPromise;
  }

  private async performInitialize(): Promise<void> {
    const sdk = loadExpoIap();
    this.sdk = sdk;
    if (!sdk) {
      this.setState({
        ready: true,
        billingUnavailable: true,
      });
      return;
    }

    try {
      const ok = await sdk.initConnection();
      if (!ok) {
        logBilling("init_connection_returned_false");
        this.setState({
          ready: true,
          billingUnavailable: true,
          statusMessage:
            "Google Play Billing is unavailable right now. Please check Google Play Services.",
        });
        return;
      }
      this.connected = true;
      this.registerGlobalListeners(sdk);
      this.setState({ ready: true, billingUnavailable: false });
      logBilling("initialized");

      await this.loadCatalog();
      await this.syncPurchases({ silent: true });
    } catch (err) {
      const code = this.extractErrorCode(err);
      logBilling("init_failed", {
        code,
        message: err instanceof Error ? err.message : String(err),
      });
      // Do not loop infinitely on BILLING_UNAVAILABLE.
      this.setState({
        ready: true,
        billingUnavailable: true,
        statusMessage:
          code === "billing-unavailable" || code === "iap-not-available"
            ? "Google Play Billing is unavailable on this device."
            : null,
      });
    }
  }

  private registerGlobalListeners(sdk: ExpoIapSdk): void {
    this.purchaseUpdateSub?.remove();
    this.purchaseErrorSub?.remove();
    this.billingIssueSub?.remove();
    this.appStateSub?.remove();

    this.purchaseUpdateSub = sdk.purchaseUpdatedListener((purchase) => {
      void this.handlePurchaseUpdate(purchase);
    });

    this.purchaseErrorSub = sdk.purchaseErrorListener((error) => {
      const code = String(error?.code || "");
      logBilling("purchase_error", { code, message: error?.message });

      if (code === "user-cancelled" || sdk.isUserCancelledError(error)) {
        this.setState({ purchasingProductId: null });
        this.resolvePendingFlow({ status: "cancelled" });
        return;
      }

      if (code === "pending" || code === "deferred-payment") {
        const currentSku = this.state.purchasingProductId;
        const pendingProducts =
          currentSku && !this.state.pendingProducts.includes(currentSku)
            ? [...this.state.pendingProducts, currentSku]
            : this.state.pendingProducts;
        this.setState({
          purchasingProductId: null,
          pendingProducts,
          statusMessage: PENDING_PAYMENT_NOTICE,
        });
        this.resolvePendingFlow({
          status: "pending",
          message: PENDING_PAYMENT_NOTICE,
        });
        return;
      }

      if (code === "already-owned") {
        this.setState({
          purchasingProductId: null,
          statusMessage: "Syncing your existing Google Play purchase...",
        });
        void this.syncPurchases({ silent: false }).then(() => {
          this.resolvePendingFlow({
            status: "purchased",
            message: "Existing purchase restored.",
          });
        });
        return;
      }

      if (code === "billing-unavailable" || code === "iap-not-available") {
        this.setState({
          purchasingProductId: null,
          billingUnavailable: true,
          statusMessage: "Google Play Billing is currently unavailable.",
        });
        this.resolvePendingFlow({
          status: "unavailable",
          message: "Google Play Billing is currently unavailable.",
        });
        return;
      }

      const fallbackMessage =
        error?.message || "Purchase could not be completed. Please try again.";
      this.setState({
        purchasingProductId: null,
        statusMessage: fallbackMessage,
      });
      this.resolvePendingFlow({
        status: "error",
        message: fallbackMessage,
      });
    });

    this.billingIssueSub = sdk.subscriptionBillingIssueListener((purchase) => {
      logBilling("subscription_billing_issue", {
        productId: purchase?.productId,
      });
      this.setState({
        statusMessage:
          "Your Google Play subscription payment needs attention. Please check Manage Subscription.",
      });
      void entitlementService.refresh();
    });

    this.appStateSub = AppState.addEventListener(
      "change",
      (nextState: AppStateStatus) => {
        if (nextState === "active" && this.connected && getAccessToken()) {
          void this.syncPurchases({ silent: true });
          void entitlementService.refresh();
        }
      },
    );
  }

  private extractErrorCode(err: unknown): string {
    if (err && typeof err === "object" && "code" in err) {
      return String((err as { code?: unknown }).code || "");
    }
    return "";
  }

  private resolvePendingFlow(outcome: PurchaseFlowOutcome): void {
    if (!this.pendingFlowResolver) return;
    const resolver = this.pendingFlowResolver;
    this.pendingFlowResolver = null;
    resolver.resolve(outcome);
  }

  async loadCatalog(): Promise<void> {
    if (!this.sdk || !this.connected || this.state.billingUnavailable) return;
    this.setState({ loadingCatalog: true });

    try {
      const [inAppResult, subsResult] = await Promise.all([
        this.sdk.fetchProducts({
          skus: [...IN_APP_PRODUCT_IDS],
          type: "in-app",
        }),
        this.sdk.fetchProducts({
          skus: [...SUBSCRIPTION_PRODUCT_IDS],
          type: "subs",
        }),
      ]);

      const nextProducts = { ...this.state.products };
      for (const product of inAppResult ?? []) {
        if (!product?.id) continue;
        const base = nextProducts[product.id];
        nextProducts[product.id] = {
          productId: product.id,
          title: product.title || base?.title || product.id,
          description: product.description || base?.description || "",
          displayPrice: product.displayPrice || null,
          currency: product.currency || null,
          priceAmount:
            typeof product.price === "number" && Number.isFinite(product.price)
              ? product.price
              : null,
          loadedFromStore: true,
        };
      }

      const nextPlans = { ...this.state.subscriptionPlans };
      const premiumSub = (subsResult ?? []).find(
        (item): item is ProductSubscription => item?.id === PREMIUM_SUBSCRIPTION_ID,
      );
      if (premiumSub && "subscriptionOffers" in premiumSub) {
        const offers = premiumSub.subscriptionOffers ?? [];
        for (const basePlanId of ["monthly", "annual"] as const) {
          const resolved = resolveSubscriptionBasePlanOffer(offers, basePlanId);
          const pricing = extractSubscriptionOfferPrice(offers, basePlanId);
          if (resolved) {
            nextPlans[basePlanId] = {
              ...nextPlans[basePlanId],
              displayPrice: resolved.displayPrice || null,
              currency: pricing.currency,
              priceAmount: pricing.priceAmount,
              priceMicros: pricing.priceMicros,
              introBadge: resolved.introBadge,
              hasFreeTrial: resolved.hasFreeTrial,
              offerToken: resolved.offerToken,
              loadedFromStore: true,
            };
          }
        }
      }

      this.setState({
        products: nextProducts,
        subscriptionPlans: nextPlans,
        loadingCatalog: false,
      });
      logBilling("catalog_loaded", {
        inAppCount: inAppResult?.length ?? 0,
        subsCount: subsResult?.length ?? 0,
      });
    } catch (err) {
      const code = this.extractErrorCode(err);
      logBilling("catalog_load_failed", {
        code,
        message: err instanceof Error ? err.message : String(err),
      });
      this.setState({
        loadingCatalog: false,
        billingUnavailable:
          code === "billing-unavailable" || code === "iap-not-available"
            ? true
            : this.state.billingUnavailable,
      });
    }
  }

  private async handlePurchaseUpdate(purchase: Purchase): Promise<void> {
    if (!purchase?.productId) return;
    const purchaseToken =
      "purchaseToken" in purchase ? purchase.purchaseToken ?? null : null;

    logBilling("purchase_updated", {
      productId: purchase.productId,
      purchaseState: purchase.purchaseState,
      hasToken: Boolean(purchaseToken),
    });

    if (purchase.purchaseState === "pending") {
      const pendingProducts = this.state.pendingProducts.includes(purchase.productId)
        ? this.state.pendingProducts
        : [...this.state.pendingProducts, purchase.productId];
      this.setState({
        purchasingProductId: null,
        pendingProducts,
        statusMessage: PENDING_PAYMENT_NOTICE,
      });
      this.resolvePendingFlow({
        status: "pending",
        message: PENDING_PAYMENT_NOTICE,
      });
      return;
    }

    if (purchase.purchaseState !== "purchased") {
      return;
    }

    if (!purchaseToken) {
      this.setState({ purchasingProductId: null });
      return;
    }

    // Skip Play Billing suspended subscriptions (account hold) until resolved on Play.
    if ("isSuspendedAndroid" in purchase && purchase.isSuspendedAndroid) {
      this.setState({
        purchasingProductId: null,
        statusMessage:
          "Your subscription payment is on hold in Google Play. Please update payment in Manage Subscription.",
      });
      void entitlementService.refresh();
      return;
    }

    if (this.processingTokens.has(purchaseToken)) {
      return;
    }
    if (!getAccessToken()) {
      logBilling("verify_deferred_unauthenticated", {
        productId: purchase.productId,
      });
      return;
    }

    this.processingTokens.add(purchaseToken);
    try {
      const isSub = isSubscriptionProduct(purchase.productId);
      const basePlanId =
        ("currentPlanId" in purchase ? purchase.currentPlanId : null) ||
        this.requestedBasePlanBySku.get(purchase.productId) ||
        undefined;

      const catalogProduct = isSub
        ? basePlanId === "annual"
          ? this.state.subscriptionPlans.annual
          : this.state.subscriptionPlans.monthly
        : this.state.products[purchase.productId];
      const currency = catalogProduct?.currency ?? undefined;
      const priceAmount =
        typeof catalogProduct?.priceAmount === "number"
          ? catalogProduct.priceAmount
          : undefined;
      const priceMicros =
        isSub &&
        "priceMicros" in catalogProduct &&
        typeof catalogProduct.priceMicros === "number"
          ? catalogProduct.priceMicros
          : undefined;

      const result = (await apiRequest(
        "/billing/verify-purchase",
        {
          productId: purchase.productId,
          productType: isSub ? "subs" : "inapp",
          purchaseToken,
          orderId: purchase.transactionId || undefined,
          basePlanId,
          packageName: ANDROID_PACKAGE_NAME,
          ...(currency ? { currency } : {}),
          ...(priceAmount !== undefined ? { priceAmount } : {}),
          ...(priceMicros !== undefined ? { priceMicros } : {}),
        },
        true,
        "POST",
      )) as {
        verified: boolean;
        status: "verified" | "pending" | "canceled" | "revoked";
        isConsumable: boolean;
        shouldConsume: boolean;
        shouldAcknowledge: boolean;
        entitlements: BillingEntitlements;
      };

      if (result.status === "pending") {
        const pendingProducts = this.state.pendingProducts.includes(purchase.productId)
          ? this.state.pendingProducts
          : [...this.state.pendingProducts, purchase.productId];
        this.setState({
          purchasingProductId: null,
          pendingProducts,
          statusMessage: PENDING_PAYMENT_NOTICE,
        });
        this.resolvePendingFlow({
          status: "pending",
          message: PENDING_PAYMENT_NOTICE,
        });
        return;
      }

      if (result.verified) {
        if (result.entitlements) {
          await entitlementService.applyServerEntitlements(result.entitlements);
        }

        const isConsumable = Boolean(
          result.isConsumable ?? isConsumableProduct(purchase.productId),
        );
        const alreadyAcknowledged =
          "isAcknowledgedAndroid" in purchase
            ? Boolean(purchase.isAcknowledgedAndroid)
            : false;

        const needsFinish = isConsumable
          ? result.shouldConsume !== false
          : !alreadyAcknowledged || result.shouldAcknowledge;

        if (needsFinish && this.sdk) {
          try {
            await this.sdk.finishTransaction({
              purchase,
              isConsumable,
            });
            logBilling("finish_transaction_ok", {
              productId: purchase.productId,
              isConsumable,
            });
          } catch (finishErr) {
            // Backend already recorded entitlements idempotently; log cleanly without failing UX.
            logBilling("finish_transaction_warn", {
              productId: purchase.productId,
              message:
                finishErr instanceof Error ? finishErr.message : String(finishErr),
            });
          }
        }

        const nextPending = this.state.pendingProducts.filter(
          (id) => id !== purchase.productId,
        );
        const successMessage = isSub
          ? "Cosmic Pass is active. Ads have been turned off across the app."
          : isConsumable
            ? "Cosmic Credits added to your balance."
            : "Report unlocked and ready to view.";

        this.setState({
          purchasingProductId: null,
          pendingProducts: nextPending,
          statusMessage: successMessage,
        });
        this.resolvePendingFlow({
          status: "purchased",
          message: successMessage,
        });
      } else {
        this.setState({
          purchasingProductId: null,
          statusMessage:
            "This purchase could not be verified with Google Play yet.",
        });
        this.resolvePendingFlow({
          status: "error",
          message: "This purchase could not be verified with Google Play yet.",
        });
      }
    } catch (err) {
      logBilling("verify_purchase_error", {
        productId: purchase.productId,
        message: err instanceof Error ? err.message : String(err),
      });
      const msg =
        err instanceof Error && err.message
          ? err.message
          : "Could not reach verification server. Tap Restore Purchases once back online.";
      this.setState({
        purchasingProductId: null,
        statusMessage: msg,
      });
      this.resolvePendingFlow({
        status: "error",
        message: msg,
      });
    } finally {
      this.processingTokens.delete(purchaseToken);
    }
  }

  async purchaseInAppProduct(productId: string): Promise<PurchaseFlowOutcome> {
    await this.initialize();
    if (!this.sdk || !this.connected || this.state.billingUnavailable) {
      const msg =
        "Google Play Billing is unavailable right now. Please try on a Play-enabled Android build.";
      this.setState({ statusMessage: msg });
      return { status: "unavailable", message: msg };
    }
    if (this.state.purchasingProductId) {
      return { status: "error", message: "Another purchase is already in progress." };
    }

    this.setState({ purchasingProductId: productId, statusMessage: null });

    try {
      const outcomePromise = new Promise<PurchaseFlowOutcome>((resolve) => {
        this.pendingFlowResolver = { productId, resolve };
      });

      await this.sdk.requestPurchase({
        request: {
          google: {
            skus: [productId],
            ...(this.userScopeId ? { obfuscatedAccountId: this.userScopeId } : {}),
          },
        },
        type: "in-app",
      });

      return await outcomePromise;
    } catch (err) {
      const code = this.extractErrorCode(err);
      if (code === "user-cancelled" || this.sdk.isUserCancelledError(err)) {
        this.setState({ purchasingProductId: null });
        this.resolvePendingFlow({ status: "cancelled" });
        return { status: "cancelled" };
      }
      const message =
        err instanceof Error ? err.message : "Could not launch Google Play purchase.";
      this.setState({ purchasingProductId: null, statusMessage: message });
      this.resolvePendingFlow({ status: "error", message });
      return { status: "error", message };
    }
  }

  async purchaseSubscription(
    basePlanId: PremiumBasePlanId,
  ): Promise<PurchaseFlowOutcome> {
    await this.initialize();
    if (!this.sdk || !this.connected || this.state.billingUnavailable) {
      const msg =
        "Google Play Billing is unavailable right now. Please try on a Play-enabled Android build.";
      this.setState({ statusMessage: msg });
      return { status: "unavailable", message: msg };
    }

    let plan = this.state.subscriptionPlans[basePlanId];
    if (!plan.offerToken) {
      await this.loadCatalog();
      plan = this.state.subscriptionPlans[basePlanId];
    }

    if (!plan.offerToken) {
      const msg =
        "This subscription plan is still loading from Google Play. Please try again in a moment.";
      this.setState({ statusMessage: msg });
      return { status: "unavailable", message: msg };
    }

    this.requestedBasePlanBySku.set(PREMIUM_SUBSCRIPTION_ID, basePlanId);
    this.setState({
      purchasingProductId: `${PREMIUM_SUBSCRIPTION_ID}:${basePlanId}`,
      statusMessage: null,
    });

    try {
      const outcomePromise = new Promise<PurchaseFlowOutcome>((resolve) => {
        this.pendingFlowResolver = {
          productId: PREMIUM_SUBSCRIPTION_ID,
          resolve,
        };
      });

      await this.sdk.requestPurchase({
        request: {
          google: {
            skus: [PREMIUM_SUBSCRIPTION_ID],
            subscriptionOffers: [
              {
                sku: PREMIUM_SUBSCRIPTION_ID,
                offerToken: plan.offerToken,
              },
            ],
            ...(this.userScopeId ? { obfuscatedAccountId: this.userScopeId } : {}),
          },
        },
        type: "subs",
      });

      return await outcomePromise;
    } catch (err) {
      const code = this.extractErrorCode(err);
      if (code === "user-cancelled" || this.sdk.isUserCancelledError(err)) {
        this.setState({ purchasingProductId: null });
        this.resolvePendingFlow({ status: "cancelled" });
        return { status: "cancelled" };
      }
      const message =
        err instanceof Error ? err.message : "Could not start subscription checkout.";
      this.setState({ purchasingProductId: null, statusMessage: message });
      this.resolvePendingFlow({ status: "error", message });
      return { status: "error", message };
    }
  }

  async syncPurchases(options?: { silent?: boolean }): Promise<number> {
    const silent = options?.silent ?? true;
    if (!this.sdk || !this.connected || this.state.billingUnavailable) {
      if (!silent) {
        await entitlementService.refresh();
      }
      return 0;
    }

    if (!silent) {
      this.setState({ restoring: true, statusMessage: null });
    }

    try {
      if (!silent) {
        await this.sdk.restorePurchases();
      }
      const available = await this.sdk.getAvailablePurchases({
        includeSuspendedAndroid: true,
      });

      let processedCount = 0;
      const pendingSkuSet = new Set<string>();

      for (const purchase of available ?? []) {
        if (!purchase?.productId) continue;
        if (purchase.purchaseState === "pending") {
          pendingSkuSet.add(purchase.productId);
          continue;
        }
        if (purchase.purchaseState === "purchased") {
          processedCount += 1;
          await this.handlePurchaseUpdate(purchase);
        }
      }

      if (pendingSkuSet.size > 0) {
        this.setState({
          pendingProducts: Array.from(pendingSkuSet),
          statusMessage: PENDING_PAYMENT_NOTICE,
        });
      }

      await entitlementService.refresh();

      if (!silent) {
        this.setState({
          restoring: false,
          statusMessage:
            processedCount > 0 || entitlementService.getSnapshot().isPremium
              ? "Purchases synced with Google Play."
              : pendingSkuSet.size > 0
                ? PENDING_PAYMENT_NOTICE
                : "No unfinished Google Play purchases found to restore.",
        });
      }
      return processedCount;
    } catch (err) {
      logBilling("sync_purchases_failed", {
        message: err instanceof Error ? err.message : String(err),
      });
      if (!silent) {
        this.setState({
          restoring: false,
          statusMessage: "Could not restore purchases right now. Please try again shortly.",
        });
      }
      return 0;
    }
  }

  async openManageSubscriptions(): Promise<void> {
    try {
      if (this.sdk && Platform.OS === "android") {
        await this.sdk.deepLinkToSubscriptions({
          skuAndroid: PREMIUM_SUBSCRIPTION_ID,
          packageNameAndroid: ANDROID_PACKAGE_NAME,
        });
        return;
      }
    } catch (err) {
      logBilling("deep_link_subscriptions_fallback", {
        message: err instanceof Error ? err.message : String(err),
      });
    }

    const url = `${PLAY_STORE_SUBSCRIPTIONS_URL}?sku=${encodeURIComponent(PREMIUM_SUBSCRIPTION_ID)}&package=${encodeURIComponent(ANDROID_PACKAGE_NAME)}`;
    await Linking.openURL(url);
  }

  async dispose(): Promise<void> {
    this.purchaseUpdateSub?.remove();
    this.purchaseErrorSub?.remove();
    this.billingIssueSub?.remove();
    this.appStateSub?.remove();
    this.purchaseUpdateSub = null;
    this.purchaseErrorSub = null;
    this.billingIssueSub = null;
    this.appStateSub = null;
    if (this.sdk && this.connected) {
      await this.sdk.endConnection().catch(() => {});
    }
    this.connected = false;
  }
}

export const billingManager = new BillingManagerService();

export function useBillingState(): BillingState {
  const [state, setState] = useState<BillingState>(() => billingManager.getState());

  useEffect(() => {
    return billingManager.subscribe(setState);
  }, []);

  return state;
}

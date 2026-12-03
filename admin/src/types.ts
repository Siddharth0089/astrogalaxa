export type AdminTab =
  | "overview"
  | "revenue"
  | "system"
  | "users"
  | "billing"
  | "astrologers"
  | "content"
  | "notifications"
  | "audit";

export type AdminUser = {
  id: string;
  email: string;
  name?: string;
  role: "user" | "astrologer" | "admin";
};

export type AdminLiveEvent = {
  id: string;
  ts: string;
  type:
    | "http_error"
    | "user_action"
    | "billing_update"
    | "astrologer_update"
    | "content_update"
    | "push_campaign"
    | "consultation_update";
  summary: string;
  meta?: Record<string, unknown>;
};

export type TelemetrySnapshot = {
  startedAt: string;
  uptimeSeconds: number;
  totalRequests: number;
  requestsPerMinute: number;
  statusCounts: {
    ok: number;
    clientError: number;
    serverError: number;
  };
  latencyMs: {
    avg: number;
    p50: number;
    p95: number;
  };
  groups: {
    group: string;
    requests: number;
    errors: number;
    avgLatencyMs: number;
  }[];
  recentErrors: {
    id: string;
    ts: string;
    method: string;
    path: string;
    status: number;
    durationMs: number;
    requestId?: string;
  }[];
  recentEvents: AdminLiveEvent[];
  sockets: {
    connectedClients: number;
    adminClients: number;
    activeThreadRooms: number;
  };
};

export type OverviewResponse = {
  kpis: {
    totalUsers: number;
    onboardedUsers: number;
    suspendedUsers: number;
    premiumUsers: number;
    adminCount: number;
    dau: number;
    wau: number;
    activeSessions: number;
    creditsInCirculation: number;
    totalReadings: number;
    totalAiMessages: number;
    totalThreads: number;
    activeLiveThreads: number;
    deviceTokenCount: number;
    onlineAstrologers: number;
    totalAstrologers: number;
    billing: {
      verified: number;
      pending: number;
      revokedOrRefunded: number;
      creditsGrantedLifetime: number;
    };
  };
  timeline: {
    date: string;
    signups: number;
    readings: number;
    messages: number;
    purchases: number;
  }[];
  signDistribution: { sign: string; count: number }[];
  platformBreakdown: { platform: string; count: number }[];
  telemetry: TelemetrySnapshot;
};

export type SystemHealthResponse = {
  runtime: {
    nodeVersion: string;
    platform: string;
    env: string;
    uptimeSeconds: number;
    loadAvg: number[];
    memoryMB: {
      rss: number;
      heapUsed: number;
      heapTotal: number;
      external: number;
    };
  };
  database: {
    connected: boolean;
    readyState: number;
    dbName: string;
    latencyMs: number;
    collections: Record<string, number>;
  };
  redis: {
    status: "disabled" | "connected" | "degraded";
    latencyMs: number | null;
  };
  integrations: {
    resendEmailOtp: boolean;
    otpLogCodesEnabled: boolean;
    googleOAuthConfigured: boolean;
    googleOAuthClientCount: number;
    playBillingConfigured: boolean;
    playPackageName: string;
    rtdnWebhookConfigured: boolean;
    aiProviderConfigured: boolean;
    aiModel: string;
    pushDeliveryConfigured: boolean;
    expoAccessTokenConfigured: boolean;
    cronSecretConfigured: boolean;
    admobReportingApiConfigured?: boolean;
    adminAllowlistCount: number;
  };
  quotasConfig: {
    freeTarotPerMode: number;
    freeMatchDaily: number;
    freeAiDaily: number;
    freeLiveDaily: number;
    premiumAiDaily: number;
    catalogSkus: string[];
  };
  telemetry: TelemetrySnapshot;
};

export type UserListItem = {
  _id: string;
  email: string;
  emailVerified?: boolean;
  name?: string;
  role: "user" | "astrologer" | "admin";
  gender?: string | null;
  language?: string;
  sunSign?: string;
  onboardingComplete?: boolean;
  creditsBalance: number;
  isPremium: boolean;
  premiumExpiresAt?: string | null;
  premiumBasePlanId?: string | null;
  unlockedReports?: string[];
  suspendedAt?: string | null;
  suspensionReason?: string | null;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type BillingTransactionItem = {
  _id: string;
  userId: string;
  user?: {
    _id: string;
    email: string;
    name?: string;
    creditsBalance: number;
    isPremium: boolean;
  } | null;
  productId: string;
  productType: "inapp" | "subs";
  basePlanId?: string;
  purchaseToken: string;
  orderId?: string;
  status: "verified" | "pending" | "revoked" | "refunded" | "canceled";
  creditsGranted: number;
  reportId?: string;
  expiresAt?: string;
  rawState?: string;
  currency?: string;
  grossAmount?: number;
  netUsd?: number;
  createdAt: string;
  updatedAt: string;
};

export type AstrologerItem = {
  _id: string;
  name: string;
  specialties: string[];
  languages: string[];
  experienceYears: number;
  ratingAvg: number;
  ratingCount: number;
  pricePerMinute: number;
  status: "online" | "busy" | "offline";
  verified: boolean;
  totalSessions?: number;
  activeSessions?: number;
};

export type ConsultationThreadItem = {
  _id: string;
  type: "live" | "ai";
  status: "active" | "ended";
  startedAt?: string;
  endedAt?: string;
  rating?: number;
  user?: { _id: string; email: string; name?: string; sunSign?: string } | null;
  astrologer?: { _id: string; name: string; specialties: string[]; status: string } | null;
  messageCount: number;
  lastMessageAt?: string;
};

export type ConsultationMessage = {
  _id: string;
  threadId: string;
  sender: "user" | "ai" | "astrologer" | "system";
  text: string;
  createdAt: string;
};

export type HoroscopeAdminItem = {
  sign: string;
  vedicName: string;
  date: string;
  isCustomSaved: boolean;
  source: string;
  text: string;
  advice: string;
  luckyColor: string;
  luckyNumber: number;
  updatedAt: string | null;
};

export type TarotCardAdminItem = {
  _id: string;
  number: number;
  numeral: string;
  name: string;
  suit: string;
  keywords: string[];
  artKey: string;
  meanings: {
    upright: string;
    reversed: string;
    love: string;
    career: string;
    advice: string;
    yesNo: "Yes" | "No" | "Maybe";
  };
};

export type AuditLogItem = {
  _id: string;
  adminId: string;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId?: string;
  summary: string;
  before?: unknown;
  after?: unknown;
  ip?: string;
  requestId?: string;
  createdAt: string;
};

export type NotificationStatusResponse = {
  totalTokens: number;
  byPlatform: { platform: string; count: number }[];
  optedInUsers: number;
  pushedTodayUsers: number;
  recentTokens: {
    _id: string;
    platform?: string;
    appVersion?: string;
    lastSeenAt?: string;
    tokenPreview: string;
    user?: {
      _id: string;
      email: string;
      name?: string;
      sunSign?: string;
      isPremium?: boolean;
      language?: string;
    } | null;
  }[];
};

export type AppRuntimeConfigShape = {
  freeTarotPerMode: number;
  freeMatchDaily: number;
  freeAiDaily: number;
  freeLiveDaily: number;
  premiumAiDaily: number;
  adsEnabledGlobal: boolean;
  bannerAdsEnabled: boolean;
  interstitialAdsEnabled: boolean;
  rewardedAdsEnabled: boolean;
  interstitialCooldownSeconds: number;
  interstitialActionThreshold: number;
  rewardedGraceSeconds: number;
  playServiceFeePct: number;
  ecpmBannerUsd: number;
  ecpmInterstitialUsd: number;
  ecpmRewardedUsd: number;
};

export type HybridRevenueResponse = {
  days: number;
  summary: {
    grossPlayUsd: number;
    netPlayUsd: number;
    subsNetUsd: number;
    consumablesNetUsd: number;
    reportsNetUsd: number;
    admobEstimatedUsd: number;
    admobSyncedUsd: number;
    effectiveAdRevenueUsd: number;
    totalHybridNetUsd: number;
    mrrUsd: number;
    arrUsd: number;
    activeSubscribers: number;
    monthlySubscribers: number;
    annualSubscribers: number;
    payingUsers: number;
    totalUsers: number;
    arpuUsd: number;
    arppuUsd: number;
    conversionRatePct: number;
  };
  dailySeries: {
    date: string;
    subsNetUsd: number;
    consumablesNetUsd: number;
    reportsNetUsd: number;
    admobUsd: number;
    admobSource: "reported" | "estimated";
    totalHybridUsd: number;
    bannerImps: number;
    interstitialShown: number;
    rewardedEarned: number;
  }[];
  admobFunnel: {
    bannerImpressions: number;
    interstitialShown: number;
    interstitialSkipped: number;
    rewardedEarned: number;
    rewardedDismissed: number;
    adUnavailable: number;
    completionRatePct: number;
    ecpmConfig: {
      banner: number;
      interstitial: number;
      rewarded: number;
    };
  };
  featureConversion: {
    tarot: { draws: number; adUnlocks: number; creditSpends: number; paywallHits: number };
    match: { checks: number; adUnlocks: number; creditSpends: number; paywallHits: number };
    aiChat: { questions: number; adUnlocks: number; creditSpends: number; paywallHits: number };
  };
  creditEconomy: {
    purchased: number;
    adminAdjusted: number;
    spentTotal: number;
    spentByFeature: { tarot: number; match: number; ai_chat: number; other: number };
    currentOutstandingBalance: number;
  };
  skuRevenueBreakdown: {
    productId: string;
    orders: number;
    grossUsd: number;
    netUsd: number;
  }[];
  admobReports: {
    _id: string;
    date: string;
    format: string;
    impressions: number;
    clicks: number;
    estimatedEarningsUsd: number;
    observedEcpmUsd: number;
    source: string;
  }[];
};

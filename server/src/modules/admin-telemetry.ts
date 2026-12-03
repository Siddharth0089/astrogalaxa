import type { NextFunction, Request, Response } from "express";

export type HttpErrorLogEntry = {
  id: string;
  ts: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  requestId?: string;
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

const MAX_TIMESTAMPS = 5_000;
const MAX_LATENCY_SAMPLES = 500;
const MAX_RECENT_ERRORS = 60;
const MAX_LIVE_EVENTS = 80;

const processStartedAt = new Date();
let totalRequests = 0;
let count2xx = 0;
let count4xx = 0;
let count5xx = 0;

const requestTimestamps: number[] = [];
const latencySamples: number[] = [];
const recentErrors: HttpErrorLogEntry[] = [];
const recentLiveEvents: AdminLiveEvent[] = [];

const routeGroupStats = new Map<
  string,
  { requests: number; errors: number; totalMs: number }
>();

let adminEventEmitter: ((event: AdminLiveEvent) => void) | null = null;
let socketMetricsReader:
  | (() => { connectedClients: number; adminClients: number; activeThreadRooms: number })
  | null = null;

export function registerAdminEventEmitter(fn: (event: AdminLiveEvent) => void): void {
  adminEventEmitter = fn;
}

export function registerSocketMetricsReader(
  fn: () => { connectedClients: number; adminClients: number; activeThreadRooms: number },
): void {
  socketMetricsReader = fn;
}

export function emitAdminEvent(
  type: AdminLiveEvent["type"],
  summary: string,
  meta?: Record<string, unknown>,
): void {
  const event: AdminLiveEvent = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    ts: new Date().toISOString(),
    type,
    summary,
    meta,
  };
  recentLiveEvents.unshift(event);
  if (recentLiveEvents.length > MAX_LIVE_EVENTS) {
    recentLiveEvents.length = MAX_LIVE_EVENTS;
  }
  adminEventEmitter?.(event);
}

function classifyRouteGroup(path: string): string {
  const cleaned = path.replace(/^\/api\/v1/, "").replace(/^\/api/, "");
  if (cleaned.startsWith("/auth")) return "auth";
  if (cleaned.startsWith("/users")) return "users";
  if (cleaned.startsWith("/kundli") || cleaned.startsWith("/horoscope") || cleaned.startsWith("/panchang")) {
    return "astrology";
  }
  if (cleaned.startsWith("/tarot")) return "tarot";
  if (cleaned.startsWith("/chat")) return "ai_chat";
  if (cleaned.startsWith("/astrologers")) return "live_astrologers";
  if (cleaned.startsWith("/billing")) return "billing";
  if (cleaned.startsWith("/cron")) return "cron";
  if (cleaned.startsWith("/admin")) return "admin";
  if (cleaned.startsWith("/health") || cleaned.startsWith("/ready")) return "health";
  return "other";
}

function sanitizePath(rawUrl: string): string {
  const pathOnly = rawUrl.split("?")[0] || "/";
  return pathOnly.replace(/[a-f\d]{24}/gi, ":id");
}

function percentile(sorted: number[], pct: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((pct / 100) * sorted.length));
  return sorted[idx];
}

export function telemetryMiddleware(req: Request, res: Response, next: NextFunction): void {
  const start = process.hrtime.bigint();
  res.on("finish", () => {
    const durationMs = Math.max(
      1,
      Math.round(Number(process.hrtime.bigint() - start) / 1_000_000),
    );
    const now = Date.now();
    totalRequests += 1;
    if (res.statusCode >= 500) count5xx += 1;
    else if (res.statusCode >= 400) count4xx += 1;
    else if (res.statusCode >= 200 && res.statusCode < 400) count2xx += 1;

    requestTimestamps.push(now);
    if (requestTimestamps.length > MAX_TIMESTAMPS) {
      requestTimestamps.splice(0, requestTimestamps.length - MAX_TIMESTAMPS);
    }

    latencySamples.push(durationMs);
    if (latencySamples.length > MAX_LATENCY_SAMPLES) {
      latencySamples.shift();
    }

    const cleanPath = sanitizePath(req.originalUrl || req.path || "/");
    const group = classifyRouteGroup(cleanPath);
    const prev = routeGroupStats.get(group) ?? { requests: 0, errors: 0, totalMs: 0 };
    prev.requests += 1;
    if (res.statusCode >= 400) prev.errors += 1;
    prev.totalMs += durationMs;
    routeGroupStats.set(group, prev);

    if (res.statusCode >= 400 && cleanPath !== "/api/v1/admin/system/health") {
      const entry: HttpErrorLogEntry = {
        id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
        ts: new Date(now).toISOString(),
        method: req.method,
        path: cleanPath,
        status: res.statusCode,
        durationMs,
        requestId: typeof req.id === "string" ? req.id : undefined,
      };
      recentErrors.unshift(entry);
      if (recentErrors.length > MAX_RECENT_ERRORS) {
        recentErrors.length = MAX_RECENT_ERRORS;
      }
      if (res.statusCode >= 500) {
        emitAdminEvent("http_error", `${req.method} ${cleanPath} returned ${res.statusCode}`, {
          status: res.statusCode,
          durationMs,
        });
      }
    }
  });
  next();
}

export function getTelemetrySnapshot() {
  const oneMinuteAgo = Date.now() - 60_000;
  let requestsLastMinute = 0;
  for (let i = requestTimestamps.length - 1; i >= 0; i -= 1) {
    if (requestTimestamps[i] >= oneMinuteAgo) requestsLastMinute += 1;
    else break;
  }

  const sortedLatencies = [...latencySamples].sort((a, b) => a - b);
  const avgMs = sortedLatencies.length
    ? Math.round(sortedLatencies.reduce((acc, v) => acc + v, 0) / sortedLatencies.length)
    : 0;

  const groups = Array.from(routeGroupStats.entries())
    .map(([group, stat]) => ({
      group,
      requests: stat.requests,
      errors: stat.errors,
      avgLatencyMs: stat.requests ? Math.round(stat.totalMs / stat.requests) : 0,
    }))
    .sort((a, b) => b.requests - a.requests);

  return {
    startedAt: processStartedAt.toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    totalRequests,
    requestsPerMinute: requestsLastMinute,
    statusCounts: {
      ok: count2xx,
      clientError: count4xx,
      serverError: count5xx,
    },
    latencyMs: {
      avg: avgMs,
      p50: percentile(sortedLatencies, 50),
      p95: percentile(sortedLatencies, 95),
    },
    groups,
    recentErrors: [...recentErrors],
    recentEvents: [...recentLiveEvents],
    sockets: socketMetricsReader?.() ?? {
      connectedClients: 0,
      adminClients: 0,
      activeThreadRooms: 0,
    },
  };
}

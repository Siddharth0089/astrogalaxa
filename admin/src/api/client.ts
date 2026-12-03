import type { AdminUser } from "../types";

const RAW_API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.trim() || "/api/v1";
export const API_BASE_URL = RAW_API_BASE.replace(/\/+$/, "");

const SESSION_KEY = "astro_galaxa_admin_session_v1";
const DEVICE_KEY = "astro_galaxa_admin_device_id";

export type AdminSession = {
  accessToken: string;
  refreshToken: string;
  user: AdminUser;
};

export class AdminApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function getApiOrigin(): string {
  if (/^https?:\/\//i.test(API_BASE_URL)) {
    return API_BASE_URL.replace(/\/api\/v1$/, "");
  }
  return typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
}

export function getAdminDeviceId(): string {
  const existing = localStorage.getItem(DEVICE_KEY);
  if (existing) return existing;
  const generated =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? `adm-${crypto.randomUUID()}`
      : `adm-${Math.random().toString(36).slice(2)}-${Date.now()}`;
  localStorage.setItem(DEVICE_KEY, generated);
  return generated;
}

export function loadStoredSession(): AdminSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AdminSession;
    if (!parsed?.accessToken || !parsed?.refreshToken || !parsed?.user) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveStoredSession(session: AdminSession | null): void {
  if (!session) {
    sessionStorage.removeItem(SESSION_KEY);
    return;
  }
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

let sessionListener: ((s: AdminSession | null) => void) | null = null;
export function onSessionChange(listener: ((s: AdminSession | null) => void) | null): void {
  sessionListener = listener;
}

let refreshInFlight: Promise<AdminSession | null> | null = null;

async function rawRequest<T>(
  path: string,
  options?: {
    method?: string;
    body?: unknown;
    token?: string;
  },
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: options?.method ?? (options?.body !== undefined ? "POST" : "GET"),
    headers: {
      "Content-Type": "application/json",
      ...(options?.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options?.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const payload = (await response.json().catch(() => null)) as {
    success?: boolean;
    data?: T;
    error?: { code?: string; message?: string };
  } | null;

  if (!response.ok || !payload?.success) {
    throw new AdminApiError(
      response.status,
      payload?.error?.code || "REQUEST_FAILED",
      payload?.error?.message || `HTTP ${response.status} error`,
    );
  }

  return payload.data as T;
}

async function rotateAdminSession(): Promise<AdminSession | null> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const current = loadStoredSession();
    if (!current) return null;
    try {
      const res = await rawRequest<{
        accessToken: string;
        refreshToken: string;
        user: AdminUser;
      }>("/auth/refresh", {
        method: "POST",
        body: {
          refreshToken: current.refreshToken,
          deviceId: getAdminDeviceId(),
          platform: "web",
        },
      });
      const updated: AdminSession = {
        accessToken: res.accessToken,
        refreshToken: res.refreshToken,
        user: res.user,
      };
      saveStoredSession(updated);
      sessionListener?.(updated);
      return updated;
    } catch {
      saveStoredSession(null);
      sessionListener?.(null);
      return null;
    }
  })().finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}

export async function requestOtp(email: string) {
  return rawRequest<{ resendAfterSeconds: number; expiresInSeconds: number }>(
    "/auth/otp/request",
    {
      method: "POST",
      body: { email },
    },
  );
}

export async function verifyAdminOtp(email: string, code: string): Promise<AdminSession> {
  const res = await rawRequest<{
    accessToken: string;
    refreshToken: string;
    user: AdminUser;
  }>("/auth/otp/verify", {
    method: "POST",
    body: {
      email,
      code,
      deviceId: getAdminDeviceId(),
      platform: "web",
    },
  });

  if (res.user?.role !== "admin") {
    throw new AdminApiError(
      403,
      "ADMIN_REQUIRED",
      `Signed in as ${res.user?.email}, but this account has role="${res.user?.role}". Add this email to ADMIN_EMAILS or run npm run make:admin -w server -- ${email}.`,
    );
  }

  const session: AdminSession = {
    accessToken: res.accessToken,
    refreshToken: res.refreshToken,
    user: res.user,
  };
  saveStoredSession(session);
  sessionListener?.(session);
  return session;
}

export async function logoutAdminSession(): Promise<void> {
  const current = loadStoredSession();
  saveStoredSession(null);
  sessionListener?.(null);
  if (current?.refreshToken) {
    await rawRequest("/auth/logout", {
      method: "POST",
      body: { refreshToken: current.refreshToken },
    }).catch(() => {});
  }
}

export async function apiAdmin<T>(
  path: string,
  options?: {
    method?: string;
    body?: unknown;
  },
): Promise<T> {
  const session = loadStoredSession();
  if (!session) {
    throw new AdminApiError(401, "UNAUTHORIZED", "Please sign in as an administrator.");
  }

  try {
    return await rawRequest<T>(`/admin${path}`, {
      ...options,
      token: session.accessToken,
    });
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      const next = await rotateAdminSession();
      if (next) {
        return rawRequest<T>(`/admin${path}`, {
          ...options,
          token: next.accessToken,
        });
      }
    }
    throw err;
  }
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: (string | number | boolean | null | undefined)[][],
): void {
  const escape = (val: string | number | boolean | null | undefined) => {
    const str = val === null || val === undefined ? "" : String(val);
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [
    headers.map(escape).join(","),
    ...rows.map((r) => r.map(escape).join(",")),
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

import { apiRequest, getAccessToken } from "../../session";
import { quotaManager, QuotaBackendSyncAdapter } from "./QuotaManager";

const apiQuotaSyncAdapter: QuotaBackendSyncAdapter = {
  async syncRewardUnlock(payload) {
    if (!getAccessToken()) return;
    await apiRequest(
      "/users/me/ad-reward",
      {
        target: payload.target,
        ...(payload.mode ? { mode: payload.mode } : {}),
      },
      true,
      "POST",
    );
  },
};

export function installQuotaBackendSync(): void {
  quotaManager.setBackendSyncAdapter(apiQuotaSyncAdapter);
}

export async function syncTarotRewardUnlock(
  mode: "threeCard" | "daily" | "yesNo",
): Promise<boolean> {
  if (!getAccessToken()) return false;
  try {
    await apiRequest(
      "/users/me/ad-reward",
      { target: "tarot_spread", mode },
      true,
      "POST",
    );
    return true;
  } catch {
    return false;
  }
}

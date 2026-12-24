
import { refreshAccessToken } from "./token";
import { readSageTokens, writeSageTokens } from "./tokenStore";

const EXPIRY_BUFFER_MS = 60_000;

// Share one refresh operation between concurrent callers.
let refreshPromise: Promise<string> | null = null;

async function refreshAndStore(
  refreshToken: string,
): Promise<string> {
  const refreshed = await refreshAccessToken(refreshToken);

  await writeSageTokens({
    accessToken: refreshed.access_token,
    refreshToken: refreshed.refresh_token,
    expiresAt: Date.now() + refreshed.expires_in * 1000,
  });

  return refreshed.access_token;
}

export async function getValidAccessToken(): Promise<string> {
  const tokens = await readSageTokens();

  if (!tokens) {
    throw new Error(
      "Sage tokens not found. Complete the initial OAuth authorization first.",
    );
  }

  const stillValid =
    Date.now() + EXPIRY_BUFFER_MS < tokens.expiresAt;

  if (stillValid) {
    return tokens.accessToken;
  }

  if (!refreshPromise) {
    refreshPromise = refreshAndStore(tokens.refreshToken).finally(() => {
      refreshPromise = null;
    });
  }

  return refreshPromise;
}

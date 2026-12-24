
import { exchangeAuthorizationCode } from "./token";
import { writeSageTokens } from "./tokenStore";

export async function handleSageCallback(
  code: string,
): Promise<void> {
  if (!code) {
    throw new Error("Sage authorization code is missing");
  }

  const tokens = await exchangeAuthorizationCode(code);

  await writeSageTokens({
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: Date.now() + tokens.expires_in * 1000,
  });
}

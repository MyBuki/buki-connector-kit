
const TOKEN_URL = "https://oauth.accounting.sage.com/token";

export interface SageTokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  refresh_token_expires_in: number;
  token_type: string;
  scope: string;
}

async function requestToken(
  body: URLSearchParams,
): Promise<SageTokenResponse> {
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body,
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
  const errorBody = await response.text();

  throw new Error(
    `Sage token request failed with HTTP ${response.status}: ${errorBody}`,
  );
}

  const data = (await response.json()) as SageTokenResponse;

  if (!data.access_token || !data.refresh_token || !data.expires_in) {
    throw new Error("Sage returned an incomplete token response");
  }

  return data;
}

function credentials(env: NodeJS.ProcessEnv) {
  const clientId = env.SAGE_CLIENT_ID;
  const clientSecret = env.SAGE_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error("SAGE_CLIENT_ID and SAGE_CLIENT_SECRET are required");
  }

  return { clientId, clientSecret };
}

export async function exchangeAuthorizationCode(
  code: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<SageTokenResponse> {
  const { clientId, clientSecret } = credentials(env);
  const redirectUri = env.SAGE_CALLBACK_URL;

  if (!code || !redirectUri) {
    throw new Error("Authorization code and SAGE_CALLBACK_URL are required");
  }

  return requestToken(
    new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    }),
  );
}

export async function refreshAccessToken(
  refreshToken: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<SageTokenResponse> {
  const { clientId, clientSecret } = credentials(env);

  if (!refreshToken) {
    throw new Error("Refresh token is required");
  }

  return requestToken(
    new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
  );
}

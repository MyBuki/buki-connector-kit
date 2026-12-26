
export function getAuthorizationUrl(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const clientId = env.SAGE_CLIENT_ID;
  const redirectUri = env.SAGE_CALLBACK_URL;

  if (!clientId || !redirectUri) {
    throw new Error(
      "SAGE_CLIENT_ID and SAGE_CALLBACK_URL are required",
    );
  }

  const url = new URL(
    "https://www.sageone.com/oauth2/auth/central",
  );

  url.searchParams.set("filter", "apiv3.1");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", "full_access");

  return url.toString();
}

import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { loadDotEnv } from "../../../../scripts/env.mjs";
import { configFromEnv, exchangeSageCode, readTokens, SageError } from "./client";

loadDotEnv();

function openBrowser(url: string): void {
  if (process.platform === "win32") spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
  else if (process.platform === "darwin") spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
  else spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
}

async function listBusinesses(accessToken: string): Promise<Array<{ id: string; displayed_as?: string }>> {
  const res = await fetch("https://api.accounting.sage.com/v3.1/businesses", {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new SageError("http", `Could not list Sage businesses: HTTP ${res.status}`, res.status);
  const body = await res.json() as { $items?: Array<{ id: string; displayed_as?: string }> };
  if (!Array.isArray(body.$items)) throw new SageError("shape", "Sage businesses response has no $items array");
  return body.$items;
}

async function main(): Promise<void> {
  const config = configFromEnv();
  const callback = new URL(config.callbackUrl);
  const state = crypto.randomUUID();
  const authorize = new URL("https://www.sageone.com/oauth2/auth/central");
  authorize.searchParams.set("filter", "apiv3.1");
  authorize.searchParams.set("client_id", config.clientId);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("redirect_uri", config.callbackUrl);
  authorize.searchParams.set("scope", "readonly");
  authorize.searchParams.set("country", "gb");
  authorize.searchParams.set("state", state);

  const result = await new Promise<{ code: string }>((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", `${callback.protocol}//${callback.host}`);
      if (url.pathname !== callback.pathname) {
        res.statusCode = 404;
        res.end("Not found");
        return;
      }
      if (url.searchParams.get("error")) {
        res.statusCode = 400;
        res.end(`Sage authorization failed: ${url.searchParams.get("error_description") ?? url.searchParams.get("error")}`);
        reject(new SageError("auth", url.searchParams.get("error_description") ?? url.searchParams.get("error") ?? "Authorization denied"));
        server.close();
        return;
      }
      const returnedState = url.searchParams.get("state");
      const code = url.searchParams.get("code");
      if (!code || returnedState !== state) {
        res.statusCode = 400;
        res.end("Invalid OAuth callback");
        reject(new SageError("auth", "OAuth callback was missing a code or had an invalid state"));
        server.close();
        return;
      }
      res.statusCode = 200;
      res.end("Sage authorization received. You can close this window.");
      server.close();
      resolve({ code });
    });
    server.on("error", reject);
    server.listen(Number(callback.port || 80), callback.hostname, () => {
      console.log(`Opening Sage authorization: ${authorize.toString()}`);
      openBrowser(authorize.toString());
    });
  });

  const tokens = await exchangeSageCode(config, result.code);
  const businesses = await listBusinesses(tokens.accessToken);
  console.log(`Authorized business IDs: ${businesses.map((b) => `${b.id}${b.displayed_as ? ` (${b.displayed_as})` : ""}`).join(", ") || "none"}`);
  console.log(`Set SAGE_BUSINESS_ID to the intended trial business ID, then run npm run health.`);
  if (await readTokens()) console.log(`Tokens stored at ${process.env.PWD ?? process.cwd()}/.data/sage-tokens.json`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

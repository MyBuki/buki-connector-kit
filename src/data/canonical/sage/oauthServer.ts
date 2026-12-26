
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { getAuthorizationUrl } from "./authorization";
import { handleSageCallback } from "./callback";

const PORT = 3000;
const CALLBACK_PATH = "/api/sage/callback";

export function startSageOAuthServer(): Promise<void> {
  const state = randomBytes(32).toString("hex");

  return new Promise((resolve, reject) => {
    const server = createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);

      if (url.pathname !== CALLBACK_PATH) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }

      if (url.searchParams.get("state") !== state) {
        res.writeHead(400);
        res.end("Invalid OAuth state. Please try again.");
        return;
      }

      const error = url.searchParams.get("error");

      if (error) {
        res.writeHead(400);
        res.end("Sage authorization was not completed.");
        server.close();
        return;
      }

      const code = url.searchParams.get("code");

      if (!code) {
        res.writeHead(400);
        res.end("Authorization code is missing.");
        return;
      }

      try {
        await handleSageCallback(code);

        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("Sage connected successfully! You can close this page.");

        console.log("Sage authorization successful. Tokens saved.");
        server.close();
      } catch (err) {
        res.writeHead(500);
        res.end("Sage authorization failed. Check your terminal.");

        console.error(
          "Sage callback failed:",
          err instanceof Error ? err.message : String(err),
        );

        server.close();
      }
    });

    server.on("error", reject);
    server.on("close", resolve);

    server.listen(PORT, () => {
      const authorizationUrl = new URL(getAuthorizationUrl());
      authorizationUrl.searchParams.set("state", state);

      console.log(`Sage OAuth server running on port ${PORT}`);
      console.log("Open this URL in your browser:");
      console.log(authorizationUrl.toString());
    });
  });
}

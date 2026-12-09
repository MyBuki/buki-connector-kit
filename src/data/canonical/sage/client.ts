import {
  chmod,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type {
  SageBankAccount,
  SageContact,
  SageEnvelope,
  SageLedgerAccount,
  SageLedgerEntry,
  SagePurchaseInvoice,
  SageSalesInvoice,
} from "./raw/types";

export type SageErrorKind = "config" | "auth" | "http" | "network" | "timeout" | "shape" | "rate_limit";

export class SageError extends Error {
  constructor(
    public readonly kind: SageErrorKind,
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "SageError";
  }
}

export interface SageConfig {
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
  businessId: string;
  baseUrl: string;
  tokenUrl: string;
}

export interface SageTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
  businessId: string;
}

export const SAGE_TOKEN_PATH = path.join(process.cwd(), ".data", "sage-tokens.json");

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): SageConfig {
  const clientId = env.SAGE_CLIENT_ID;
  const clientSecret = env.SAGE_CLIENT_SECRET;
  const callbackUrl = env.SAGE_CALLBACK_URL ?? "http://localhost:3000/api/sage/callback";
  const businessId = env.SAGE_BUSINESS_ID;
  if (!clientId || !clientSecret) {
    throw new SageError(
      "config",
      "SAGE_CLIENT_ID and SAGE_CLIENT_SECRET must be set",
    );
  }
  return {
    clientId,
    clientSecret,
    callbackUrl,
    businessId: businessId ?? "",
    baseUrl: "https://api.accounting.sage.com/v3.1",
    tokenUrl: "https://oauth.accounting.sage.com/token",
  };
}

export async function readTokens(): Promise<SageTokens | null> {
  try {
    return JSON.parse(await readFile(SAGE_TOKEN_PATH, "utf8")) as SageTokens;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new SageError("shape", `Could not read Sage tokens: ${describe(err)}`);
  }
}

export async function writeTokens(tokens: SageTokens): Promise<void> {
  const directory = path.dirname(SAGE_TOKEN_PATH);
  const tempPath = `${SAGE_TOKEN_PATH}.${randomUUID()}.tmp`;

  try {
    await mkdir(directory, { recursive: true });
    await writeFile(
      tempPath,
      JSON.stringify(tokens, null, 2) + "\n",
      {
        encoding: "utf8",
        mode: 0o600,
        flag: "wx",
      },
    );
    await chmod(tempPath, 0o600);
    await rename(tempPath, SAGE_TOKEN_PATH);
  } catch (err) {
    let cleanupError: unknown;
    try {
      await rm(tempPath, { force: true });
    } catch (error) {
      cleanupError = error;
    }
    const cleanupDetail = cleanupError ? `; temporary-file cleanup also failed: ${describe(cleanupError)}` : "";
    throw new SageError(
      "shape",
      `Could not securely write Sage tokens: ${describe(err)}${cleanupDetail}`,
    );
  }
}

export function describe(err: unknown): string {
  if (err instanceof Error) return err.cause instanceof Error ? `${err.message} (${err.cause.message})` : err.message;
  return String(err);
}

async function tokenResponse(res: Response): Promise<{ access_token: string; refresh_token: string; expires_in: number }> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new SageError("shape", "Sage returned non-JSON OAuth data");
  }
  if (!res.ok) {
    const detail = typeof body === "object" && body ? JSON.stringify(body) : String(res.status);
    throw new SageError(res.status === 401 || res.status === 403 ? "auth" : "http", `Sage OAuth failed: ${detail}`, res.status);
  }
  const value = body as { access_token?: string; refresh_token?: string; expires_in?: number };
  if (!value.access_token) throw new SageError("shape", "Sage OAuth response has no access_token");
  return {
    access_token: value.access_token,
    refresh_token: value.refresh_token ?? "",
    expires_in: value.expires_in ?? 300,
  };
}

export async function exchangeSageCode(config: SageConfig, code: string): Promise<SageTokens> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: config.callbackUrl,
    code,
  });
  let res: Response;
  try {
    res = await fetch(config.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body,
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new SageError("network", `Could not reach Sage OAuth: ${describe(err)}`);
  }
  const value = await tokenResponse(res);
  if (!value.refresh_token) throw new SageError("shape", "Sage OAuth response has no refresh_token");
  const tokens: SageTokens = {
    accessToken: value.access_token,
    refreshToken: value.refresh_token,
    expiresAt: new Date(Date.now() + value.expires_in * 1000).toISOString(),
    businessId: config.businessId,
  };
  await writeTokens(tokens);
  return tokens;
}

export async function refreshSageToken(config: SageConfig, refreshToken: string): Promise<SageTokens> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: refreshToken,
  });
  let res: Response;
  try {
    res = await fetch(config.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body,
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new SageError("network", `Could not reach Sage OAuth: ${describe(err)}`);
  }
  const value = await tokenResponse(res);
  const tokens: SageTokens = {
    accessToken: value.access_token,
    refreshToken: value.refresh_token || refreshToken,
    expiresAt: new Date(Date.now() + value.expires_in * 1000).toISOString(),
    businessId: config.businessId,
  };
  await writeTokens(tokens);
  return tokens;
}

let refreshInFlight: Promise<SageTokens> | null = null;

export class SageClient {
  constructor(private readonly config: SageConfig) {}

  private async accessToken(): Promise<string> {
    const tokens = await readTokens();
    if (!tokens?.refreshToken) {
      throw new SageError(
        "auth",
        "Sage is not authorized. Run npm run sage:auth.",
      );
    }

    const expiresAt = Date.parse(tokens.expiresAt);
    if (
      tokens.accessToken &&
      Number.isFinite(expiresAt) &&
      expiresAt > Date.now() + 30_000
    ) {
      return tokens.accessToken;
    }

    if (!refreshInFlight) {
      refreshInFlight = refreshSageToken(
        this.config,
        tokens.refreshToken,
      ).finally(() => {
        refreshInFlight = null;
      });
    }

    const refreshed = await refreshInFlight;
    return refreshed.accessToken;
  }

  private async get<T>(pathName: string, query: Record<string, string> = {}): Promise<T> {
    if (!this.config.businessId) {
      throw new SageError(
        "config",
        "SAGE_BUSINESS_ID must be set before requesting Sage accounting data",
      );
    }
    const token = await this.accessToken();
    const url = new URL(pathName.startsWith("http") ? pathName : `${this.config.baseUrl}${pathName}`);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    let res: Response;
    try {
      res = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          "X-Business": this.config.businessId,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      if (err instanceof Error && err.name === "TimeoutError") {
        throw new SageError("timeout", `Sage did not answer ${pathName} within 15 seconds`);
      }
      throw new SageError("network", `Could not reach Sage: ${describe(err)}`);
    }
    if (res.status === 429) throw new SageError("rate_limit", "Sage rate limit reached", 429);
    if (res.status === 401 || res.status === 403) throw new SageError("auth", "Sage rejected the access token", res.status);
    if (!res.ok) throw new SageError("http", `Sage answered ${pathName} with HTTP ${res.status}`, res.status);
    try {
      return (await res.json()) as T;
    } catch {
      throw new SageError("shape", `Sage answered ${pathName} with something that is not JSON`);
    }
  }

  private async list<T>(pathName: string, since?: string): Promise<T[]> {
    const out: T[] = [];
    let next: string | null = null;
    let page = 1;
    do {
      const query: Record<string, string> = { items_per_page: "100", page: String(page) };
      if (since) query.updated_or_created_since = since;
      const body: SageEnvelope<T> = await this.get<SageEnvelope<T>>(next ?? pathName, next ? {} : query);
      if (!Array.isArray(body?.$items)) throw new SageError("shape", `Sage ${pathName} response has no $items array`);
      out.push(...body.$items);
      next = typeof body.$next === "string" && body.$next ? body.$next : null;
      page++;
      if (page > 1000) throw new SageError("shape", `Sage ${pathName} pagination exceeded 1000 pages`);
    } while (next);
    return out;
  }

  accounts(): Promise<SageLedgerAccount[]> {
    return this.list<SageLedgerAccount>("/ledger_accounts");
  }

  contacts(): Promise<SageContact[]> {
    return this.list<SageContact>("/contacts");
  }

  salesInvoices(since?: string): Promise<SageSalesInvoice[]> {
    return this.list<SageSalesInvoice>("/sales_invoices", since);
  }

  purchaseInvoices(since?: string): Promise<SagePurchaseInvoice[]> {
    return this.list<SagePurchaseInvoice>("/purchase_invoices", since);
  }

  bankAccounts(): Promise<SageBankAccount[]> {
    return this.list<SageBankAccount>("/bank_accounts");
  }

  ledgerEntries(since?: string): Promise<SageLedgerEntry[]> {
    return this.list<SageLedgerEntry>("/ledger_entries", since);
  }
}

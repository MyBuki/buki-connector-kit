import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exchangeSageCode, readTokens, SageClient, SageError, type SageConfig, type SageTokens } from "./client";

vi.mock("node:fs/promises", () => ({
  chmod: vi.fn(),
  mkdir: vi.fn(),
  readFile: vi.fn(),
  rename: vi.fn(),
  rm: vi.fn(),
  writeFile: vi.fn(),
}));

const readFileMock = vi.mocked(readFile);

const config: SageConfig = {
  clientId: "test-client",
  clientSecret: "test-client-secret",
  callbackUrl: "http://localhost:3000/api/sage/callback",
  businessId: "test-business",
  baseUrl: "https://api.accounting.sage.com/v3.1",
  tokenUrl: "https://oauth.accounting.sage.com/token",
};

const validTokens = (): SageTokens => ({
  accessToken: "test-access-token",
  refreshToken: "test-refresh-token",
  expiresAt: new Date(Date.now() + 300_000).toISOString(),
  businessId: "test-business",
});

const jsonResponse = (body: unknown): Response => new Response(JSON.stringify(body), {
  status: 200,
  headers: { "Content-Type": "application/json" },
});

const authorizationOf = (call: Parameters<typeof fetch>): string | null => new Headers(call[1]?.headers).get("Authorization");

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  readFileMock.mockReset();
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Sage token file validation", () => {
  it("returns null only when the token file does not exist", async () => {
    readFileMock.mockRejectedValue(Object.assign(new Error("missing"), { code: "ENOENT" }));
    await expect(readTokens()).resolves.toBeNull();
  });

  it("reports malformed JSON without echoing token content", async () => {
    readFileMock.mockResolvedValue('{"accessToken":"super-secret-token",');
    const error = await readTokens().catch((err: unknown) => err);
    expect(error).toBeInstanceOf(SageError);
    expect(error).toMatchObject({ kind: "shape" });
    expect((error as Error).message).toContain("not valid JSON");
    expect((error as Error).message).not.toContain("super-secret-token");
  });

  it.each([
    ["accessToken", (value: Record<string, unknown>) => { delete value.accessToken; }],
    ["refreshToken", (value: Record<string, unknown>) => { delete value.refreshToken; }],
    ["businessId", (value: Record<string, unknown>) => { delete value.businessId; }],
    ["expiresAt", (value: Record<string, unknown>) => { value.expiresAt = "not-a-timestamp"; }],
  ])("rejects a missing or invalid %s without printing other token values", async (field, mutate) => {
    const value = validTokens() as unknown as Record<string, unknown>;
    mutate(value);
    readFileMock.mockResolvedValue(JSON.stringify(value));
    const error = await readTokens().catch((err: unknown) => err);
    expect(error).toBeInstanceOf(SageError);
    expect(error).toMatchObject({ kind: "shape" });
    expect((error as Error).message).toContain(field);
    expect((error as Error).message).not.toContain("test-access-token");
    expect((error as Error).message).not.toContain("test-refresh-token");
  });

  it("accepts a complete token file, including an expired token that can be refreshed", async () => {
    const tokens = { ...validTokens(), expiresAt: "2020-01-01T00:00:00.000Z" };
    readFileMock.mockResolvedValue(JSON.stringify(tokens));
    await expect(readTokens()).resolves.toEqual(tokens);
  });

  it("does not echo OAuth error response bodies that might contain token values", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      error: "invalid_grant",
      access_token: "super-secret-token",
    }), { status: 400, headers: { "Content-Type": "application/json" } }));
    const error = await exchangeSageCode(config, "test-code").catch((err: unknown) => err);
    expect(error).toBeInstanceOf(SageError);
    expect((error as Error).message).toContain("HTTP 400");
    expect((error as Error).message).not.toContain("super-secret-token");
  });
});

describe("Sage pagination URL security", () => {
  it.each([
    "https://evil.example/ledger_accounts",
    "https://api.accounting.sage.com.evil.example/ledger_accounts",
    "http://api.accounting.sage.com/v3.1/ledger_accounts",
    "//evil.example/ledger_accounts",
    "https://evil.example@api.accounting.sage.com/v3.1/ledger_accounts",
  ])("rejects an unexpected $next origin before sending the bearer token: %s", async (next) => {
    readFileMock.mockResolvedValue(JSON.stringify(validTokens()));
    fetchMock.mockResolvedValueOnce(jsonResponse({ $items: [], $next: next }));

    await expect(new SageClient(config).accounts()).rejects.toMatchObject({
      kind: "shape",
      message: "Sage API URL points outside the expected Sage API origin",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://api.accounting.sage.com/v3.1/ledger_accounts?items_per_page=100&page=1");
    expect(authorizationOf(fetchMock.mock.calls[0])).toBe("Bearer test-access-token");
  });

  it("follows a legitimate same-origin Sage $next URL with the bearer token", async () => {
    readFileMock.mockResolvedValue(JSON.stringify(validTokens()));
    fetchMock
      .mockResolvedValueOnce(jsonResponse({
        $items: [{ id: "a1" }],
        $next: "https://api.accounting.sage.com/v3.1/ledger_accounts?items_per_page=100&page=2",
      }))
      .mockResolvedValueOnce(jsonResponse({ $items: [{ id: "a2" }], $next: null }));

    const accounts = await new SageClient(config).accounts();
    expect(accounts.map((account) => account.id)).toEqual(["a1", "a2"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toBe("https://api.accounting.sage.com/v3.1/ledger_accounts?items_per_page=100&page=2");
    expect(authorizationOf(fetchMock.mock.calls[1])).toBe("Bearer test-access-token");
  });

  it("resolves a legitimate relative $next URL against the current Sage request", async () => {
    readFileMock.mockResolvedValue(JSON.stringify(validTokens()));
    fetchMock
      .mockResolvedValueOnce(jsonResponse({
        $items: [{ id: "a1" }],
        $next: "?items_per_page=100&page=2",
      }))
      .mockResolvedValueOnce(jsonResponse({ $items: [{ id: "a2" }], $next: null }));

    await expect(new SageClient(config).accounts()).resolves.toEqual([{ id: "a1" }, { id: "a2" }]);
    expect(String(fetchMock.mock.calls[1][0])).toBe("https://api.accounting.sage.com/v3.1/ledger_accounts?items_per_page=100&page=2");
  });
});

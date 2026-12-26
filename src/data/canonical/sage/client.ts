
import type {
  SageLedgerAccount,
  SageListResponse,
  SageContact,
  SageContactSummary,
  SageBankAccount,
    SageOtherPayment,
    SageFinancialSettings,
    SageOtherPaymentSummary,
    SageInvoice,
SageInvoiceSummary,

} from "./raw/types";


export type SageErrorKind =
  | "config"
  | "auth"
  | "http"
  | "network"
  | "timeout"
  | "shape";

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
  baseUrl: string;
  businessId: string;
  accessToken: string;
}

const REQUEST_TIMEOUT_MS = 10_000;

export function configFromEnv(
  accessToken: string,
  env: NodeJS.ProcessEnv = process.env,
): SageConfig {
  const businessId = env.SAGE_BUSINESS_ID;

  if (!businessId || !accessToken) {
    throw new SageError(
      "config",
      "SAGE_BUSINESS_ID and an access token must be available",
    );
  }

  return {
    baseUrl: "https://api.accounting.sage.com/v3.1",
    businessId,
    accessToken,
  };
}

export class SageClient {
  constructor(private readonly config: SageConfig) {}

  private url(
    path: string,
    query?: Record<string, string>,
  ): string {
    const url = new URL(
      `${this.config.baseUrl}${path.startsWith("/") ? path : `/${path}`}`,
    );

    for (const [key, value] of Object.entries(query ?? {})) {
      url.searchParams.set(key, value);
    }

    return url.toString();
  }

  private async get<T>(
    path: string,
    query?: Record<string, string>,
  ): Promise<T> {
    return this.getUrl<T>(this.url(path, query));
  }

  private async getUrl<T>(url: string): Promise<T> {
    let response: Response;

    try {
      response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${this.config.accessToken}`,
          "X-Business": this.config.businessId,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      if (err instanceof Error && err.name === "TimeoutError") {
        throw new SageError(
          "timeout",
          `Sage did not respond within ${REQUEST_TIMEOUT_MS / 1000}s`,
        );
      }

      throw new SageError(
        "network",
        `Could not reach Sage: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }

    if (response.status === 401 || response.status === 403) {
      throw new SageError(
        "auth",
        "Sage rejected the access token or business access",
        response.status,
      );
    }

    if (!response.ok) {
      throw new SageError(
        "http",
        `Sage returned HTTP ${response.status}`,
        response.status,
      );
    }

    try {
      return (await response.json()) as T;
    } catch {
      throw new SageError(
        "shape",
        "Sage returned invalid JSON",
      );
    }
  }

async financialSettings(): Promise<SageFinancialSettings> {
  return this.get<SageFinancialSettings>("/financial_settings");
}
private async getAllPages<T>(
  path: string,
  query: Record<string, string>,
): Promise<T[]> {
  const allItems: T[] = [];
  let nextUrl: string | null = this.url(path, query);

  while (nextUrl !== null) {
    const response: SageListResponse<T> =
      await this.getUrl<SageListResponse<T>>(nextUrl);

    if (!Array.isArray(response.$items)) {
      throw new SageError(
        "shape",
        `Sage response has no items array for ${path}`,
      );
    }

    allItems.push(...response.$items);

    const next: string | null = response.$next;

    if (next === null) {
      nextUrl = null;
    } else {
      const resolvedUrl: URL = next.startsWith("http")
        ? new URL(next)
        : next.startsWith("/")
          ? new URL(`${this.config.baseUrl}${next}`)
          : new URL(next, nextUrl);

      if (
        resolvedUrl.origin !==
        new URL(this.config.baseUrl).origin
      ) {
        throw new SageError(
          "shape",
          "Sage returned an unexpected pagination URL",
        );
      }

      nextUrl = resolvedUrl.toString();
    }
  }

  return allItems;
}

  async ledgerAccounts(): Promise<SageLedgerAccount[]> {
    return this.getAllPages<SageLedgerAccount>(
      "/ledger_accounts",
      {
        items_per_page: "200",
        attributes:
          "ledger_account_group,ledger_account_type,nominal_code,updated_at",
      },
    );
  }

async bankAccounts(): Promise<SageBankAccount[]> {
  return this.getAllPages<SageBankAccount>(
    "/bank_accounts",
    {
      items_per_page: "200",
      attributes: "all",
    },
  );
}


  async otherPayments(): Promise<SageOtherPayment[]> {
  const summaries =
    await this.getAllPages<SageOtherPaymentSummary>(
      "/other_payments",
      { items_per_page: "200" },
    );

  return Promise.all(
    summaries.map((payment) =>
      this.get<SageOtherPayment>(`/other_payments/${payment.id}`),
    ),
  );
}


async salesInvoices(): Promise<SageInvoice[]> {
  const summaries =
    await this.getAllPages<SageInvoiceSummary>(
      "/sales_invoices",
      { items_per_page: "200" },
    );

  return Promise.all(
    summaries.map((invoice) =>
      this.get<SageInvoice>(
        `/sales_invoices/${invoice.id}`,
      ),
    ),
  );
}

async purchaseInvoices(): Promise<SageInvoice[]> {
  const summaries =
    await this.getAllPages<SageInvoiceSummary>(
      "/purchase_invoices",
      { items_per_page: "200" },
    );

  return Promise.all(
    summaries.map((invoice) =>
      this.get<SageInvoice>(
        `/purchase_invoices/${invoice.id}`,
      ),
    ),
  );
}


  async contacts(): Promise<SageContact[]> {
    const summaries =
      await this.getAllPages<SageContactSummary>(
        "/contacts",
        {
          items_per_page: "200",
        },
      );

    return Promise.all(
      summaries.map((contact) =>
        this.get<SageContact>(`/contacts/${contact.id}`)
      ),
    );
  }
}

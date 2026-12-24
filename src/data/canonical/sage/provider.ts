
import type { FinanceProvider } from "../providers/types";

import { getValidAccessToken } from "./auth";
import { configFromEnv, SageClient } from "./client";
import {
  normalizeLedgerAccount,
  normalizeParty,
  normalizeOtherPayment,
  normalizeSalesInvoice,
  normalizePurchaseInvoice,
} from "./normalize";

async function createClient(): Promise<SageClient> {
  const accessToken = await getValidAccessToken();
  const config = configFromEnv(accessToken);

  return new SageClient(config);
}

export const sageProvider: FinanceProvider = {
  source: "sage",

  async health() {
    try {
      const client = await createClient();
      const accounts = await client.ledgerAccounts();

      return {
        ok: true,
        detail: `Connected to Sage. Retrieved ${accounts.length} ledger accounts.`,
      };
    } catch (error) {
      return {
        ok: false,
        detail:
          error instanceof Error ? error.message : String(error),
      };
    }
  },

  async accounts() {
    const client = await createClient();
    const rawAccounts = await client.ledgerAccounts();

    return rawAccounts
      .map(normalizeLedgerAccount)
      .filter((account) => account !== null);
  },

  async parties() {
    const client = await createClient();
    const rawContacts = await client.contacts();

    return rawContacts
      .map(normalizeParty)
      .filter((party) => party !== null);
  },

  async invoices() {
    const client = await createClient();

    const [salesInvoices, purchaseInvoices] = await Promise.all([
      client.salesInvoices(),
      client.purchaseInvoices(),
    ]);

    const normalizedSales = salesInvoices
      .map(normalizeSalesInvoice)
      .filter((invoice) => invoice !== null);

    const normalizedPurchases = purchaseInvoices
      .map(normalizePurchaseInvoice)
      .filter((invoice) => invoice !== null);

    return [...normalizedSales, ...normalizedPurchases];
  },

  async bankTransactions() {
    const client = await createClient();

    const [payments, bankAccounts, settings] = await Promise.all([
      client.otherPayments(),
      client.bankAccounts(),
      client.financialSettings(),
    ]);

    return payments
      .map((payment) =>
        normalizeOtherPayment(
          payment,
          bankAccounts,
          settings.base_currency.id,
        ),
      )
      .filter((transaction) => transaction !== null);
  },
};

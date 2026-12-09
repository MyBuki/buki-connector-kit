import type { FinanceProvider } from "../providers/types";
import { SageClient, configFromEnv } from "./client";
import {
  normalizeAccounts,
  normalizeBankTransactions,
  normalizeParties,
  normalizePurchaseInvoices,
  normalizeSalesInvoices,
  type InvoiceNormalizationDiagnostic,
} from "./normalize";

function reportInvoiceDiagnostic(diagnostic: InvoiceNormalizationDiagnostic): void {
  const line = diagnostic.lineIndex === undefined ? "" : ` line #${diagnostic.lineIndex}`;
  console.warn(`Sage normalization skipped ${diagnostic.collection} ${diagnostic.sourceId}${line}: ${diagnostic.issue}`);
}

export const sageProvider: FinanceProvider = {
  source: "sage",

  async health() {
    try {
      const client = new SageClient(configFromEnv());
      await client.accounts();
      return { ok: true, detail: "Sage Accounting API reachable and Sage credentials accepted" };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : String(err) };
    }
  },

  async accounts() {
    const client = new SageClient(configFromEnv());
    return normalizeAccounts(await client.accounts());
  },

  async parties() {
    const client = new SageClient(configFromEnv());
    return normalizeParties(await client.contacts());
  },

  async invoices(since?: string) {
    const client = new SageClient(configFromEnv());
    const [sales, purchases] = await Promise.all([
      client.salesInvoices(since),
      client.purchaseInvoices(since),
    ]);
    return [
      ...normalizeSalesInvoices(sales, reportInvoiceDiagnostic),
      ...normalizePurchaseInvoices(purchases, reportInvoiceDiagnostic),
    ];
  },

  async bankTransactions(since?: string) {
    const client = new SageClient(configFromEnv());
    const [entries, bankAccounts] = await Promise.all([
      client.ledgerEntries(since),
      client.bankAccounts(),
    ]);
    return normalizeBankTransactions(entries, bankAccounts);
  },
};

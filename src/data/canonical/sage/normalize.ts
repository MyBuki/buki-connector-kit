import type {
  BankTransaction,
  Invoice,
  LedgerAccount,
  Party,
} from "../types";
import type {
  SageBankAccount,
  SageContact,
  SageInvoiceLine,
  SageLedgerAccount,
  SageLedgerEntry,
  SagePurchaseInvoice,
  SageSalesInvoice,
} from "./raw/types";

export const canonicalId = (sourceId: string) => `sage:${sourceId}`;

function refId(ref: { id?: string } | null | undefined): string | undefined {
  return typeof ref?.id === "string" && ref.id ? ref.id : undefined;
}

function currencyCode(currency: { id?: string; displayed_as?: string } | string | null | undefined): string | undefined {
  if (typeof currency === "string" && /^[A-Z]{3}$/.test(currency)) return currency;
  if (typeof currency === "string") return undefined;
  if (currency?.displayed_as && /^[A-Z]{3}$/.test(currency.displayed_as)) return currency.displayed_as;
  return currency?.id && /^[A-Z]{3}$/.test(currency.id) ? currency.id : undefined;
}

function accountType(account: SageLedgerAccount): LedgerAccount["type"] {
  const text = [
    account.ledger_account_classification?.displayed_as,
    account.ledger_account_classification?.id,
    account.ledger_account_group?.displayed_as,
    account.ledger_account_group?.id,
    account.ledger_account_type?.displayed_as,
  ].filter(Boolean).join(" ").toLowerCase();
  if (/asset|bank|cash/.test(text)) return "asset";
  if (/liabil|creditor|payable/.test(text)) return "liability";
  if (/equity|capital/.test(text)) return "equity";
  if (/income|revenue|sales/.test(text)) return "income";
  return "expense";
}

export function normalizeAccounts(raw: SageLedgerAccount[]): LedgerAccount[] {
  return raw.filter((a) => typeof a.id === "string" && a.id && (a.name || a.display_name)).map((a) => {
    const account: LedgerAccount = {
      id: canonicalId(a.id),
      source: "sage",
      sourceId: a.id,
      name: a.name || a.display_name || "",
      type: accountType(a),
    };
    if (typeof a.nominal_code === "number") account.code = String(a.nominal_code);
    if (a.updated_at) account.sourceUpdatedAt = a.updated_at;
    return account;
  });
}

function contactKind(raw: SageContact): Party["kind"] {
  const kinds = (raw.contact_types ?? []).map((t) => `${t.displayed_as ?? ""} ${t.name ?? ""}`.toLowerCase()).join(" ");
  const customer = kinds.includes("customer") || kinds.includes("sales");
  const supplier = kinds.includes("supplier") || kinds.includes("vendor") || kinds.includes("purchase");
  if (customer && supplier) return "both";
  if (supplier) return "supplier";
  return "customer";
}

export function normalizeParties(raw: SageContact[]): Party[] {
  return raw.filter((p) => typeof p.id === "string" && p.id && (p.name || p.displayed_as)).map((p) => {
    const party: Party = {
      id: canonicalId(p.id),
      source: "sage",
      sourceId: p.id,
      name: p.name || p.displayed_as || "",
      kind: contactKind(p),
    };
    if (typeof p.email === "string" && p.email) party.email = p.email;
    if (p.updated_at) party.sourceUpdatedAt = p.updated_at;
    return party;
  });
}

function statusOf(raw: string | { id?: string; displayed_as?: string; name?: string } | null | undefined): Invoice["status"] | null {
  const value = typeof raw === "string"
    ? raw
    : [raw?.displayed_as, raw?.name, raw?.id].filter(Boolean).join(" ");
  const s = value.trim().toLowerCase().replace(/[_-]+/g, " ");
  if (s.includes("draft")) return "draft";
  if (s.includes("void")) return "void";
  if (s.includes("paid") && s.includes("part")) return "part_paid";
  if (s.includes("part paid") || s.includes("part_paid")) return "part_paid";
  if (s.includes("paid")) return "paid";
  if (s.includes("unpaid") || s.includes("overdue") || s.includes("open")) return "unpaid";
  return null;
}

function invoiceLine(line: SageInvoiceLine): { description: string; accountId: string; net: number } | null {
  const accountId = refId(line.ledger_account);
  if (!accountId || typeof line.net_amount !== "number") return null;
  const description =
    (typeof line.description === "string" && line.description) ||
    line.displayed_as ||
    line.product?.displayed_as ||
    line.service?.displayed_as ||
    "Description not on file";
  return { description, accountId: canonicalId(accountId), net: line.net_amount };
}

function normalizeInvoice(raw: SageSalesInvoice | SagePurchaseInvoice, kind: Invoice["kind"]): Invoice | null {
  if (!raw.id || !raw.date || typeof raw.total_amount !== "number") return null;
  const status = statusOf(raw.status);
  if (!status) return null;
  let outstanding: number | null = null;
  if (typeof raw.outstanding_amount === "number") outstanding = raw.outstanding_amount;
  else if (status === "paid") outstanding = 0;
  if (outstanding === null) return null;
  const ccy = currencyCode(raw.currency);
  if (!ccy) return null;
  const partyId = refId(raw.contact);
  if (!partyId) return null;
  const inv: Invoice = {
    id: canonicalId(raw.id),
    source: "sage",
    sourceId: raw.id,
    kind,
    partyId: canonicalId(partyId),
    date: raw.date,
    status,
    currency: ccy,
    total: raw.total_amount,
    outstanding,
    lines: (raw.invoice_lines ?? []).map(invoiceLine).filter((line): line is NonNullable<typeof line> => line !== null),
  };
  if (raw.invoice_number) inv.number = raw.invoice_number;
  else if (raw.reference) inv.number = raw.reference;
  if (raw.due_date) inv.dueDate = raw.due_date;
  if (raw.updated_at) inv.sourceUpdatedAt = raw.updated_at;
  return inv;
}

export function normalizeSalesInvoices(raw: SageSalesInvoice[]): Invoice[] {
  return raw.map((i) => normalizeInvoice(i, "sales")).filter((i): i is Invoice => i !== null);
}

export function normalizePurchaseInvoices(raw: SagePurchaseInvoice[]): Invoice[] {
  return raw.map((i) => normalizeInvoice(i, "purchase")).filter((i): i is Invoice => i !== null);
}

export function normalizeBankTransactions(
  entries: SageLedgerEntry[],
  bankAccounts: SageBankAccount[],
): BankTransaction[] {
  const ledgers = new Map<string, { bankId: string; currency: string }>();
  for (const account of bankAccounts) {
    const ledgerId = refId(account.ledger_account);
    if (!ledgerId) continue;
    const currency = currencyCode(account.currency);
    if (!currency) continue;
    ledgers.set(ledgerId, { bankId: account.id, currency });
  }
  const out: BankTransaction[] = [];
  for (const entry of entries) {
    if (!entry.id || !entry.date || entry.deleted) continue;
    const ledgerId = refId(entry.ledger_account);
    if (!ledgerId) continue;
    const bank = ledgers.get(ledgerId);
    if (!bank) continue;
    if (typeof entry.debit !== "number" && typeof entry.credit !== "number") continue;
    const debit = typeof entry.debit === "number" ? entry.debit : 0;
    const credit = typeof entry.credit === "number" ? entry.credit : 0;
    const tx: BankTransaction = {
      id: canonicalId(entry.id),
      source: "sage",
      sourceId: entry.id,
      bankAccountId: canonicalId(bank.bankId),
      date: entry.date,
      amount: debit - credit,
      currency: bank.currency,
      description: entry.description || entry.displayed_as || "Transaction not described",
    };
    const accountId = ledgerId ? canonicalId(ledgerId) : undefined;
    if (accountId) tx.accountId = accountId;
    const partyId = refId(entry.contact);
    if (partyId) tx.partyId = canonicalId(partyId);
    if (entry.updated_at) tx.sourceUpdatedAt = entry.updated_at;
    out.push(tx);
  }
  return out;
}

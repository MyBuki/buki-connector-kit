
import type { LedgerAccount } from "../types";
import type { SageLedgerAccount } from "./raw/types";
import type { Party } from "../types";
import type { BankTransaction } from "../types";
import type {
     SageContact,
  SageOtherPayment,
  SageBankAccount,
} from "./raw/types";
import type { Invoice } from "../types";
import type { SageInvoice } from "./raw/types";

function mapAccountType(
  groupId?: string
): LedgerAccount["type"] | null {
  switch (groupId) {
    case "ASSET":
      return "asset";
    case "LIABILITY":
      return "liability";
    case "EQUITY":
      return "equity";
    case "INCOME":
      return "income";
    case "EXPENSE":
      return "expense";
    case "CAPITAL":
  return "equity";
    default:
      return null;
  }
}

export function normalizeLedgerAccount(
  account: SageLedgerAccount
): LedgerAccount | null {
  const type = mapAccountType(account.ledger_account_group?.id);

  if (!type) {
    return null;
  }

  return {
    id: `sage:${account.id}`,
    source: "sage",
    sourceId: account.id,
    code:
      account.nominal_code !== undefined
        ? String(account.nominal_code)
        : undefined,
    name: account.displayed_as,
    type,
    sourceUpdatedAt: account.updated_at,
  };
}

export function normalizeParty(contact: SageContact): Party | null {
  const contactTypeIds = contact.contact_types.map((type) => type.id);

  const hasCustomer = contactTypeIds.includes("CUSTOMER");
  const hasSupplier = contactTypeIds.includes("VENDOR");

  if (!hasCustomer && !hasSupplier) return null;

  const kind: Party["kind"] =
    hasCustomer && hasSupplier
      ? "both"
      : hasCustomer
        ? "customer"
        : "supplier";

  return {
    id: `sage:${contact.id}`,
    source: "sage",
    sourceId: contact.id,
    name: contact.name,
    kind,
    email: contact.email ?? undefined,
    sourceUpdatedAt: contact.updated_at,
  };
}

export function normalizeOtherPayment(
  payment: SageOtherPayment,
  bankAccounts: SageBankAccount[],
  currency: string,
): BankTransaction | null {
 if (!payment.bank_account?.id) {
  return null;
}

if (!payment.bank_account?.id) {
  return null;
}

const bankAccount = bankAccounts.find(
  (account) => account.id === payment.bank_account.id,
);

  // A bank transaction needs its linked ledger account.
  if (!bankAccount?.ledger_account?.id) {
    return null;
  }

  const amount = Number(payment.total_amount);

  if (!Number.isFinite(amount)) {
    return null;
  }

  const ledgerAccountIds = [
    ...new Set(
      payment.payment_lines
        .map((line) => line.ledger_account?.id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  const description =
    payment.payment_lines
      .map((line) => line.details)
      .filter(Boolean)
      .join(", ") || payment.displayed_as;

  return {
    id: `sage:${payment.id}`,
    source: "sage",
    sourceId: payment.id,
    bankAccountId: `sage:${bankAccount.ledger_account.id}`,
    date: payment.date,
    amount: -Math.abs(amount),
    currency,
    description,
    ...(ledgerAccountIds.length === 1
      ? { accountId: `sage:${ledgerAccountIds[0]}` }
      : {}),
    sourceUpdatedAt: payment.updated_at,
  };
}

function mapInvoiceStatus(
  statusId: string,
): Invoice["status"] {
  switch (statusId) {
    case "DRAFT":
      return "draft";

    case "UNPAID":
      return "unpaid";

    case "PART_PAID":
      return "part_paid";

    case "PAID":
      return "paid";

    case "VOID":
    case "DELETED":
      return "void";

    default:
      return "unpaid";
  }
}

function normalizeInvoice(
  invoice: SageInvoice,
  kind: Invoice["kind"],
): Invoice | null {
  if (!invoice.contact?.id) {
    return null;
  }

  const lines = invoice.invoice_lines.map((line) => ({
    description: line.description || line.displayed_as,
    accountId: `sage:${line.ledger_account.id}`,
    net: Number(line.net_amount),
  }));

  if (
    lines.some(
      (line) =>
        !Number.isFinite(line.net) ||
        !line.accountId ||
        !line.description,
    )
  ) {
    return null;
  }

  return {
    id: `sage:${invoice.id}`,
    source: "sage",
    sourceId: invoice.id,
    kind,
    partyId: `sage:${invoice.contact.id}`,
    number: invoice.invoice_number || invoice.displayed_as,
    date: invoice.date,
    dueDate: invoice.due_date || undefined,
    status: mapInvoiceStatus(invoice.status.id),
    currency: invoice.currency.id,
    total: Number(invoice.total_amount),
    outstanding: Number(invoice.outstanding_amount),
    lines,
    sourceUpdatedAt: invoice.updated_at,
  };
}

export function normalizeSalesInvoice(
  invoice: SageInvoice,
): Invoice | null {
  return normalizeInvoice(invoice, "sales");
}

export function normalizePurchaseInvoice(
  invoice: SageInvoice,
): Invoice | null {
  return normalizeInvoice(invoice, "purchase");
}

import { describe, expect, it } from "vitest";
import {
  normalizeAccounts,
  normalizeBankTransactions,
  normalizeParties,
  normalizePurchaseInvoices,
  normalizeSalesInvoices,
} from "./normalize";

describe("Sage normalization", () => {
  it("maps parties and accounts to canonical ids", () => {
    const parties = normalizeParties([
      { id: "c1", name: "Customer One", contact_types: [{ displayed_as: "Customer" }], email: "a@example.com", updated_at: "2026-12-01T10:00:00Z" },
      { id: "c2", displayed_as: "Supplier One", contact_types: [{ displayed_as: "Supplier" }] },
    ]);
    expect(parties[0]).toMatchObject({ id: "sage:c1", kind: "customer", email: "a@example.com" });
    expect(parties[1]).toMatchObject({ id: "sage:c2", kind: "supplier" });

    const accounts = normalizeAccounts([
      { id: "a1", name: "Software subscriptions", ledger_account_type: { id: "expense", displayed_as: "Expense" } },
      { id: "a2", name: "Operating account", ledger_account_classification: { id: "asset", displayed_as: "Asset" } },
    ]);
    expect(accounts).toContainEqual(expect.objectContaining({ id: "sage:a1", name: "Software subscriptions", type: "expense" }));
    expect(accounts).toContainEqual(expect.objectContaining({ id: "sage:a2", type: "asset" }));
  });

  it("calculates invoice outstanding and leaves due date absent when Sage omits it", () => {
    const sales = normalizeSalesInvoices([
      {
        id: "si1",
        date: "2026-11-10",
        due_date: null,
        contact: { id: "c1" },
        status: { displayed_as: "Part Paid" },
        currency: { id: "GBP", displayed_as: "GBP" },
        total_amount: 100,
        outstanding_amount: 40,
        invoice_number: "INV-1",
        invoice_lines: [{ description: "Hosting", ledger_account: { id: "a1" }, net_amount: 100 }],
      },
    ]);
    expect(sales).toHaveLength(1);
    expect(sales[0]).toMatchObject({
      id: "sage:si1",
      kind: "sales",
      partyId: "sage:c1",
      status: "part_paid",
      currency: "GBP",
      total: 100,
      outstanding: 40,
    });
    expect(sales[0].dueDate).toBeUndefined();
  });

  it("maps purchase totals and software account lines", () => {
    const purchases = normalizePurchaseInvoices([
      {
        id: "pi1",
        date: "2026-11-15",
        contact: { id: "s1" },
        status: "Paid",
        currency: "GBP",
        total_amount: 25,
        outstanding_amount: 0,
        invoice_lines: [{ description: "Software subscription", ledger_account: { id: "a1" }, net_amount: 25 }],
      },
    ]);
    expect(purchases[0].lines).toEqual([{ description: "Software subscription", accountId: "sage:a1", net: 25 }]);
  });

  it("maps ledger entries to signed bank transactions", () => {
    const txns = normalizeBankTransactions(
      [
        { id: "e1", date: "2026-11-20", ledger_account: { id: "bank-ledger" }, debit: 300, credit: null, description: "Customer receipt" },
        { id: "e2", date: "2026-11-21", ledger_account: { id: "bank-ledger" }, debit: null, credit: 50, description: "Software payment" },
      ],
      [{ id: "bank1", ledger_account: { id: "bank-ledger" }, currency: "GBP" }],
    );
    expect(txns).toHaveLength(2);
    expect(txns[0]).toMatchObject({ id: "sage:e1", bankAccountId: "sage:bank1", amount: 300, currency: "GBP" });
    expect(txns[1]).toMatchObject({ id: "sage:e2", bankAccountId: "sage:bank1", amount: -50, currency: "GBP" });
  });
});

export interface SageBase {
  id: string;
  displayed_as?: string;
  created_at?: string;
  updated_at?: string;
}

export interface SageEnvelope<T> {
  $items?: T[];
  $next?: string | null;
  $total?: number;
  $itemsPerPage?: number;
}

export interface SageLedgerAccount extends SageBase {
  name?: string;
  display_name?: string;
  nominal_code?: number;
  ledger_account_group?: SageBase | null;
  ledger_account_type?: SageBase | null;
  ledger_account_classification?: SageBase | null;
}

export interface SageContact extends SageBase {
  name?: string;
  email?: string | null;
  contact_types?: Array<{ id?: string; displayed_as?: string; name?: string }>;
  currency?: SageBase | null;
}

export interface SageInvoiceLine {
  id?: string;
  description?: string | null;
  displayed_as?: string;
  net_amount?: number;
  ledger_account?: SageBase | null;
  product?: SageBase | null;
  service?: SageBase | null;
}

interface SageInvoiceStatus {
  id?: string;
  displayed_as?: string;
  name?: string;
}

interface SageInvoiceBase extends SageBase {
  date?: string;
  due_date?: string | null;
  invoice_number?: string;
  reference?: string;
  contact?: SageBase | null;
  contact_name?: string;
  status?: string | SageInvoiceStatus | null;
  currency?: SageBase | string | null;
  total_amount?: number;
  outstanding_amount?: number;
  total_paid?: number;
  invoice_lines?: SageInvoiceLine[];
  deleted_at?: string | null;
  void_reason?: string | null;
  updated_at?: string;
}

export interface SageSalesInvoice extends SageInvoiceBase {}
export interface SagePurchaseInvoice extends SageInvoiceBase {}

export interface SageBankAccount extends SageBase {
  ledger_account?: SageBase | null;
  currency?: SageBase | string | null;
  name?: string;
  is_active?: boolean;
  deleted_at?: string | null;
}

export interface SageLedgerEntry extends SageBase {
  date?: string;
  credit?: number | null;
  debit?: number | null;
  ledger_account?: SageBase | null;
  transaction?: SageBase | null;
  contact?: SageBase | null;
  description?: string | null;
  deleted?: boolean;
  updated_at?: string;
}

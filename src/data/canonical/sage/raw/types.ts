export interface SageContactSummary {
  id: string;
  displayed_as: string;
  $path?: string;
}
export interface SageAccountGroup {
  id: string;
  displayed_as: string;
}

export interface SageLedgerAccountType {
  id: string;
  displayed_as: string;
  $path?: string;
}

export interface SageLedgerAccount {
  id: string;
  displayed_as: string;
  $path?: string;
  updated_at?: string;
  ledger_account_group?: SageAccountGroup;
  nominal_code?: number;
  ledger_account_type?: SageLedgerAccountType;
}


export interface SageListResponse<T> {
  $total: number;
  $page: number;
  $next: string | null;
  $back: string | null;
  $itemsPerPage: number;
  $items: T[];
}


export interface SageContactType {
  id: string;
  displayed_as: string;
  $path?: string;
}

export interface SageContact {
  id: string;
  displayed_as: string;
  name: string;
  updated_at?: string;
  email?: string | null;
  contact_types: SageContactType[];
}

export interface SageBankAccount {
  id: string;
  displayed_as: string;
  $path?: string;
  created_at?: string;
  updated_at?: string;
  balance?: string;
  nominal_code?: number | null;
  is_active?: boolean;
  is_business_default_bank_account?: boolean;
  bank_account_type?: {
    id: string;
    displayed_as: string;
  };
  ledger_account?: {
    id: string;
    displayed_as: string;
  };
}

export interface SagePaymentLine {
  id: string;
  displayed_as: string;
  ledger_account: {
    id: string;
    displayed_as: string;
    $path?: string;
  };
  details: string;
  tax_rate?: {
    id: string;
    displayed_as: string;
    $path?: string;
  };
  net_amount: string;
  tax_amount: string;
  total_amount: string;
}

export interface SageOtherPayment {
  id: string;
  displayed_as: string;
  $path?: string;
  created_at?: string;
  updated_at?: string;
  transaction?: {
    id: string;
    displayed_as: string;
    $path?: string;
  };
  transaction_type: {
    id: string;
    displayed_as: string;
  };
  payment_method?: {
    id: string;
    displayed_as: string;
  };
  contact?: SageContactSummary | null;
  bank_account: {
    id: string;
    displayed_as: string;
    $path?: string;
  };
  date: string;
  net_amount: string;
  tax_amount: string;
  total_amount: string;
  reference?: string;
  payment_lines: SagePaymentLine[];
}
export interface SageFinancialSettings {
  id: string;
  base_currency: {
    id: string;
    displayed_as: string;
    $path?: string;
  };
  multi_currency_enabled: boolean;
  updated_at?: string;
}
export interface SageOtherPaymentSummary {
  id: string;
  displayed_as: string;
  $path?: string;
}
export interface SageSalesInvoiceSummary {
  id: string;
  displayed_as: string;
  $path?: string;
}

export interface SagePurchaseInvoiceSummary {
  id: string;
  displayed_as: string;
  $path?: string;
}

export interface SageInvoiceReference {
  id: string;
  displayed_as: string;
  $path?: string;
}

export interface SageInvoiceLine {
  id: string;
  displayed_as: string;
  description: string;
  ledger_account: SageInvoiceReference;
  quantity: string;
  unit_price: string;
  net_amount: string;
  tax_amount: string;
  total_amount: string;
}

export interface SageInvoice {
  id: string;
  displayed_as: string;
  created_at?: string;
  updated_at?: string;

  transaction?: SageInvoiceReference;
  transaction_type?: SageInvoiceReference;

  contact: SageInvoiceReference | null;
  contact_name?: string;

  invoice_number?: string;
  reference?: string;

  date: string;
  due_date?: string;

  net_amount: string;
  tax_amount: string;
  total_amount: string;
  total_paid: string;
  outstanding_amount: string;

  currency: {
    id: string;
    displayed_as: string;
  };

  status: {
    id: string;
    displayed_as: string;
  };

  invoice_lines: SageInvoiceLine[];
}

export interface SageInvoiceSummary {
  id: string;
  displayed_as: string;
}

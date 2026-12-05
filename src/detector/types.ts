// --- One bank transaction ---
export interface Transaction {
  id: string;               
  accountIban: string;      
  counterpartyIban: string; // account that receives
  amount: number;           // in EUR
  currency: 'EUR';
  merchant: string;         // e.g. "Supermarkt Wien"
  category: string;         // e.g. "groceries"
  country: string;          // ISO country code, e.g. "AT"
  timestamp: string;        
}

// --- Names of our fraud rules ---
export type RuleCode =
  | 'LARGE_AMOUNT'
  | 'HIGH_VELOCITY' // many transactions in a short time
  | 'NEW_COUNTRY'
  | 'STRUCTURING';

export type Severity = 'low' | 'medium' | 'high';

// --- One alert raised by a rule ---
export interface Alert {
  transactionId: string; // which transaction is suspicious
  rule: RuleCode;        // which rule fired
  severity: Severity;    // how serious
  reason: string;        // human-readable explanation
}
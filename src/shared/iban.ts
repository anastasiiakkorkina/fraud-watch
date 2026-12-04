/**
 * IBAN helpers (ISO 13616 standard).
 *
 * How validation works:
 * 1. Move the first 4 characters (country + check digits) to the end.
 * 2. Replace letters with numbers (A=10, B=11, ... Z=35).
 * 3. Divide the resulting number by 97. A valid IBAN leaves remainder 1.
 * Example: AT61 1904 3002 3457 3201 -> "1904300234573201" + "1029" + "61" -> % 97 === 1
 */

// --- Helper: turn letters into numbers ("AT" -> "1029") ---
function lettersToDigits(value: string): string {
  return value
    .toUpperCase()
    .split('')
    .map((ch) => (ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch))
    .join('');
}

// --- Helper: remainder after dividing a huge number by 97 ---
function mod97(digits: string): number {
  // BigInt: normal JS numbers lose precision above ~16 digits
  return Number(BigInt(digits) % 97n);
}

// --- Check if an IBAN is valid ---
export function isValidIban(input: string): boolean {
  // Remove spaces, make uppercase: "at61 1904 ..." -> "AT611904..."
  const iban = input.replace(/\s+/g, '').toUpperCase();

  // Format check: 2 letters, 2 digits, then 10-30 letters/digits
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;

  // Austrian IBANs are always exactly 20 characters
  if (iban.startsWith('AT') && iban.length !== 20) return false;

  // Checksum: move first 4 chars to the end, remainder must be 1
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  return mod97(lettersToDigits(rearranged)) === 1;
}

// --- Build a valid Austrian IBAN ---
// Format: "AT" + 2 check digits + 5-digit bank code + 11-digit account number
export function makeAustrianIban(bankCode: string, accountNumber: string): string {
  if (!/^\d{1,5}$/.test(bankCode)) throw new Error('Bank code must be up to 5 digits');
  if (!/^\d{1,11}$/.test(accountNumber)) throw new Error('Account number must be up to 11 digits');

  // Pad with zeros: "123" -> "00000000123"
  const bban = bankCode.padStart(5, '0') + accountNumber.padStart(11, '0');

  // Same trick as validation, but with "00" as placeholder check digits
  const checkDigits = 98 - mod97(lettersToDigits(bban + 'AT00'));
  return `AT${String(checkDigits).padStart(2, '0')}${bban}`;
}

// --- Hide the middle part for display: "AT61 **** **** 3201" ---
export function maskIban(iban: string): string {
  return `${iban.slice(0, 4)} **** **** ${iban.slice(-4)}`;
}
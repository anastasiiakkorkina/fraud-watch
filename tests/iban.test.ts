import { describe, expect, it } from 'vitest';
import { isValidIban, makeAustrianIban, maskIban } from '../src/shared/iban';

describe('IBAN', () => {
  // Real example IBAN from the Austrian standard
  it('accepts the official Austrian example IBAN', () => {
    expect(isValidIban('AT61 1904 3002 3457 3201')).toBe(true);
  });

  // One wrong digit must be detected
  it('rejects an IBAN with one wrong digit', () => {
    expect(isValidIban('AT61 1904 3002 3457 3202')).toBe(false);
  });

  // Garbage and wrong length
  it('rejects malformed input', () => {
    expect(isValidIban('hello')).toBe(false);
    expect(isValidIban('AT61190430023457320')).toBe(false); // too short for AT
  });

  // Generated IBANs must always pass validation
  it('builds IBANs that pass validation', () => {
    expect(makeAustrianIban('19043', '234573201')).toBe('AT611904300234573201');
    for (let i = 0; i < 100; i++) {
      const account = String(Math.floor(Math.random() * 1e11));
      expect(isValidIban(makeAustrianIban('20111', account))).toBe(true);
    }
  });

  it('masks the middle of an IBAN', () => {
    expect(maskIban('AT611904300234573201')).toBe('AT61 **** **** 3201');
  });
});
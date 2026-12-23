export interface SpecialOmoBillSpec {
  maturityDate: string;
  ticker: string;
  label: string;
  subtitle: string;
  tenorDays?: number;
  /** Optional confirmed principal in ₦Bn when disclosed; undefined if undisclosed in CBN public API */
  amountBn?: number;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatSpecialOmoBillLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const mon = SHORT_MONTHS[(m ?? 1) - 1] ?? 'Jan';
  return `OMO ${String(d).padStart(2, '0')}-${mon}-${String(y).slice(-2)}`;
}

export function buildSpecialOmoSpec(
  maturityDate: string,
  ticker: string,
  tenorDays?: number,
  amountBn?: number
): SpecialOmoBillSpec {
  const cleanTicker = ticker.replace(/\s+/g, ' ').trim();
  return {
    maturityDate,
    ticker: cleanTicker,
    label: formatSpecialOmoBillLabel(maturityDate),
    tenorDays,
    subtitle: `CBN Special / Bilateral OMO (${cleanTicker}) · Synced via OpenFIGI · Size undisclosed in CBN public API`,
    amountBn,
  };
}

/**
 * Active CBN Special / Bilateral OMO bills (non-Tuesday maturities) verified via OpenFIGI
 * (Bloomberg NGOMOB registry) that are not published in CBN's public Government Securities API
 * or FMDQ's public closing board. Automatically augmented daily by the OpenFIGI sync in server.ts.
 */
export const SPECIAL_OMO_BILLS: SpecialOmoBillSpec[] = [
  buildSpecialOmoSpec('2027-01-07', 'NGOMOB 0 01/07/27 345D', 345),
  buildSpecialOmoSpec('2027-01-14', 'NGOMOB 0 01/14/27 351D', 351),
  buildSpecialOmoSpec('2027-01-21', 'NGOMOB 0 01/21/27 357D', 357),
  buildSpecialOmoSpec('2027-01-28', 'NGOMOB 0 01/28/27 363D', 363),
  buildSpecialOmoSpec('2027-04-26', 'NGOMOB 0 04/26/27 364D', 364),
];

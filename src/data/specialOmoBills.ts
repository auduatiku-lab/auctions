export interface SpecialOmoBillSpec {
  maturityDate: string;
  ticker: string;
  label: string;
  subtitle: string;
  /** Optional confirmed principal in ₦Bn when disclosed; undefined if undisclosed in CBN public API */
  amountBn?: number;
}

/**
 * Active CBN Special / Bilateral OMO bills (Thursday maturities) listed on the
 * institutional NigeriaCBN Bills screen (Bloomberg NGOMOB) that are not published
 * in CBN's public Government Securities API or FMDQ's public closing board.
 */
export const SPECIAL_OMO_BILLS: SpecialOmoBillSpec[] = [
  {
    maturityDate: '2027-01-07',
    ticker: 'NGOMOB 0 01/07/27',
    label: 'OMO 07-Jan-27',
    subtitle: 'CBN Special / Bilateral OMO (NGOMOB 0 01/07/27) · Size undisclosed in CBN public API',
  },
  {
    maturityDate: '2027-01-14',
    ticker: 'NGOMOB 0 01/14/27',
    label: 'OMO 14-Jan-27',
    subtitle: 'CBN Special / Bilateral OMO (NGOMOB 0 01/14/27) · Size undisclosed in CBN public API',
  },
  {
    maturityDate: '2027-01-28',
    ticker: 'NGOMOB 0 01/28/27',
    label: 'OMO 28-Jan-27',
    subtitle: 'CBN Special / Bilateral OMO (NGOMOB 0 01/28/27) · Size undisclosed in CBN public API',
  },
];

import type { ActiveTab } from '../types/auction';

interface HeaderProps {
  activeType: ActiveTab;
  onSelectType: (type: ActiveTab) => void;
}

const NAV_ITEMS: Array<{ label: string; value: ActiveTab }> = [
  { label: 'Upcoming Maturities', value: 'MATURITIES' },
  { label: 'Bills Sec Market', value: 'BILLS_SECONDARY' },
  { label: 'Bonds Sec Market', value: 'BONDS_SECONDARY' },
  { label: 'NTB', value: 'NTB' },
  { label: 'OMO', value: 'OMO' },
  { label: 'FGN Bonds', value: 'BOND' },
  { label: 'Bills Auction Expectation', value: 'BILLS_OUTLOOK' },
  { label: 'Bond Auction Expectation', value: 'BOND_OUTLOOK' },
  { label: 'Quarterly NTB Calendar', value: 'NTB_CALENDAR' },
  { label: 'Quarterly Bond Calendar', value: 'BOND_CALENDAR' },
];

export function Header({
  activeType,
  onSelectType,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
      <div className="max-w-[1280px] mx-auto px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        {/* Zone 1: Single-element Brand wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onSelectType('MATURITIES');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 rounded-sm"
        >
          NairaAuctions
        </a>

        {/* Zone 2: Instrument & Calendar navigation links (always visible) */}
        <nav
          aria-label="Primary navigation"
          className="flex flex-wrap items-center gap-x-3.5 sm:gap-x-4 xl:gap-x-5 gap-y-1.5 text-[11px] sm:text-xs font-medium text-slate-600"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeType === item.value;
            return (
              <button
                key={item.value}
                type="button"
                onClick={() => onSelectType(item.value)}
                className={`py-0.5 border-b-2 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2 rounded-xs ${
                  isActive
                    ? 'border-emerald-700 text-slate-900 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}

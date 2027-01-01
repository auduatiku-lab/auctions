import type { ActiveTab } from '../types/auction';

interface HeaderProps {
  activeType: ActiveTab;
  onSelectType: (type: ActiveTab) => void;
}

const NAV_ITEMS: Array<{ label: string; value: ActiveTab }> = [
  { label: 'Upcoming Maturities', value: 'MATURITIES' },
  { label: 'Bills Sec Market', value: 'BILLS_SECONDARY' },
  { label: 'Bonds Sec Market', value: 'BONDS_SECONDARY' },
  { label: 'Eurobond Sec Market', value: 'EUROBONDS_SECONDARY' },
  { label: 'NTB', value: 'NTB' },
  { label: 'OMO', value: 'OMO' },
  { label: 'FGN Bonds', value: 'BOND' },
  { label: 'Bills Auction Expectation', value: 'BILLS_OUTLOOK' },
  { label: 'Bond Auction Expectation', value: 'BOND_OUTLOOK' },
  { label: 'Quarterly NTB Calendar', value: 'NTB_CALENDAR' },
  { label: 'Quarterly Bond Calendar', value: 'BOND_CALENDAR' },
  { label: 'FX (USD/NGN)', value: 'FX' },
];

export function Header({
  activeType,
  onSelectType,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
      <div className="max-w-[1280px] mx-auto px-2.5 sm:px-4 pt-5 sm:pt-11 pb-2 sm:pb-2.5 flex items-center">
        {/* Instrument & Calendar navigation links (single line on desktop) */}
        <nav
          aria-label="Primary navigation"
          className="w-full flex flex-wrap lg:flex-nowrap items-center lg:justify-between gap-x-2.5 sm:gap-x-4 lg:gap-x-1.5 xl:gap-x-2.5 gap-y-1 text-[10.5px] sm:text-xs lg:text-[9.25px] xl:text-[10.75px] lg:tracking-[-0.02em] xl:tracking-[-0.015em] font-medium text-slate-600"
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

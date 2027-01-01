import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const SYNC_PORT = Number(process.env.SYNC_PORT) || 3099;
const EXISTING_API_BASE = process.env.SYNC_API_BASE?.replace(/\/$/, '') || null;

async function waitForServer(baseUrl, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/special-omo`, {
        signal: AbortSignal.timeout(3000),
      });
      if (res.ok) return;
    } catch {
      // Server still starting
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error(`Timed out waiting for local sync server at ${baseUrl}`);
}

async function fetchJson(url, timeoutMs = 45000) {
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  return res.json();
}

function stableHashPayload(value) {
  return JSON.stringify(value);
}

function stripFetchedAt(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const copy = { ...obj };
  delete copy.fetchedAt;
  return copy;
}

function stripFxVolatile(fx) {
  if (!fx || typeof fx !== 'object') return fx;
  const { fetchedAt: _f, intraday: _i, liveIntradayConnected: _li, ...stable } = fx;
  return stable;
}

function readExistingJsonBetween(filePath, startMarker, endMarker) {
  try {
    const text = fs.readFileSync(filePath, 'utf8');
    const startIdx = text.indexOf(startMarker);
    if (startIdx < 0) return null;
    const afterStart = startIdx + startMarker.length;
    const endIdx = endMarker ? text.indexOf(endMarker, afterStart) : text.lastIndexOf(';');
    if (endIdx < 0) return null;
    const raw = text.slice(afterStart, endIdx).trim().replace(/;$/, '');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function runSync() {
  let serverProc = null;
  const baseUrl = EXISTING_API_BASE ?? `http://127.0.0.1:${SYNC_PORT}`;

  try {
    if (!EXISTING_API_BASE) {
      console.log(`Starting temporary Node backend on port ${SYNC_PORT} for market data sync...`);
      serverProc = spawn(process.execPath, [path.join(ROOT_DIR, 'server.ts')], {
        cwd: ROOT_DIR,
        env: {
          ...process.env,
          NODE_ENV: 'production',
          PORT: String(SYNC_PORT),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      serverProc.stdout?.on('data', (d) => process.stdout.write(`[server] ${d}`));
      serverProc.stderr?.on('data', (d) => process.stderr.write(`[server] ${d}`));
      await waitForServer(baseUrl);
    }

    console.log(`Fetching live market datasets from ${baseUrl}...`);
    const [auctionsRes, calendarsRes, secondaryRes, fxRes, specialOmoRes, eurobondsRes] =
      await Promise.all([
        fetchJson(`${baseUrl}/api/auctions?refresh=true`),
        fetchJson(`${baseUrl}/api/calendars?refresh=true`),
        fetchJson(`${baseUrl}/api/secondary-market?refresh=true`),
        fetchJson(`${baseUrl}/api/fx?refresh=true`),
        fetchJson(`${baseUrl}/api/special-omo?refresh=true`),
        fetchJson(`${baseUrl}/api/eurobonds?refresh=true`),
      ]);

    const updatedFiles = [];

    // 1. Update src/data/auctions.ts if live CBN/DMO auctions changed
    if (Array.isArray(auctionsRes?.auctions) && auctionsRes.auctions.length > 0) {
      const auctionsPath = path.join(ROOT_DIR, 'src/data/auctions.ts');
      const existingAuctions = readExistingJsonBetween(
        auctionsPath,
        'export const AUCTION_RESULTS: AuctionRecord[] = ',
        null
      );
      const nextAuctions = auctionsRes.auctions;
      if (
        !existingAuctions ||
        stableHashPayload(existingAuctions) !== stableHashPayload(nextAuctions)
      ) {
        const auctionsFile = [
          "import type { AuctionRecord } from '../types/auction.ts';",
          '',
          '/**',
          ' * Verified Nigerian fixed-income primary market auction results (CBN NTB, CBN OMO, and DMO FGN Bonds).',
          ' * Automatically synced from CBN Government Securities API & DMO Nigeria circulars.',
          ' * Strictly sorted in reverse-chronological order (most recent auction at the top).',
          ' */',
          `export const AUCTION_RESULTS: AuctionRecord[] = ${JSON.stringify(nextAuctions, null, 2)};`,
          '',
        ].join('\n');
        fs.writeFileSync(auctionsPath, auctionsFile, 'utf8');
        updatedFiles.push(`src/data/auctions.ts (${nextAuctions.length} auctions)`);
      }
    }

    // 2. Update src/data/fallbackSnapshots.ts (Calendars + Secondary Market + Unexpired Bills)
    const todayIso = new Date().toISOString().slice(0, 10);
    const unexpiredBills = [];
    for (const a of auctionsRes?.auctions ?? []) {
      if ((a.type !== 'NTB' && a.type !== 'OMO') || a.status === 'pending') continue;
      for (const t of a.tranches ?? []) {
        if ((t.allottedBn ?? 0) <= 0) continue;
        if (!t.maturityDate || t.maturityDate < todayIso) continue;
        unexpiredBills.push({
          type: a.type,
          auctionDate: a.auctionDate,
          maturityDate: t.maturityDate,
          tenor: t.tenor,
          daysToMaturity: t.daysToMaturity ?? null,
          allottedBn: t.allottedBn,
          stopRate: t.stopRate ?? null,
        });
      }
    }
    unexpiredBills.sort((x, y) => x.maturityDate.localeCompare(y.maturityDate));

    const snapshotsPath = path.join(ROOT_DIR, 'src/data/fallbackSnapshots.ts');
    const existingCal = readExistingJsonBetween(
      snapshotsPath,
      'export const FALLBACK_CALENDARS_SNAPSHOT: CalendarsApiResponse = ',
      '\n\nexport const FALLBACK_SECONDARY_SNAPSHOT'
    );
    const existingSec = readExistingJsonBetween(
      snapshotsPath,
      'export const FALLBACK_SECONDARY_SNAPSHOT: SecondaryMarketApiResponse = ',
      '\n\nexport const FALLBACK_UNEXPIRED_BILLS'
    );
    const existingBills = readExistingJsonBetween(
      snapshotsPath,
      'export const FALLBACK_UNEXPIRED_BILLS: FallbackBillTranche[] = ',
      null
    );

    const hasValidCal =
      Array.isArray(calendarsRes?.ntbQuarters) && calendarsRes.ntbQuarters.length > 0;
    const hasValidSec =
      Array.isArray(secondaryRes?.bills) &&
      secondaryRes.bills.length > 0 &&
      Array.isArray(secondaryRes?.bonds) &&
      secondaryRes.bonds.length > 0;

    const finalCal = hasValidCal ? calendarsRes : existingCal;
    const finalSec = hasValidSec ? secondaryRes : existingSec;
    const finalBills = unexpiredBills.length > 0 ? unexpiredBills : existingBills ?? [];

    const snapshotsChanged =
      !existingCal ||
      !existingSec ||
      !existingBills ||
      stableHashPayload(stripFetchedAt(existingCal)) !==
        stableHashPayload(stripFetchedAt(finalCal)) ||
      stableHashPayload(stripFetchedAt(existingSec)) !==
        stableHashPayload(stripFetchedAt(finalSec)) ||
      stableHashPayload(existingBills) !== stableHashPayload(finalBills);

    if (snapshotsChanged && finalCal && finalSec) {
      const snapshotsContent = [
        'import type {',
        '  CalendarsApiResponse,',
        '  SecondaryMarketApiResponse,',
        "} from '../types/auction.ts';",
        '',
        'export interface FallbackBillTranche {',
        "  type: 'NTB' | 'OMO';",
        '  auctionDate: string;',
        '  maturityDate: string;',
        '  tenor: string;',
        '  daysToMaturity: number | null;',
        '  allottedBn: number;',
        '  stopRate: number | null;',
        '}',
        '',
        `export const FALLBACK_CALENDARS_SNAPSHOT: CalendarsApiResponse = ${JSON.stringify(finalCal, null, 2)};`,
        '',
        `export const FALLBACK_SECONDARY_SNAPSHOT: SecondaryMarketApiResponse = ${JSON.stringify(finalSec, null, 2)};`,
        '',
        `export const FALLBACK_UNEXPIRED_BILLS: FallbackBillTranche[] = ${JSON.stringify(finalBills, null, 2)};`,
        '',
      ].join('\n');
      fs.writeFileSync(snapshotsPath, snapshotsContent, 'utf8');
      updatedFiles.push(
        `src/data/fallbackSnapshots.ts (FMDQ ${finalSec.asOfDate}, ${finalSec.bills.length} bills, ${finalSec.bonds.length} bonds)`
      );
    }

    // 3. Update src/data/fallbackFx.ts when official close, parallel rate, or CBN history changes
    if (fxRes?.official && fxRes?.parallel) {
      const fxPath = path.join(ROOT_DIR, 'src/data/fallbackFx.ts');
      const existingFx = readExistingJsonBetween(
        fxPath,
        'export const FALLBACK_FX_SNAPSHOT: FxApiResponse = ',
        null
      );
      const fxChanged =
        !existingFx ||
        stableHashPayload(stripFxVolatile(existingFx)) !==
          stableHashPayload(stripFxVolatile(fxRes));

      if (fxChanged) {
        const fxContent = [
          "import type { FxApiResponse } from '../types/auction.ts';",
          '',
          '/**',
          ' * Verified USD/NGN official (CBN NFEM) and Lagos parallel market snapshot.',
          ' * Automatically synced from CBN & Lagos market feeds and replaced live at runtime.',
          ' */',
          `export const FALLBACK_FX_SNAPSHOT: FxApiResponse = ${JSON.stringify(fxRes, null, 2)};`,
          '',
        ].join('\n');
        fs.writeFileSync(fxPath, fxContent, 'utf8');
        updatedFiles.push(
          `src/data/fallbackFx.ts (Official ${fxRes.official.asOfDate}, Parallel ${fxRes.parallel.asOfDate})`
        );
      }
    }

    // 4. Update src/data/specialOmoBills.ts if OpenFIGI discovered new active non-Tuesday Special OMO bills
    if (Array.isArray(specialOmoRes?.bills) && specialOmoRes.bills.length > 0) {
      const specPath = path.join(ROOT_DIR, 'src/data/specialOmoBills.ts');
      const existingContent = fs.readFileSync(specPath, 'utf8');
      const lines = specialOmoRes.bills.map((b) => {
        const args = [JSON.stringify(b.maturityDate), JSON.stringify(b.ticker)];
        if (typeof b.tenorDays === 'number') {
          args.push(String(b.tenorDays));
          if (typeof b.amountBn === 'number') args.push(String(b.amountBn));
        } else if (typeof b.amountBn === 'number') {
          args.push('undefined', String(b.amountBn));
        }
        return `  buildSpecialOmoSpec(${args.join(', ')}),`;
      });
      const marker = 'export const SPECIAL_OMO_BILLS: SpecialOmoBillSpec[] = [\n';
      const startIdx = existingContent.indexOf(marker);
      const endIdx = existingContent.indexOf('\n];', startIdx);
      if (startIdx >= 0 && endIdx > startIdx) {
        const nextContent =
          existingContent.slice(0, startIdx + marker.length) +
          lines.join('\n') +
          existingContent.slice(endIdx);
        if (nextContent !== existingContent) {
          fs.writeFileSync(specPath, nextContent, 'utf8');
          updatedFiles.push(
            `src/data/specialOmoBills.ts (${specialOmoRes.bills.length} Special OMO lines)`
          );
        }
      }
    }

    // 5. Update src/data/fallbackEurobonds.ts when SSA Eurobond secondary market prices change
    if (Array.isArray(eurobondsRes?.bonds) && eurobondsRes.bonds.length > 0) {
      const euroPath = path.join(ROOT_DIR, 'src/data/fallbackEurobonds.ts');
      const existingEuro = readExistingJsonBetween(
        euroPath,
        'export const FALLBACK_EUROBONDS_SNAPSHOT: EurobondMarketApiResponse = ',
        null
      );
      const euroChanged =
        !existingEuro ||
        stableHashPayload(stripFetchedAt(existingEuro)) !==
          stableHashPayload(stripFetchedAt(eurobondsRes));

      if (euroChanged) {
        const euroContent = [
          "import type { EurobondMarketApiResponse } from '../types/auction.ts';",
          '',
          '/**',
          ' * Verified Sub-Saharan Africa (SSA) Eurobond secondary market snapshot.',
          ' * Automatically synced from African Eurobond OTC composite & live European exchange feeds (Stuttgart FXplus / Frankfurt).',
          ' */',
          `export const FALLBACK_EUROBONDS_SNAPSHOT: EurobondMarketApiResponse = ${JSON.stringify(eurobondsRes, null, 2)};`,
          '',
        ].join('\n');
        fs.writeFileSync(euroPath, euroContent, 'utf8');
        updatedFiles.push(
          `src/data/fallbackEurobonds.ts (${eurobondsRes.bonds.length} SSA Eurobonds, as of ${eurobondsRes.asOfDate})`
        );
      }
    }

    if (updatedFiles.length === 0) {
      console.log('No market data changes detected — skipping file writes.');
    } else {
      console.log('Updated market data files:');
      for (const f of updatedFiles) console.log(`  - ${f}`);
    }
  } finally {
    if (serverProc && !serverProc.killed) {
      serverProc.kill('SIGTERM');
      serverProc.unref();
    }
  }
}

runSync().catch((err) => {
  console.error('Market data sync failed:', err);
  process.exit(1);
});

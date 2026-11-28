// Rebuilds the Chart Room's stock list from Wikipedia's S&P 500 table: ticker,
// name, GICS sector and sub-industry. Run it by hand now and then (the index
// changes a few times a year); the nightly job reads the saved file.
import { writeFile } from 'node:fs/promises';

const URL = 'https://en.wikipedia.org/w/index.php?title=List_of_S%26P_500_companies&action=raw';
const OUT = 'scripts/market-universe.json';

const raw = await (await fetch(URL, { headers: { 'User-Agent': 'atlas-trading-desk (github.com/kestrelkua/atlas-trading-desk)' } })).text();
const table = raw.slice(raw.indexOf('id="constituents"'));
const body = table.slice(0, table.indexOf('\n|}'));

// "[[Apple Inc.|Apple]]" -> "Apple", "[[3M]]" -> "3M"
const plain = (s) => s.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/\{\{[^}]*\}\}/g, '').replace(/<[^>]*>/g, '').trim();

const stocks = [];
for (const row of body.split('\n|-').slice(1)) {
  // Cells usually sit one per line, but some rows put several on one line.
  const cells = row
    .split('\n')
    .filter((l) => l.startsWith('|'))
    .flatMap((l) => l.replace(/^\|\|?/, '').split('||'))
    .map((c) => c.trim());
  const sym = cells[0]?.match(/Symbol\|([^}|]+)/)?.[1];
  if (!sym) continue;
  // Yahoo writes share classes with a dash: BRK.B -> BRK-B.
  stocks.push({ t: sym.trim().replace('.', '-'), name: plain(cells[1]), sector: plain(cells[2]), sub: plain(cells[3]) });
}
if (stocks.length < 480) throw new Error(`Only parsed ${stocks.length} stocks; the table format may have changed.`);
stocks.sort((a, b) => a.t.localeCompare(b.t));
await writeFile(OUT, JSON.stringify({ source: 'Wikipedia: List of S&P 500 companies', updated: new Date().toISOString().slice(0, 10), stocks }, null, 0) + '\n');
const bySector = {};
for (const s of stocks) bySector[s.sector] = (bySector[s.sector] ?? 0) + 1;
console.log(`${stocks.length} stocks`, bySector);

// Cotizaciones de las sedes que cotizan en bolsa (Yahoo Finance, datos públicos con el
// retraso habitual de cada mercado). Lo guarda en data/quotes.json.
// Uso: node scripts/quotes.mjs   (Node 18+, sin dependencias)
import { readFile, writeFile } from "node:fs/promises";

const root = new URL("../data/", import.meta.url);
const sedes = JSON.parse(await readFile(new URL("sedes.json", root), "utf8"));
const syms = [...new Set(sedes.map((s) => s.ticker).filter(Boolean))];
let prev = {};
try { prev = JSON.parse(await readFile(new URL("quotes.json", root), "utf8")).q || {}; } catch {}
const q = {};
await Promise.all(syms.map(async (sym) => {
  try {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1d&interval=5m`, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(20000) });
    const m = (await r.json()).chart.result[0];
    const mt = m.meta, p = mt.regularMarketPrice, pc = mt.chartPreviousClose ?? mt.previousClose;
    const closes = (m.indicators?.quote?.[0]?.close || []).filter((x) => x != null);
    const step = Math.max(1, Math.ceil(closes.length / 48)); // mini gráfica del día, ~48 puntos
    q[sym] = {
      p, pc, ch: pc ? (p / pc - 1) * 100 : null, cur: mt.currency, ex: mt.fullExchangeName || mt.exchangeName,
      t: mt.regularMarketTime ? new Date(mt.regularMarketTime * 1000).toISOString() : null,
      open: (() => { const tp = mt.currentTradingPeriod?.regular; const now = Date.now() / 1000; return tp ? now >= tp.start && now <= tp.end : null; })(),
      spark: closes.filter((_, i) => i % step === 0 || i === closes.length - 1).map((x) => +x.toFixed(4)),
    };
  } catch (e) { console.warn(sym, e.message); if (prev[sym]) q[sym] = prev[sym]; }
}));
// sin cambios de precio no se reescribe (evita commits vacíos fuera de horario de mercado)
const sig = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k].p, o[k].t, o[k].open]));
if (sig(q) === sig(prev)) { console.log("OK quotes sin cambios"); process.exit(0); }
await writeFile(new URL("quotes.json", root), JSON.stringify({ generated: new Date().toISOString(), q }));
console.log("OK quotes", Object.keys(q).length, "/", syms.length);

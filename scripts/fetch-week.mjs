// Recoge los avances de la última semana de cada sede y los guarda en data/week.json.
// Fuentes públicas: Europe PMC (publicaciones), ClinicalTrials.gov (ensayos) y Google News (noticias y prensa).
// Uso: node scripts/fetch-week.mjs   (Node 18+, sin dependencias)
import { readFile, writeFile } from "node:fs/promises";

const DAYS = 7;
const root = new URL("../data/", import.meta.url);
const sedes = JSON.parse(await readFile(new URL("sedes.json", root), "utf8"));
const iso = (d) => d.toISOString().slice(0, 10);
const until = new Date();
const since = new Date(until.getTime() - DAYS * 864e5);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = { "User-Agent": "madrid-twin/1.0 (open data demo)" };
// noticias que no son avances (bolsa, eventos, etc.)
const NOISE = /cotizaci|acciones|\bibex\b|selectivo|subidas|bajadas|wall street|bolsa|burs|an[aá]lisis t[eé]cnico|dividend|inversi[oó]n|inversor|navidad|navide|belén|loter[ií]a|aparcamiento|parking|huelga|oposici|empleo|ofertas? de trabajo|esquela|necrol|famos|homenaje|emocionad|l[aá]grimas|se rompe|fallec|muere|muerte de|apuñal|detenid|incendio|tiroteo|atropell|horóscopo|f[uú]tbol|liga|real madrid|atl[eé]tico/i;
const NOISE_SRC = /bolsamania|estrategias de inversi|investing|infobolsa|expansi[oó]n mercados|yahoo/i;

async function getJSON(url, tries = 2) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000 * i) });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return await r.json();
    } catch (e) { if (i >= tries) throw e; await sleep(1500); }
  }
}

async function pubs(s) {
  if (!s.aff) return [];
  const who = s.type === "pharma" || s.type === "tecnologica" ? `AFF:"${s.aff}" AND (AFF:"Spain" OR AFF:"Madrid")` : s.affExtra ? `AFF:"${s.aff}" AND AFF:"${s.affExtra}"` : `AFF:"${s.aff}"`;
  const q = `${who} AND FIRST_PDATE:[${iso(since)} TO ${iso(until)}]`;
  const j = await getJSON(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(q)}&format=json&pageSize=3&resultType=lite&sort=${encodeURIComponent("P_PDATE_D desc")}`);
  return (j.resultList?.result || []).map((r) => ({
    kind: "publicacion",
    title: (r.title || "").replace(/<[^>]+>/g, "").trim(),
    source: r.journalTitle || "Europe PMC",
    date: r.firstPublicationDate || "",
    url: r.doi ? `https://doi.org/${r.doi}` : `https://europepmc.org/article/${r.source}/${r.id}`,
  }));
}

async function trials(s) {
  if (s.type === "institucion" || s.type === "universidad" || s.type === "medio") return [];
  const p = new URLSearchParams({
    pageSize: "2", sort: "LastUpdatePostDate:desc",
    fields: "NCTId,BriefTitle,LastUpdatePostDate,OverallStatus",
    "filter.advanced": `AREA[LastUpdatePostDate]RANGE[${iso(since)},MAX]`,
  });
  if (s.type === "hospital") p.set("query.locn", s.aff);
  else { p.set("query.lead", s.sponsor); p.set("query.locn", "Madrid"); }
  const j = await getJSON("https://clinicaltrials.gov/api/v2/studies?" + p);
  return (j.studies || []).map((st) => {
    const id = st.protocolSection.identificationModule, sm = st.protocolSection.statusModule;
    return {
      kind: "ensayo", title: id.briefTitle,
      source: `ClinicalTrials.gov · ${id.nctId}${sm?.overallStatus ? " · " + sm.overallStatus.toLowerCase().replace(/_/g, " ") : ""}`,
      date: sm?.lastUpdatePostDateStruct?.date || "", url: `https://clinicaltrials.gov/study/${id.nctId}`,
    };
  });
}

const decode = (t) => t.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
// titulares que hablan de avances: se etiquetan como "innovacion"
const INNOV = /innova|descubr|investigaci[oó]n|investigador|nuevo tratamiento|nueva terapia|terapia|f[aá]rmaco|medicamento|vacuna|aprueba|aprobaci|autoriza|tecnolog|inteligencia artificial|\bIA\b|rob[oó]t|cirug[ií]a|gen[eé]tic|pionero|por primera vez|primer hospital|biotec|startup|patente|ensayo cl[ií]nico|nueva t[eé]cnica/i;
const INNOV_Q = "(innovación OR investigación OR descubrimiento OR terapia OR tratamiento OR fármaco OR aprobación OR \"inteligencia artificial\" OR tecnología OR pionero)";
async function newsQuery(q) {
  const r = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=es&gl=ES&ceid=ES:es`, { headers: UA, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`news ${r.status}`);
  const xml = await r.text();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => {
    const tag = (n) => decode((it.match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`)) || [])[1] || "");
    const source = tag("source");
    let title = tag("title");
    if (source && title.endsWith(" - " + source)) title = title.slice(0, -(source.length + 3));
    const d = new Date(tag("pubDate"));
    return { kind: INNOV.test(title) ? "innovacion" : "noticia", title, source: source || "Google News", date: isNaN(d) ? "" : d.toISOString(), url: tag("link") };
  }).filter((n) => !NOISE.test(n.title) && !NOISE_SRC.test(n.source));
}
const fold = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const keyOf = (s) => s.key || s.news.replace(/^(Hospital Universitario de |Hospital Universitario |Hospital de |Hospital |Laboratorios )/, "").replace(/ España$/, "");
async function news(s) {
  // medios de comunicación: sus titulares de salud, tal cual
  if (s.type === "medio") return (await newsQuery(`${s.newsQ} when:${DAYS}d`)).slice(0, 8);
  // dos búsquedas: lo general y lo de innovación; primero lo innovador y lo más reciente
  const base = s.newsQ || `"${s.news}"`;
  const [a, b] = await Promise.allSettled([newsQuery(`${base} when:${DAYS}d`), newsQuery(`${base} ${INNOV_Q} when:${DAYS}d`)]);
  if (a.status === "rejected" && b.status === "rejected") throw a.reason;
  const seen = new Set();
  const key = fold(keyOf(s));
  const innovHits = (b.value || []).filter((n) => fold(n.title).includes(key));
  const all = [...innovHits, ...(a.value || [])].filter((n) => !seen.has(n.title.toLowerCase()) && seen.add(n.title.toLowerCase()));
  const innov = all.filter((n) => n.kind === "innovacion"), rest = all.filter((n) => n.kind !== "innovacion");
  return [...innov.slice(0, 6), ...rest.slice(0, 3)];
}
const out = { generated: new Date().toISOString(), since: iso(since), until: iso(until), sedes: {} };
// lo ya recogido esta semana se conserva aunque una fuente falle en esta pasada
let prev = {};
if (!process.env.FRESH) try { prev = JSON.parse(await readFile(new URL("week.json", root), "utf8")).sedes || {}; } catch {}
for (const s of sedes) {
  const parts = await Promise.allSettled([news(s), pubs(s), trials(s)]);
  parts.forEach((p, i) => p.status === "rejected" && console.warn(s.id, ["news", "pubs", "trials"][i], p.reason.message));
  const seen = new Set();
  const keep = (prev[s.id] || []).map((x) => (x.kind === "noticia" && INNOV.test(x.title) ? { ...x, kind: "innovacion" } : x)).filter((x) => String(x.date).slice(0, 10) >= iso(since) && !((x.kind === "noticia" || x.kind === "innovacion") && (NOISE.test(x.title) || NOISE_SRC.test(x.source))));
  out.sedes[s.id] = [...parts.flatMap((p) => p.value || []), ...keep]
    .filter((x) => x.title && !seen.has(x.title.toLowerCase()) && seen.add(x.title.toLowerCase()))
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
    .slice(0, 16);
  console.log(s.id.padEnd(10), out.sedes[s.id].length);
  await sleep(700);
}
// prensa sanitaria especializada (sin sede en el mapa: sale en el Boletín)
const PRENSA = [["Redacción Médica", "redaccionmedica.com"], ["ConSalud", "consalud.es"], ["Gaceta Médica", "gacetamedica.com"], ["iSanidad", "isanidad.com"]];
const pr = await Promise.allSettled(PRENSA.map(([o, site]) => newsQuery(`site:${site} when:2d`).then((l) => l.slice(0, 8).map((x) => ({ ...x, outlet: o })))));
pr.forEach((p, i) => p.status === "rejected" && console.warn("prensa", PRENSA[i][0], p.reason.message));
out.prensa = pr.flatMap((p) => p.value || []).sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0)).slice(0, 30);
console.log("prensa", out.prensa.length);
await writeFile(new URL("week.json", root), JSON.stringify(out, null, 1));
console.log("OK", Object.values(out.sedes).reduce((n, l) => n + l.length, 0), "items");

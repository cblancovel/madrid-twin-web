// RADAR · núcleo común (funciona igual en Node 18+ y en el navegador, sin dependencias).
// Fuentes públicas: ClinicalTrials.gov API v2 (CORS abierto), AEMPS·CIMA, Google News RSS (solo servidor).

export const fold = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function getJSON(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(40000) });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return JSON.parse((await r.text()).replace(/^﻿/, ""));
    } catch (e) { if (i >= tries) throw e; await sleep(1500 * i); }
  }
}

/* ---------- Centros de la Comunidad de Madrid: nombres canónicos ---------- */
// ClinicalTrials.gov escribe el mismo hospital de muchas formas; aquí se unifican.
// `sede` = id en el gemelo (data/sedes.json) cuando existe.
export const CENTROS = [
  ["lapaz", "H. U. La Paz", /\bla paz\b/, "lapaz"],
  ["doce", "H. U. 12 de Octubre", /12 de octubre|doce de octubre/, "doce"],
  ["gmaranon", "H. G. U. Gregorio Marañón", /maranon/, "gmaranon"],
  ["rycajal", "H. U. Ramón y Cajal", /ramon y cajal/, "rycajal"],
  ["clinico", "H. Clínico San Carlos", /san carlos/, "clinico"],
  ["fjd", "H. U. Fundación Jiménez Díaz", /jimenez diaz|start madrid-fjd/, "fjd"],
  ["phierro", "H. U. Puerta de Hierro", /puerta de hierro/, "phierro"],
  ["princesa", "H. U. de La Princesa", /la princesa/, "princesa"],
  ["getafe", "H. U. de Getafe", /getafe/, "getafe"],
  ["pasturias", "H. U. Príncipe de Asturias", /principe de asturias/, "pasturias"],
  ["fuenla", "H. U. de Fuenlabrada", /fuenlabrada/, "fuenla"],
  ["ileonor", "H. U. Infanta Leonor", /infanta leonor/, "ileonor"],
  ["ninojesus", "H. Infantil U. Niño Jesús", /nino jesus/, "ninojesus"],
  ["alcorcon", "H. U. Fundación Alcorcón", /alcorcon/, "alcorcon"],
  ["isofia", "H. U. Infanta Sofía", /infanta sofia/, "isofia"],
  ["severo", "H. U. Severo Ochoa", /severo ochoa/, "severo"],
  ["hla", "HLA Moncloa", /moncloa/, "hla"],
  ["hmsanchinarro", "HM Sanchinarro (CIOCC)", /sanchinarro|ciocc|clara campal/, "hmsanchinarro"],
  ["vithas", "Vithas Madrid", /vithas/, "vithas"],
  ["quiron", "H. U. Quirónsalud Madrid", /quiron|next oncology/, null],
  ["mdanderson", "MD Anderson Madrid", /md anderson/, null],
  ["beata", "H. Beata María Ana", /beata maria ana|iob madrid/, null],
  ["ruber", "H. Ruber Internacional", /ruber internacional/, null],
  ["cun", "Clínica Universidad de Navarra (Madrid)", /universidad de navarra/, null],
  ["reyjuan", "H. U. Rey Juan Carlos", /rey juan carlos/, null],
  ["mostoles", "H. U. de Móstoles", /universitario de mostoles|hospital de mostoles/, null],
  ["torrejon", "H. U. de Torrejón", /torrejon/, null],
  ["infcristina", "H. U. Infanta Cristina", /infanta cristina/, null],
  ["henares", "H. U. del Henares", /del henares/, null],
  ["sureste", "H. U. del Sureste", /del sureste/, null],
  ["tajo", "H. U. del Tajo", /del tajo/, null],
  ["villalba", "H. U. General de Villalba", /villalba/, null],
  ["hmmontepr", "HM Montepríncipe", /monteprincipe/, null],
  ["hmpuerta", "HM Puerta del Sur", /puerta del sur/, null],
  ["cnio", "CNIO", /cnio|centro nacional de investigaciones oncologicas/, null],
  ["gomezulla", "H. Central de la Defensa Gómez Ulla", /gomez ulla/, null],
  ["sanrafael", "H. San Rafael", /san rafael/, null],
  ["sanjose", "Fundación Instituto San José", /san jose/, null],
];
// centros "anónimos" que algunos promotores publican sin nombre (AstraZeneca, Novartis…)
const ANON = /research site|clinical site|research facility|study center|investigative site|investigational site|clinical trial site|recruiting site|study site|local institution|clinical research site|^site\b|^site \d|investigator site/;
const CITIES = /madrid|pozuelo|majadahonda|fuenlabrada|mostoles|san sebastian de los reyes|alcorcon|leganes|getafe|parla|alcala de henares|torrejon|villalba|boadilla|alcobendas|tres cantos|las rozas|aranjuez|valdemoro|rivas|arganda|coslada|san fernando de henares|villaviciosa|el escorial|san lorenzo|collado|humanes|navalcarnero|usera/;

export function isMadrid(loc) {
  const st = fold(loc.state), city = fold(loc.city);
  if (st && !/madrid|spain|espana|other/.test(st)) return false;
  if (String(loc.country || "Spain") !== "Spain") return false;
  return CITIES.test(city) || /madrid/.test(st);
}
export function centro(facility) {
  const f = fold(facility);
  if (!f || ANON.test(f)) return { key: "_anon", name: "Centro sin identificar (lo oculta el promotor)", sede: null, anon: true };
  for (const [key, name, rx, sede] of CENTROS) if (rx.test(f)) return { key, name, sede };
  const clean = String(facility).split(/[;,(]/)[0].trim();
  return { key: "x:" + fold(clean).replace(/[^a-z0-9]+/g, "-").slice(0, 60), name: clean, sede: null };
}

/* ---------- ClinicalTrials.gov ---------- */
const CT = "https://clinicaltrials.gov/api/v2/studies?";
const FIELDS = "NCTId,BriefTitle,OverallStatus,Phase,LeadSponsorName,LeadSponsorClass,StartDate,LastUpdatePostDate,StudyFirstPostDate,Condition,LocationFacility,LocationCity,LocationState,LocationCountry,LocationStatus,LocationContactName,LocationContactRole";
export const ACTIVE = ["RECRUITING", "NOT_YET_RECRUITING", "ACTIVE_NOT_RECRUITING", "ENROLLING_BY_INVITATION"];

export async function ctgov(params, max = 3000) {
  const out = []; let token = "", total = 0;
  do {
    const p = new URLSearchParams({ pageSize: "1000", countTotal: "true", fields: FIELDS, "query.locn": "Madrid", ...params });
    if (token) p.set("pageToken", token);
    const j = await getJSON(CT + p);
    total = j.totalCount ?? total;
    out.push(...(j.studies || []).map(slim));
    token = j.nextPageToken || "";
  } while (token && out.length < max);
  return { total, studies: out };
}
function slim(st) {
  const ps = st.protocolSection || {};
  const locs = (ps.contactsLocationsModule?.locations || []).filter(isMadrid);
  return {
    id: ps.identificationModule?.nctId, title: ps.identificationModule?.briefTitle || "",
    status: ps.statusModule?.overallStatus || "",
    phase: (ps.designModule?.phases || []).filter((x) => x !== "NA").map((x) => x.replace("EARLY_PHASE1", "F0").replace("PHASE", "F")).join("/"),
    sponsor: ps.sponsorCollaboratorsModule?.leadSponsor?.name || "",
    industry: ps.sponsorCollaboratorsModule?.leadSponsor?.class === "INDUSTRY",
    start: ps.statusModule?.startDateStruct?.date || "",
    posted: ps.statusModule?.studyFirstPostDateStruct?.date || "",
    updated: ps.statusModule?.lastUpdatePostDateStruct?.date || "",
    cond: (ps.conditionsModule?.conditions || []).slice(0, 3).join(", "),
    sites: locs.map((l) => ({ ...centro(l.facility), status: l.status || "",
      pi: (l.contacts || []).filter((c) => /PRINCIPAL_INVESTIGATOR/.test(c.role || "")).map((c) => cleanName(c.name)).filter(Boolean) })),
  };
}
// "Luis Paz-Ares Rodriguez, MD, PhD" → "Luis Paz-Ares Rodriguez"; descarta "PI designado por el promotor"
export const cleanName = (n) => { const x = String(n || "").split(",")[0].replace(/^(dr|dra|prof)\.?\s+/i, "").replace(/\s+(md|phd|m\.d\.|dr\.?)$/i, "").trim(); return /sponsor|principal investigator|investigator|study director|medical director|clinical trial/i.test(x) ? "" : x; };
const matchAny = (txt, list) => list.some((s) => fold(txt).includes(fold(s)));

/* ---------- Selección de centros ---------- */
// Para un área terapéutica: qué centros de Madrid tienen más experiencia reciente en ensayos,
// sobre todo de industria y fases tempranas, y cuánta competencia por pacientes tienen ahora.
export async function siteSelection({ cond, years = 5, competitors = [], extra = null }) {
  const since = `${new Date().getFullYear() - years}-01-01`;
  const { total, studies } = await ctgov({ "query.cond": cond, "filter.advanced": `AREA[StartDate]RANGE[${since},MAX]` });
  const C = new Map(); let anon = 0;
  for (const s of studies) {
    const seen = new Set();
    for (const site of s.sites) {
      if (site.anon) { anon++; continue; }
      if (seen.has(site.key)) continue; seen.add(site.key);
      const c = C.get(site.key) || { key: site.key, name: site.name, sede: site.sede, n: 0, ind: 0, early: 0, act: 0, actComp: 0, spons: {}, pis: {}, recent: [] };
      const active = site.status ? /RECRUITING|NOT_YET/.test(site.status) : ACTIVE.includes(s.status);
      c.n++; if (s.industry) c.ind++; if (/F0|F1/.test(s.phase) || s.phase === "F2") c.early++;
      if (active) { c.act++; if (competitors.length && matchAny(s.sponsor, competitors)) c.actComp++; }
      c.spons[s.sponsor] = (c.spons[s.sponsor] || 0) + 1;
      site.pi.forEach((n) => { const k = fold(n); (c.pis[k] ||= { n, k: 0 }).k++; });
      c.recent.push({ id: s.id, title: s.title, phase: s.phase, sponsor: s.sponsor, status: s.status, start: s.start });
      C.set(site.key, c);
    }
  }
  const list = [...C.values()].filter((c) => c.n >= 2 || c.sede);
  const mx = (k) => Math.max(1, ...list.map((c) => Math.log1p(c[k])));
  const M = { ind: mx("ind"), n: mx("n"), early: mx("early") };
  for (const c of list) {
    const sat = c.n ? Math.min(1, c.act / Math.max(3, c.n)) : 0;               // % de su actividad que ya está reclutando
    const parts = {
      industria: Math.log1p(c.ind) / M.ind, experiencia: Math.log1p(c.n) / M.n,
      fasesTempranas: Math.log1p(c.early) / M.early, disponibilidad: 1 - sat,
    };
    c.score = Math.round(100 * (0.45 * parts.industria + 0.25 * parts.experiencia + 0.15 * parts.fasesTempranas + 0.15 * parts.disponibilidad));
    c.parts = Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, +v.toFixed(2)]));
    c.topSponsors = Object.entries(c.spons).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, k]) => ({ n, k }));
    c.investigadores = Object.values(c.pis).sort((a, b) => b.k - a.k).slice(0, 3);
    c.recent = c.recent.sort((a, b) => (b.start || "").localeCompare(a.start || "")).slice(0, 5);
    const x = c.sede && extra?.sedes?.[c.sede];
    if (x?.le_q || x?.le_c) c.listaEspera = { quirurgica: x.le_q?.pac ?? null, consultas: x.le_c?.pac ?? null, year: x.le_q?.year || x.le_c?.year };
    delete c.spons; delete c.pis;
  }
  list.sort((a, b) => b.score - a.score || b.n - a.n);
  return { cond, since, generated: new Date().toISOString(), totalEnsayos: total, analizados: studies.length, sitiosAnonimos: anon, centros: list.slice(0, 40) };
}

/* ---------- Instantánea para alertas ---------- */
// Ensayos activos en Madrid de los competidores y de las áreas vigiladas.
export async function trialSnapshot({ competitors = [], conds = [] }) {
  const snap = {};
  const add = (s, why) => {
    const sites = [...new Set(s.sites.filter((x) => !x.anon).map((x) => x.key))];
    const names = Object.fromEntries(s.sites.filter((x) => !x.anon).map((x) => [x.key, x.name]));
    const o = (snap[s.id] ||= { id: s.id, title: s.title, sponsor: s.sponsor, phase: s.phase, status: s.status, posted: s.posted, cond: s.cond, sites, names, why: [] });
    if (!o.why.includes(why)) o.why.push(why);
  };
  const st = { "filter.overallStatus": ACTIVE.join(",") };
  for (const c of competitors) { (await ctgov({ ...st, "query.lead": c }, 2000)).studies.filter((s) => matchAny(s.sponsor, [c])).forEach((s) => add(s, "competidor:" + c)); await sleep(300); }
  for (const c of conds) { (await ctgov({ ...st, "query.cond": c }, 2000)).studies.forEach((s) => add(s, "area:" + c)); await sleep(300); }
  return snap;
}

/* ---------- CIMA · problemas de suministro activos ---------- */
export async function cimaActive() {
  const all = [];
  for (let pg = 1; pg < 25; pg++) {
    const j = await getJSON(`https://cima.aemps.es/cima/rest/psuministro?pagina=${pg}`);
    all.push(...(j.resultados || []));
    if (all.length >= j.totalFilas || !(j.resultados || []).length) break;
  }
  return all.filter((r) => r.activo).map((r) => ({ cn: String(r.cn), name: r.nombre, ini: new Date(r.fini).toISOString().slice(0, 10), fin: r.ffin ? new Date(r.ffin).toISOString().slice(0, 10) : "", obs: r.observ || "" }));
}

/* ---------- Noticias (Google News RSS; solo desde servidor) ---------- */
export async function news(q, days = 2) {
  const r = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(q + " when:" + days + "d")}&hl=es&gl=ES&ceid=ES:es`, { signal: AbortSignal.timeout(20000) });
  const x = await r.text();
  const tag = (s, t) => (s.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1]?.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim() || "";
  return [...x.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => ({ title: tag(m[1], "title"), url: tag(m[1], "link"), date: new Date(tag(m[1], "pubDate")).toISOString(), source: tag(m[1], "source") })).slice(0, 10);
}

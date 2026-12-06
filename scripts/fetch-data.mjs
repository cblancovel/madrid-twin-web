// Datos de cada sede (no noticias): ensayos clínicos que reclutan, listas de espera y
// problemas de suministro de medicamentos. Lo guarda en data/extra.json.
// Fuentes públicas:
//   - ClinicalTrials.gov API v2 (ensayos en reclutamiento)
//   - Comunidad de Madrid, datos abiertos (listas de espera por hospital, dato anual)
//   - AEMPS · CIMA (problemas de suministro activos y laboratorio titular)
// Uso: node scripts/fetch-data.mjs   (Node 18+, sin dependencias)
import { readFile, writeFile } from "node:fs/promises";

const root = new URL("../data/", import.meta.url);
const sedes = JSON.parse(await readFile(new URL("sedes.json", root), "utf8"));
const UA = { "User-Agent": "madrid-twin/1.0 (open data demo)" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fold = (t) => String(t).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
async function getJSON(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return JSON.parse((await r.text()).replace(/^﻿/, ""));
    } catch (e) { if (i >= tries) throw e; await sleep(2000 * i); }
  }
}
let prev = {};
try { prev = JSON.parse(await readFile(new URL("extra.json", root), "utf8")); } catch {}
const out = { generated: new Date().toISOString(), sedes: {}, aemps: prev.aemps || null };
const put = (id, k, v) => ((out.sedes[id] ||= {})[k] = v);

/* ---------- Ensayos clínicos en reclutamiento ---------- */
async function recruiting(s) {
  const p = new URLSearchParams({
    pageSize: "6", countTotal: "true", sort: "LastUpdatePostDate:desc",
    fields: "NCTId,BriefTitle,LastUpdatePostDate,Phase,LeadSponsorName,Condition",
    "filter.overallStatus": "RECRUITING",
  });
  if (s.type === "hospital") p.set("query.locn", s.aff);
  else { p.set("query.lead", s.sponsor); p.set("query.locn", "Madrid"); }
  const j = await getJSON("https://clinicaltrials.gov/api/v2/studies?" + p);
  return {
    total: j.totalCount || 0,
    list: (j.studies || []).map((st) => {
      const ps = st.protocolSection;
      return {
        id: ps.identificationModule.nctId, title: ps.identificationModule.briefTitle,
        phase: (ps.designModule?.phases || []).filter((x) => x !== "NA").map((x) => x.replace("PHASE", "F")).join("/"),
        sponsor: ps.sponsorCollaboratorsModule?.leadSponsor?.name || "",
        cond: (ps.conditionsModule?.conditions || []).slice(0, 2).join(", "),
        date: ps.statusModule?.lastUpdatePostDateStruct?.date || "",
      };
    }),
  };
}
for (const s of sedes) {
  if (!["hospital", "pharma", "tecnologica"].includes(s.type)) continue;
  try { put(s.id, "trials", await recruiting(s)); }
  catch (e) { console.warn("trials", s.id, e.message); if (prev.sedes?.[s.id]?.trials) put(s.id, "trials", prev.sedes[s.id].trials); }
  await sleep(400);
}
console.log("ensayos ok");

/* ---------- Listas de espera (Comunidad de Madrid, dato anual por hospital) ---------- */
const LE = { q: "lista_de_espera_quirurgica_por_hospitales", c: "lista_espera_consultas_externas_por_hospitales", p: "lista_de_espera_pruebas_diagnosticas_por_hospitales" };
for (const [k, pkg] of Object.entries(LE)) {
  try {
    const meta = await getJSON(`https://datos.comunidad.madrid/api/3/action/package_show?id=${pkg}`);
    const res = meta.result.resources.find((r) => /json/i.test(r.format)) || meta.result.resources[0];
    const j = await getJSON(res.url);
    const rows = Array.isArray(j) ? j : Object.values(j).find(Array.isArray);
    for (const s of sedes) {
      if (!s.le) continue;
      const key = fold(s.le);
      const mine = rows.filter((r) => fold(r.Concepto).includes(key));
      const years = [...new Set(mine.map((r) => r["Año"]))].sort();
      const y = years.at(-1); if (!y) continue;
      const val = (yr, m) => { const r = mine.find((x) => x["Año"] === yr && x.Medida === m); return r ? +r.Valor : null; };
      const py = years.at(-2);
      put(s.id, "le_" + k, { year: y, pac: val(y, "Pacientes"), dem: val(y, "Demora media"), prevPac: py ? val(py, "Pacientes") : null, prevDem: py ? val(py, "Demora media") : null });
    }
    console.log("lista de espera", k, "ok");
  } catch (e) {
    console.warn("lista de espera", k, e.message);
    for (const [id, v] of Object.entries(prev.sedes || {})) if (v["le_" + k]) put(id, "le_" + k, v["le_" + k]);
  }
}

/* ---------- CIMA · problemas de suministro activos ---------- */
let labs = {};
try { labs = JSON.parse(await readFile(new URL("cima-labs.json", root), "utf8")); } catch {}
try {
  const all = [];
  for (let pg = 1; pg < 20; pg++) {
    const j = await getJSON(`https://cima.aemps.es/cima/rest/psuministro?pagina=${pg}`);
    all.push(...(j.resultados || []));
    if (all.length >= j.totalFilas || !(j.resultados || []).length) break;
  }
  const act = all.filter((r) => r.activo);
  // laboratorio titular de cada medicamento (se guarda para no volver a preguntarlo)
  const need = [...new Set(act.map((r) => r.cn))].filter((cn) => !Array.isArray(labs[cn]));
  for (let i = 0; i < need.length; i += 6) {
    await Promise.all(need.slice(i, i + 6).map(async (cn) => {
      try { const m = await getJSON(`https://cima.aemps.es/cima/rest/medicamento?cn=${cn}`, 2); labs[cn] = [m.labtitular || "", m.nregistro || ""]; } catch { }
    }));
  }
  const item = (r) => ({ cn: r.cn, name: r.nombre.split(/,\s+/)[0].trim(), lab: labs[r.cn]?.[0] || "", nr: labs[r.cn]?.[1] || "", ini: new Date(r.fini).toISOString().slice(0, 10), fin: r.ffin ? new Date(r.ffin).toISOString().slice(0, 10) : "", obs: r.observ || "" });
  act.sort((a, b) => b.fini - a.fini);
  out.aemps = { total: act.length, nuevos7: act.filter((r) => Date.now() - r.fini < 7 * 864e5).length, list: act.slice(0, 8).map(item) };
  for (const s of sedes) {
    if (!s.cima) continue;
    const re = new RegExp(s.cima, "i");
    const mine = act.filter((r) => re.test(labs[r.cn]?.[0] || ""));
    put(s.id, "cima", { total: mine.length, list: mine.slice(0, 6).map(item) });
  }
  await writeFile(new URL("cima-labs.json", root), JSON.stringify(labs));
  console.log("cima ok", act.length, "activos", Object.keys(labs).length, "labs");
} catch (e) {
  console.warn("cima", e.message);
  for (const [id, v] of Object.entries(prev.sedes || {})) if (v.cima) put(id, "cima", v.cima);
}

await writeFile(new URL("extra.json", root), JSON.stringify(out));
console.log("OK extra.json", Object.keys(out.sedes).length, "sedes");

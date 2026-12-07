// Red asistencial de la ciudad de Madrid: centros de salud, especialidades, salud mental,
// adicciones, salud pública y vacunación internacional (sanidad exterior).
// Fuente: Ayuntamiento de Madrid, datos abiertos · "Centros de atención médica".
// Lo guarda en data/centros.json.   Uso: node scripts/fetch-centros.mjs
import { writeFile } from "node:fs/promises";

const URL_AM = "https://datos.madrid.es/egob/catalogo/212769-0-atencion-medica.json";
const CAT = {
  CentrosSalud: "primaria",
  CentrosEspecialidadesMedicas: "especialidades",
  CentrosSaludMental: "mental",
  CentrosRehabilitacionPsicosocial: "mental",
  CentrosAsistenciaDrogodependientes: "adicciones",
  CentrosPrevencionEnfermedades: "publica",
  OtrosCentrosMedicos: "publica",
  // HospitalesClinicasSanatorios: los hospitales ya son sedes; las clínicas privadas no se pintan
};
const r = await fetch(URL_AM, { headers: { "User-Agent": "Mozilla/5.0 (madrid-twin)" }, signal: AbortSignal.timeout(60000) });
if (!r.ok) throw new Error("datos.madrid.es " + r.status);
const g = (await r.json())["@graph"] || [];
const last = (id) => (id || "").split("/").pop().replace(/([a-zà-ú])([A-ZÁÉÍÓÚÑ])/g, "$1 $2").replace(/ (De|Del|La|Los|Las) /g, (m) => m.toLowerCase());
const tidy = (t) => String(t || "").replace(/&amp;hellip;|&hellip;/g, "…").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/\s+\n/g, "\n").replace(/[ \t]+/g, " ").trim();
const centros = g.map((x) => {
  const cat = CAT[(x["@type"] || "").split("/").pop()];
  if (!cat || !x.location?.latitude) return null;
  const o = x.organization || {}, a = x.address || {};
  // la red de vacunación internacional depende de Sanidad Exterior (Ministerio de Sanidad)
  const ext = /vacunaci[oó]n internacional/i.test(x.title);
  return {
    id: x.id, c: ext ? "exterior" : cat, n: tidy(x.title).replace(/^CMSc /, ""),
    a: tidy(a["street-address"]).toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase()).replace(/ (De|Del|La|Los|Las|Y|El|En) /g, (m) => m.toLowerCase()) + (a["postal-code"] ? ", " + a["postal-code"] : ""),
    d: last(a.district?.["@id"]), b: last(a.area?.["@id"]),
    h: tidy(o.schedule), s: tidy(o.services).slice(0, 1200), x: tidy(o["organization-desc"]).slice(0, 700),
    u: x.relation || "", lng: +(+x.location.longitude).toFixed(6), lat: +(+x.location.latitude).toFixed(6),
  };
}).filter(Boolean).sort((p, q) => p.n.localeCompare(q.n, "es"));
await writeFile(new URL("../data/centros.json", import.meta.url), JSON.stringify({ generated: new Date().toISOString(), source: "Ayuntamiento de Madrid · datos abiertos", centros }));
const c = {}; centros.forEach((x) => (c[x.c] = (c[x.c] || 0) + 1));
console.log("OK centros", centros.length, c);

// RADAR · Acceso por código. Cada cliente tiene un código (p. ej. RADAR-7KQ2-M9XD-4HTP).
// Sus datos se publican cifrados (AES-256-GCM, clave derivada del código con PBKDF2) en un fichero
// cuyo nombre también sale del código. Sin el código no se sabe qué fichero es ni se puede leer.
// Funciona igual en Node 18+ y en el navegador (WebCrypto).
const C = globalThis.crypto;
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (u8) => (typeof Buffer !== "undefined" ? Buffer.from(u8).toString("base64") : btoa(String.fromCharCode(...u8)));
const unb64 = (s) => (typeof Buffer !== "undefined" ? new Uint8Array(Buffer.from(s, "base64")) : Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const ITER = 150000;

export const normCode = (code) => String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^RADAR/, "");
const ALPHA = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // sin 0/O ni 1/I/L
export function newCode() {
  const r = C.getRandomValues(new Uint8Array(12));
  const s = [...r].map((x) => ALPHA[x % ALPHA.length]).join("");
  return `RADAR-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}
export async function fileId(code) {
  return hex(await C.subtle.digest("SHA-256", enc.encode("radar-file:" + normCode(code)))).slice(0, 32);
}
async function key(code, salt) {
  const base = await C.subtle.importKey("raw", enc.encode(normCode(code)), "PBKDF2", false, ["deriveKey"]);
  return C.subtle.deriveKey({ name: "PBKDF2", salt, iterations: ITER, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
export async function seal(code, obj) {
  const salt = C.getRandomValues(new Uint8Array(16)), iv = C.getRandomValues(new Uint8Array(12));
  const ct = await C.subtle.encrypt({ name: "AES-GCM", iv }, await key(code, salt), enc.encode(JSON.stringify(obj)));
  return { v: 1, s: b64(salt), i: b64(iv), d: b64(new Uint8Array(ct)) };
}
export async function open(code, box) {
  const pt = await C.subtle.decrypt({ name: "AES-GCM", iv: unb64(box.i) }, await key(code, unb64(box.s)), unb64(box.d));
  return JSON.parse(dec.decode(pt));
}

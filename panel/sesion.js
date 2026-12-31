// Entrada del asesor. La contraseña solo pasa por aquí camino del servidor; en el ordenador queda,
// si se marca «Recordarme», un permiso que se renueva solo y que se anula al salir o si nadie usa
// el panel durante un rato.
import { CLAVE, SERVIDOR } from "./config.js";
import { apuntar, CAJON } from "./uso.js";

let sesion = null; // {permiso, renovar, caduca}

export class Fallo extends Error {
  constructor(mensaje, estado = 0) { super(mensaje); this.estado = estado; }
}
const cajones = () => [localStorage, sessionStorage];
const leer = () => {
  for (const c of cajones()) { const v = c.getItem(CAJON); if (v) return [c, v]; }
  return [null, null];
};
function guardar(datos, donde) {
  sesion = { permiso: datos.access_token, renovar: datos.refresh_token,
    caduca: Date.now() + datos.expires_in * 1000 };
  const sitio = donde ?? leer()[0] ?? sessionStorage;
  for (const c of cajones()) if (c !== sitio) c.removeItem(CAJON);
  sitio.setItem(CAJON, datos.refresh_token);
}

async function pedir(metodo, ruta, cuerpo, permiso) {
  let r;
  try {
    r = await fetch(SERVIDOR + ruta, {
      method: metodo, referrerPolicy: "no-referrer", signal: AbortSignal.timeout(30_000),
      headers: { apikey: CLAVE, "Content-Type": "application/json",
        ...(permiso ? { Authorization: `Bearer ${permiso}` } : {}) },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    });
  } catch { throw new Fallo("No hay conexión. Comprueba internet y prueba otra vez."); }
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Fallo(datos.error ?? "", r.status), { datos });
  return datos;
}

export async function entrar(correo, clave, recordar) {
  let datos;
  try {
    datos = await pedir("POST", "/auth/v1/token?grant_type=password", { email: correo, password: clave });
  } catch (e) {
    if (e.estado === 429) throw new Fallo("Demasiados intentos. Espera unos minutos.");
    if (e.estado >= 400 && e.estado < 500) throw new Fallo("El correo o la contraseña no son correctos.");
    throw e.estado ? new Fallo("El servidor no responde. Prueba en unos minutos.") : e;
  }
  apuntar();
  guardar(datos, recordar ? localStorage : sessionStorage);
  return datos.user;
}

/** Permiso vigente. Con dos pestañas abiertas, solo una lo renueva a la vez. */
export async function permiso() {
  if (sesion && sesion.caduca - Date.now() > 5 * 60_000) return sesion.permiso;
  return navigator.locks.request("vivin-sesion", async () => {
    const [, guardada] = leer();
    if (!guardada) throw new Fallo("sin sesión", 401);
    try {
      guardar(await pedir("POST", "/auth/v1/token?grant_type=refresh_token", { refresh_token: guardada }));
    } catch (e) {
      if (e.estado >= 400 && e.estado < 500 && e.estado !== 429) { olvidar(); throw new Fallo("sin sesión", 401); }
      throw e.estado ? new Fallo("El servidor no responde. Prueba en unos minutos.") : e;
    }
    return sesion.permiso;
  });
}

export const hay = () => Boolean(leer()[1]);
export function olvidar() { sesion = null; for (const c of cajones()) c.removeItem(CAJON); }
/** Primero se olvida aquí y después se anula en el servidor, aunque el permiso haya caducado. */
export async function salir() {
  const vigente = sesion && sesion.caduca > Date.now() ? sesion.permiso : null;
  const [, guardada] = leer();
  olvidar();
  try {
    const p = vigente ?? (guardada && (await pedir("POST", "/auth/v1/token?grant_type=refresh_token",
      { refresh_token: guardada })).access_token);
    if (p) await pedir("POST", "/auth/v1/logout?scope=local", {}, p);
  } catch { /* sin conexión: el servidor cierra solo las sesiones que nadie usa */ }
}

/** ¿El enlace de alta aún sirve? No lo gasta. */
export const altaVale = async (codigo) =>
  (await pedir("POST", "/functions/v1/alta", { codigo, mirar: true })).vale === true;
export const alta = (codigo, correo, clave) =>
  pedir("POST", "/functions/v1/alta", { codigo, correo, clave });

// ------------------------------------------------------------------ segundo paso

const nivel = (p) => JSON.parse(atob(p.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).aal;
export async function segundoPaso() {
  const p = await permiso();
  const usuario = await pedir("GET", "/auth/v1/user", undefined, p);
  const factor = (usuario.factors ?? []).find((f) => f.factor_type === "totp" && f.status === "verified");
  return { factor: factor?.id ?? null, falta: Boolean(factor) && nivel(p) !== "aal2",
    sueltos: (usuario.factors ?? []).filter((f) => f.status !== "verified").map((f) => f.id) };
}
export async function preparar(sueltos) {
  const p = await permiso();
  for (const id of sueltos) await pedir("DELETE", `/auth/v1/factors/${id}`, undefined, p).catch(() => {});
  const f = await pedir("POST", "/auth/v1/factors",
    { factor_type: "totp", friendly_name: `Móvil ${Date.now()}`, issuer: "VIVIN" }, p);
  const qr = f.totp.qr_code;
  return { id: f.id, secreto: f.totp.secret,
    qr: qr.startsWith("data:") ? qr : "data:image/svg+xml;utf8," + encodeURIComponent(qr) };
}
export async function comprobar(factor, codigo) {
  const p = await permiso();
  for (let intento = 1; ; intento++) {
    const reto = await pedir("POST", `/auth/v1/factors/${factor}/challenge`, {}, p);
    try {
      guardar(await pedir("POST", `/auth/v1/factors/${factor}/verify`, { challenge_id: reto.id, code: codigo }, p));
      return;
    } catch (e) {
      // El servidor pide que las dos peticiones salgan de la misma conexión: si ha cambiado entre
      // medias (móvil, wifi), el código no tiene la culpa.
      if (e.datos?.error_code === "mfa_ip_address_mismatch") {
        if (intento < 5) continue;
        throw new Fallo("Tu conexión a internet está cambiando. Espera un momento y prueba otra vez.");
      }
      if (e.estado >= 400 && e.estado < 500) throw new Fallo("Ese código no vale. Espera al siguiente y prueba otra vez.");
      throw e;
    }
  }
}

// ------------------------------------------------------------------ motor

export async function version() {
  const filas = await pedir("GET", "/rest/v1/versiones?select=id,ruta,huella&order=id.desc&limit=1",
    undefined, await permiso());
  return filas[0] ?? null;
}
export async function bajar(ruta) {
  const r = await fetch(`${SERVIDOR}/storage/v1/object/authenticated/motor/${ruta}`, {
    referrerPolicy: "no-referrer",
    headers: { apikey: CLAVE, Authorization: `Bearer ${await permiso()}` } });
  if (!r.ok) throw new Fallo("No se ha podido descargar el programa.", r.status);
  return r.arrayBuffer();
}

// Página del panel: abre la puerta, arranca el motor y lleva cada clic hasta él.
import { CLAVE, FORMULARIO, SERVIDOR } from "./config.js";
import * as sesion from "./sesion.js";
import { alUsar, apuntar, CAJON, MINUTOS, queda } from "./uso.js";

if (top !== self) throw new Error("El panel no se abre dentro de otra página");

const $ = (id) => document.getElementById(id);
const formularios = ["f-entrar", "f-alta", "f-codigo", "seguridad", "carga"];
let hilo = null, listo = false, cargada = null, marco = null, siguiente = null, vuelta = 0;
let enviando = false, factor = null, abiertas = [], cerrando = false, avisado = false;
const esperas = new Map();

// ------------------------------------------------------------------ puerta

function puerta(cual, titulo = "Panel de VIVIN") {
  for (const f of formularios) $(f).hidden = f !== cual;
  $("titulo").textContent = titulo;
  $("puerta").hidden = false;
  $("pantalla").hidden = true;
  $("barra").hidden = true;
  $(cual).querySelector("input")?.focus();
}
function avisar(texto, bien = false) {
  $("aviso").textContent = texto;
  $("aviso").classList.toggle("bien", bien);
  $("aviso").hidden = !texto;
}
/** Un formulario de la puerta: se bloquea mientras trabaja y cuenta lo que falle. */
function alEnviar(id, hacer) {
  $(id).addEventListener("submit", async (e) => {
    e.preventDefault();
    const boton = $(id).querySelector("button:not([type=button])");
    boton.disabled = true;
    avisar("");
    try { await hacer(Object.fromEntries(new FormData($(id))), $(id)); }
    catch (err) { fallo(err); }
    finally { boton.disabled = false; }
  });
}
function fallo(e) {
  if (e.estado === 401) { puerta("f-entrar"); avisar("Vuelve a entrar para seguir."); return; }
  if (!(e instanceof sesion.Fallo)) console.error(e);
  avisar(e.message && e instanceof sesion.Fallo ? e.message : "Algo ha fallado. Prueba otra vez.");
}

const codigoAlta = () => new URLSearchParams(location.hash.slice(1)).get("alta");

alEnviar("f-entrar", async (d, f) => {
  await sesion.entrar(d.correo.trim(), d.clave, d.recordar === "on");
  f.reset();
  await pasar();
});
alEnviar("f-alta", async (d, f) => {
  if (d.clave !== d.otra) throw new sesion.Fallo("Las dos contraseñas no son iguales.");
  await sesion.alta(codigoAlta(), d.correo.trim(), d.clave);
  await sesion.entrar(d.correo.trim(), d.clave, true);
  f.reset();
  history.replaceState(null, "", location.pathname);
  await pasar();
});
alEnviar("f-codigo", async (d, f) => {
  await sesion.comprobar(factor, d.codigo);
  f.reset();
  await pasar();
});

async function pasar() {
  const s = await sesion.segundoPaso();
  factor = s.factor;
  if (s.falta) { puerta("f-codigo", "Un paso más"); return; }
  if (!listo) await arrancar();
  abrir();
}

async function abrir() {
  avisar("");
  $("puerta").hidden = true;
  $("barra").hidden = false;
  $("pantalla").hidden = false;
  await ir(destinoDeLaBarra(), { anotar: false });
  mirarNovedades();
}

// ------------------------------------------------------------------ arranque

function progreso(paso, parte) {
  $("paso").textContent = paso;
  $("progreso").style.width = `${parte}%`;
}
const huella = async (datos) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", datos))]
  .map((b) => b.toString(16).padStart(2, "0")).join("");

async function arrancar() {
  puerta("carga");
  $("b-reintentar").hidden = true;
  try {
    progreso("Descargando el programa…", 8);
    const v = await sesion.version();
    if (!v) throw new sesion.Fallo("Todavía no hay ninguna versión publicada.");
    const [motor, dependencias] = await Promise.all([
      sesion.bajar(v.ruta),
      fetch("dependencias.zip").then((r) => {
        if (!r.ok) throw new sesion.Fallo("No se ha podido descargar el programa.");
        return r.arrayBuffer();
      }),
    ]);
    if (await huella(motor) !== v.huella) throw new sesion.Fallo("El programa ha llegado mal. Prueba otra vez.");
    hilo?.terminate();
    hilo = new Worker("motor.js", { type: "module" });
    hilo.onmessage = ({ data }) => {
      if (data.paso) { progreso(data.paso, data.parte); return; }
      const e = esperas.get(data.id);
      esperas.delete(data.id);
      if (data.fallo) e?.mal(new Error("motor")); else e?.bien(data.r);
    };
    hilo.onerror = () => { for (const e of esperas.values()) e.mal(new Error("motor")); esperas.clear(); };
    await pedir({ que: "arrancar", motor, dependencias, formulario: FORMULARIO, servidor: SERVIDOR,
      clave: CLAVE }, [motor, dependencias]);
    cargada = v.id;
    listo = true;
    progreso("Abriendo tus expedientes…", 95);
  } catch (e) {
    $("b-reintentar").hidden = false;
    progreso("", 0);
    throw e;
  }
}
$("b-reintentar").onclick = () => { avisar(""); pasar().catch(fallo); };

function pedir(mensaje, ceder = []) {
  return new Promise((bien, mal) => {
    const id = ++vuelta;
    esperas.set(id, { bien, mal });
    hilo.postMessage({ ...mensaje, id }, ceder);
  });
}

// ------------------------------------------------------------------ navegación

const destinoDeLaBarra = () => (location.hash.startsWith("#/") ? location.hash.slice(1) : "/");
const interno = (u) => u.startsWith("/") && !u.startsWith("//");

/** Lo que queda en la barra: sin los avisos de «Guardado», para poder recargar o volver. */
function paraLaBarra(url, metodo, destino) {
  const u = new URL(url, "https://x");
  if (metodo === "POST" && url === destino) {
    const partes = u.pathname.split("/");
    return partes[1] === "e" ? `/e/${partes[2]}` : "/";
  }
  u.searchParams.delete("msg");
  u.searchParams.delete("ok");
  return u.pathname + u.search;
}

async function motor(destino, metodo = "GET", tipo = "", cuerpo = null) {
  const r = await pedir({ permiso: await sesion.permiso(), metodo, destino, tipo, cuerpo },
    cuerpo ? [cuerpo] : []);
  if (r.estado === 401) { sesion.olvidar(); throw new sesion.Fallo("sin sesión", 401); }
  return r;
}

async function ir(destino, { metodo = "GET", tipo = "", cuerpo = null, anotar = true } = {}) {
  $("pantalla").classList.add("ocupada");
  try {
    const r = await motor(destino, metodo, tipo, cuerpo);
    if (r.fichero) { descargar(r); liberar(); return; }
    if (!r.tipo.startsWith("text/html")) { liberar(); return; }
    const url = paraLaBarra(r.url, metodo, destino);
    if (anotar && url !== destinoDeLaBarra()) history.pushState(null, "", `#${url}`);
    pintar(new TextDecoder().decode(r.cuerpo));
  } catch (e) {
    if (e.message === "motor") { listo = false; puerta("carga"); $("b-reintentar").hidden = false; }
    fallo(e);
  } finally {
    $("pantalla").classList.remove("ocupada");
    enviando = false;
  }
}
/** Tras una descarga no cambia la pantalla: los botones vuelven a funcionar. */
const liberar = () => marco?.contentWindow.postMessage({ liberar: true }, "*");

/** La pantalla nueva se prepara detrás y se cambia de golpe, sin parpadeo. */
function pintar(html) {
  siguiente?.marco.remove();
  const nuevo = document.createElement("iframe");
  nuevo.setAttribute("sandbox", "allow-scripts allow-forms allow-modals");
  nuevo.setAttribute("allow", "clipboard-write");
  nuevo.title = "Panel";
  nuevo.src = "marco.html";
  siguiente = { marco: nuevo, html };
  $("pantalla").prepend(nuevo);
}

function descargar(r) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([r.cuerpo], { type: r.tipo }));
  a.download = r.fichero;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  if (r.fichero.startsWith("copia-vivin")) { localStorage.setItem(COPIA, Date.now()); novedad(""); }
}

async function abrirAparte(destino) {
  const w = window.open("documento.html"); // ya, para que Chrome no lo tome por publicidad
  if (!w) { novedad("Chrome ha bloqueado la pestaña: permite las ventanas de esta página"); return; }
  abiertas = [...abiertas.filter((x) => !x.closed), w];
  const lista = new Promise((bien) => {
    const oir = (e) => {
      if (e.source === w && e.origin === location.origin && e.data.documento) { removeEventListener("message", oir); bien(); }
    };
    addEventListener("message", oir);
  });
  try {
    const r = await motor(destino);
    if (r.fichero) { w.close(); descargar(r); return; }
    await lista;
    if (r.tipo.startsWith("text/html")) w.postMessage({ html: new TextDecoder().decode(r.cuerpo) }, location.origin);
    else if (/^(image\/|application\/pdf$)/.test(r.tipo) && r.tipo !== "image/svg+xml") {
      w.location = URL.createObjectURL(new Blob([r.cuerpo], { type: r.tipo }));
    } else { w.close(); descargar({ ...r, fichero: "documento" }); }
  } catch (e) { w.close(); fallo(e); }
}

function abrirFuera(url) {
  let u;
  try { u = new URL(url); } catch { return; }
  if (u.protocol === "https:") window.open(u.href, "_blank", "noopener,noreferrer");
  else if (["mailto:", "tel:"].includes(u.protocol)) location.href = u.href;
}

addEventListener("message", async (e) => {
  const d = e.data;
  if (d.uso && [marco, siguiente?.marco].some((m) => m && e.source === m.contentWindow)) { usado(); return; }
  if (siguiente && e.source === siguiente.marco.contentWindow) {
    if (d.marco) siguiente.marco.contentWindow.postMessage({ html: siguiente.html }, "*");
    else if (d.pintado) {
      marco?.remove();
      marco = siguiente.marco;
      siguiente = null;
      document.title = d.titulo ? `${d.titulo} · VIVIN` : "VIVIN · Panel";
      marco.focus();
    } else if (d.recurso) await recurso(e.source, d);
    return;
  }
  if (!marco || e.source !== marco.contentWindow) return;
  if (d.recurso) await recurso(e.source, d);
  else if (typeof d.ir === "string") {
    if (!interno(d.ir)) abrirFuera(d.ir);
    else if (d.aparte) abrirAparte(d.ir);
    else ir(d.ir);
  } else if (typeof d.enviar === "string" && interno(d.enviar) && !enviando) {
    enviando = true;
    ir(d.enviar, { metodo: "POST", tipo: d.tipo, cuerpo: d.cuerpo });
  }
});
async function recurso(quien, d) {
  if (!interno(d.recurso)) return;
  const r = await motor(d.recurso).catch(() => null);
  if (r) quien.postMessage({ n: d.n, tipo: r.tipo, cuerpo: r.cuerpo }, "*");
}
addEventListener("popstate", () => {
  if (listo && $("puerta").hidden) ir(destinoDeLaBarra(), { anotar: false });
});

// ------------------------------------------------------------------ novedades

const COPIA = "vivin.panel.copia", SEMANA = 7 * 24 * 3600_000;
function novedad(texto, boton, hacer) {
  $("novedad").textContent = texto;
  if (!boton) return;
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = boton;
  b.onclick = () => { novedad(""); hacer(); };
  $("novedad").append(" ", b);
}
let mirando = false;
async function mirarNovedades() {
  if (!listo || mirando || cerrando || avisado || !$("puerta").hidden || document.hidden) return;
  mirando = true;
  try {
    const nuevas = await pedir({ que: "novedades", permiso: await sesion.permiso() });
    if (nuevas.length) novedad(`${nuevas.join(". ")}.`, "Ver", () => ir("/"));
    const v = await sesion.version();
    $("b-actualizar").hidden = !v || v.id === cargada;
    if (!localStorage.getItem(COPIA)) localStorage.setItem(COPIA, Date.now());
    if (!$("novedad").textContent && Date.now() - localStorage.getItem(COPIA) > SEMANA) {
      novedad("Hace más de una semana que no guardas una copia.", "Guardarla", () => ir("/copia.zip"));
    }
  } catch (e) {
    if (e.estado === 401) fallo(e); // lo demás se vuelve a mirar en la siguiente vuelta
  } finally { mirando = false; }
}
setInterval(mirarNovedades, 3 * 60_000);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  vigilar();
  mirarNovedades();
});

$("b-actualizar").onclick = () => location.reload();
$("b-salir").onclick = () => cerrar(false);

// ------------------------------------------------------------------ cierre

const CERRADO = "vivin.panel.cerrado", AVISO = 2 * 60_000;
const dentro = () => !cerrando && (listo || sesion.hay());

/** Quita de la vista los datos de clientes, cierra los informes abiertos y anula el permiso. */
async function cerrar(sinUso) {
  if (cerrando) return;
  cerrando = true;
  hilo?.terminate();
  $("pantalla").replaceChildren();
  $("pantalla").hidden = $("barra").hidden = true;
  for (const w of abiertas) w.close();
  if (sinUso) sessionStorage.setItem(CERRADO, "1");
  await sesion.salir();
  if (sinUso) location.reload(); else location.replace(location.pathname);
}
function vigilar() {
  if (!dentro()) return;
  const falta = queda();
  if (falta <= 0) { cerrar(true); return; }
  if (falta <= AVISO && !avisado) {
    avisado = true;
    novedad("Nadie está usando el panel: se va a cerrar por seguridad. Mueve el ratón o toca la pantalla para seguir.");
  } else if (falta > AVISO && avisado) { avisado = false; novedad(""); }
}
/** Pasado el plazo ya no se puede alargar: quien llegue después tiene que entrar. */
function usado() {
  if (!dentro()) return;
  if (queda() > 0) apuntar();
  vigilar();
}
alUsar(usado);
setInterval(vigilar, 10_000);
addEventListener("focus", vigilar);
// Al salir en una pestaña se cierran también las demás.
addEventListener("storage", (e) => { if (e.key === CAJON && !e.newValue && listo) cerrar(false); });

// ------------------------------------------------------------------ segundo paso

let preparado = null;
$("b-seguridad").onclick = async () => {
  try {
    const s = await sesion.segundoPaso();
    puerta("seguridad", "Seguridad");
    avisar("");
    $("s-activar").hidden = Boolean(s.factor);
    $("s-activo").hidden = !s.factor;
    $("f-activar").hidden = true;
    $("b-activar").onclick = async () => {
      try {
        preparado = await sesion.preparar(s.sueltos);
        $("qr").src = preparado.qr;
        $("secreto").textContent = preparado.secreto;
        $("s-activar").hidden = true;
        $("f-activar").hidden = false;
        $("f-activar").querySelector("input").focus();
      } catch (e) { fallo(e); }
    };
  } catch (e) { fallo(e); }
};
alEnviar("f-activar", async (d, f) => {
  await sesion.comprobar(preparado.id, d.codigo);
  f.reset();
  $("f-activar").hidden = true;
  $("s-activo").hidden = false;
  avisar("Activado.", true);
});
$("b-volver").onclick = () => abrir().catch(fallo);

// ------------------------------------------------------------------ inicio

/** El enlace de alta solo sirve una vez. Si alguien lo guardó en favoritos o en el móvil, después
 * es la puerta de siempre: correo y contraseña, o directo a los expedientes si ya había entrado. */
async function empezar() {
  let gastado = false;
  if (codigoAlta()) {
    try {
      if (await sesion.altaVale(codigoAlta())) { puerta("f-alta", "Bienvenido a VIVIN"); return; }
      gastado = true;
      history.replaceState(null, "", location.pathname);
    } catch (e) { puerta("f-entrar"); fallo(e); return; }
  }
  let cerrado = sessionStorage.getItem(CERRADO);
  sessionStorage.removeItem(CERRADO);
  if (sesion.hay() && queda() <= 0) { cerrado = "1"; await sesion.salir(); }
  if (sesion.hay()) { await pasar(); return; }
  puerta("f-entrar");
  if (gastado) avisar("Ya tienes tu acceso: entra con tu correo y tu contraseña.", true);
  else if (cerrado) avisar(`Se ha cerrado por seguridad: llevaba ${MINUTOS} minutos sin usarse. Entra y sigues donde estabas.`, true);
}
empezar().catch(fallo);

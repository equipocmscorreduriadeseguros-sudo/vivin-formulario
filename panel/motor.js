// Hilo donde corre el motor de VIVIN (Python). La página le pasa cada clic y él contesta.
import { loadPyodide } from "./pyodide/pyodide.mjs";

let py = null, app = null;
let cola = Promise.resolve();
const contar = (paso, parte) => postMessage({ paso, parte });

async function arrancar({ motor, dependencias, formulario, servidor, clave }) {
  contar("Arrancando…", 35);
  py = await loadPyodide({ indexURL: new URL("./pyodide/", import.meta.url).href });
  contar("Cargando el motor de cálculo…", 65);
  const sitio = py.runPython("import site; site.getsitepackages()[0]");
  py.unpackArchive(dependencias, "zip", { extractDir: sitio });
  py.unpackArchive(motor, "zip", { extractDir: "/vivin" });
  contar("Cargando el motor de cálculo…", 80);
  py.runPython("import sys; sys.path.insert(0, '/vivin/src')");
  const ui = py.pyimport("viba_esp.ui.web");
  const ruta = py.pyimport("pathlib").Path("/expedientes");
  app = ui.WebApp(ruta, formulario, servidor, clave);
}

function atender({ permiso, metodo, destino, tipo, cuerpo }) {
  const datos = py.toPy(new Uint8Array(cuerpo ?? 0));
  const cuerpoPy = py.runPython("bytes")(datos);
  const r = app.handle(permiso, metodo, destino, tipo ?? "", cuerpoPy);
  const bytes = r.body.toJs();
  const salida = { url: r.url, estado: r.status, tipo: r.content_type, fichero: r.filename, cuerpo: bytes };
  datos.destroy(); r.destroy();
  return salida;
}

onmessage = ({ data }) => {
  cola = cola.then(async () => {
    try {
      let r;
      if (data.que === "arrancar") r = await arrancar(data);
      else if (data.que === "novedades") { const l = app.news(data.permiso); r = l.toJs(); l.destroy(); }
      else r = atender(data);
      postMessage({ id: data.id, r }, r?.cuerpo ? [r.cuerpo.buffer] : []);
    } catch (e) {
      console.error(e);
      postMessage({ id: data.id, fallo: true });
    }
  });
};

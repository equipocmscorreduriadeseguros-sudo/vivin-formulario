// Informes y resúmenes en su propia pestaña, para imprimirlos. Aquí no se ejecuta nada de lo que
// traiga el documento: solo se enseña.
import { alUsar, apuntar, CAJON, queda } from "./uso.js";

// Se cierra a la vez que el panel. Si Chrome no deja cerrar la pestaña, se queda en blanco.
function cerrar() { document.body.replaceChildren(); document.title = "VIVIN"; window.close(); }
function vigilar() { if (queda() <= 0) cerrar(); }
alUsar(() => { if (queda() > 0) apuntar(); else cerrar(); });
setInterval(vigilar, 10_000);
document.addEventListener("visibilitychange", vigilar);
addEventListener("storage", (e) => { if (e.key === CAJON && !e.newValue) cerrar(); });

addEventListener("message", (e) => {
  if (e.origin !== location.origin || e.source !== opener || typeof e.data.html !== "string") return;
  const d = new DOMParser().parseFromString(e.data.html, "text/html");
  d.querySelectorAll("script").forEach((s) => s.remove());
  d.querySelectorAll("a[href^='/']").forEach((a) => a.removeAttribute("href"));
  document.title = d.title;
  document.documentElement.lang = d.documentElement.lang || "es";
  document.head.append(...d.head.querySelectorAll("style"));
  document.body.replaceWith(document.adoptNode(d.body));
});
if (opener) opener.postMessage({ documento: true }, location.origin);
else document.getElementById("espera").textContent = "Vuelve al panel y ábrelo otra vez desde allí.";

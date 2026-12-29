// Informes y resúmenes en su propia pestaña, para imprimirlos. Aquí no se ejecuta nada de lo que
// traiga el documento: solo se enseña.
"use strict";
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

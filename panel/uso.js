// El panel se cierra solo si nadie lo usa (DP-110): lo que hay en pantalla son datos de clientes.
// El reloj es el mismo para todas las pestañas; leer un informe aparte también es usar el panel.
const USO = "vivin.panel.uso";
export const CAJON = "vivin.panel.sesion";
export const MINUTOS = 30;

/** Milisegundos hasta el cierre. Sin ningún uso apuntado, ya ha pasado el plazo. */
export const queda = () => Number(localStorage.getItem(USO)) + MINUTOS * 60_000 - Date.now();
export const apuntar = () => localStorage.setItem(USO, Date.now());

/** Avisa cuando alguien toca la página, como mucho cada cinco segundos. */
export function alUsar(hacer) {
  let ultimo = 0;
  const f = () => {
    if (Date.now() - ultimo < 5_000) return;
    ultimo = Date.now();
    hacer();
  };
  for (const que of ["pointerdown", "pointermove", "keydown", "wheel"]) {
    addEventListener(que, f, { passive: true, capture: true });
  }
}

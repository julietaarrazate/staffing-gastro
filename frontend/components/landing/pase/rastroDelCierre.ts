/**
 * El movimiento del cierre (Julieta, 2026-12-22), como el final de la página
 * de inicio de Square. Son dos animaciones distintas, medidas cuadro por
 * cuadro en los videos que mandó:
 *
 * - **Compu (mouse):** detrás del título hay una tarjeta grande y apagada que
 *   va cambiando; al mover el mouse se va, y por donde pasa salen chicas y
 *   encendidas que se achican hasta desaparecer.
 * - **Celular y tablet:** las catorce forman un aro alrededor del título que
 *   gira con el scroll, y una franja apagada lo recorre. No hay que tocar nada.
 *
 * Con «reducir movimiento» queda una tarjeta apagada (compu) o el aro quieto.
 */

const MOUSE = "(min-width: 1024px) and (hover: hover) and (pointer: fine)";
const QUIETA = "(prefers-reduced-motion: reduce)";

const poner = (x: number, y: number, escala = 1) => `translate3d(${x}px, ${y}px, 0) scale(${escala})`;

/**
 * Cuánto acercarse a la meta en este cuadro, si a 60 cuadros por segundo es
 * `parte`: así se mueve igual en una pantalla de 120 Hz o en un equipo lento.
 * También la usa la escena del problema (`Problema`).
 */
export const acercar = (parte: number, ms: number) => 1 - (1 - parte) ** (ms / (1000 / 60));

type Punto = { x: number; y: number };
type Modo = {
  /** La sección entró en pantalla. */
  entrar: () => void;
  /** La sección salió de pantalla: nada sigue corriendo. */
  salir: () => void;
  quitar: () => void;
};

/** Tarjeta grande (`--lado`, 480 px) → chica (160 px). */
const CHICA = 1 / 3;
/** Px entre una tarjeta del rastro y la siguiente. */
const PASO = 120;
/** Cuánto se acerca el rastro al mouse por cuadro, a 60 por segundo: viene un poco atrás. */
const DEMORA = 0.13;
const ENTRA = 100;
const QUEDA = 300;
const SALE = 400;
const FUNDIDO = 500;
const APAGADA = 0.3;
/** Cada cuánto cambia la tarjeta grande. */
const CADA = 2400;
/** Con el mouse quieto este rato, vuelve la grande (en los videos no se llega a ver). */
const VUELVE = 3000;

function rastro(seccion: HTMLElement, tarjetas: HTMLElement[], quieta: boolean): Modo {
  let turno = 0;
  let capa = 1;
  let fondo: HTMLElement | null = null;
  let reloj = 0;
  let espera = 0;
  let cuadro = 0;
  let mouse: Punto | null = null;
  let pos: Punto = { x: 0, y: 0 };
  let ultima: Punto = { x: 0, y: 0 };
  /** Cuándo fue el cuadro anterior; 0 si el rastro estaba quieto. */
  let antes = 0;

  function tomar() {
    const t = tarjetas[turno++ % tarjetas.length];
    t.getAnimations().forEach((a) => a.cancel());
    t.style.zIndex = String(++capa);
    if (t === fondo) fondo = null;
    return t;
  }

  function apagarFondo() {
    if (!fondo) return;
    fondo.animate([{ opacity: getComputedStyle(fondo).opacity }, { opacity: 0 }], { duration: FUNDIDO, easing: "ease-out", fill: "forwards" });
    fondo = null;
  }

  function cambiar() {
    const viejo = fondo;
    const t = tomar();
    t.style.transform = poner(seccion.clientWidth / 2, seccion.clientHeight / 2);
    t.animate([{ opacity: 0 }, { opacity: APAGADA }], { duration: quieta ? 0 : FUNDIDO, easing: "ease-out", fill: "forwards" });
    if (viejo) apagarFondo();
    fondo = t;
  }

  function descansar() {
    window.clearInterval(reloj);
    cambiar();
    if (!quieta) reloj = window.setInterval(cambiar, CADA);
  }

  function soltar({ x, y }: Punto) {
    const t = tomar();
    const total = ENTRA + QUEDA + SALE;
    const entera = poner(x, y, CHICA);
    t.style.transform = entera;
    t.animate(
      [
        { opacity: 0, transform: entera, easing: "linear" },
        { opacity: 1, transform: entera, offset: ENTRA / total },
        { opacity: 1, transform: entera, offset: (ENTRA + QUEDA) / total, easing: "ease-in" },
        { opacity: 0, transform: poner(x, y, CHICA * 0.2) },
      ],
      { duration: total, fill: "forwards" }
    );
  }

  function seguir(ahora: number) {
    cuadro = 0;
    if (!mouse) return;
    const parte = acercar(DEMORA, antes ? ahora - antes : 1000 / 60);
    antes = ahora;
    pos = { x: pos.x + (mouse.x - pos.x) * parte, y: pos.y + (mouse.y - pos.y) * parte };
    let d = Math.hypot(pos.x - ultima.x, pos.y - ultima.y);
    while (d >= PASO) {
      ultima = { x: ultima.x + ((pos.x - ultima.x) / d) * PASO, y: ultima.y + ((pos.y - ultima.y) / d) * PASO };
      soltar(ultima);
      d = Math.hypot(pos.x - ultima.x, pos.y - ultima.y);
    }
    if (Math.hypot(mouse.x - pos.x, mouse.y - pos.y) > 0.5) cuadro = requestAnimationFrame(seguir);
    else antes = 0;
  }

  function mover(e: PointerEvent) {
    if (quieta || e.pointerType === "touch") return;
    const r = seccion.getBoundingClientRect();
    const ahora = { x: e.clientX - r.left, y: e.clientY - r.top };
    if (!mouse) pos = ultima = ahora;
    mouse = ahora;
    window.clearInterval(reloj);
    // Un temblor del mouse no alcanza para que se vaya la grande.
    if (Math.hypot(mouse.x - ultima.x, mouse.y - ultima.y) > 24) apagarFondo();
    if (!cuadro) cuadro = requestAnimationFrame(seguir);
    window.clearTimeout(espera);
    espera = window.setTimeout(() => {
      mouse = null;
      descansar();
    }, VUELVE);
  }

  function salir() {
    window.clearInterval(reloj);
    window.clearTimeout(espera);
    cancelAnimationFrame(cuadro);
    cuadro = 0;
    antes = 0;
    mouse = null;
    apagarFondo();
  }

  seccion.addEventListener("pointermove", mover, { passive: true });
  return {
    entrar: () => {
      if (!fondo && !mouse) descansar();
    },
    salir,
    quitar: () => {
      salir();
      seccion.removeEventListener("pointermove", mover);
    },
  };
}

/** A qué altura de la sección está, sin contar la animación de entrada. */
function altura(el: HTMLElement, seccion: HTMLElement): number {
  const padre = el.offsetParent;
  return el.offsetTop + (padre instanceof HTMLElement && padre !== seccion ? altura(padre, seccion) : 0);
}

/** Cada cuántos px de scroll avanza una tarjeta: la vuelta entera son unos 1.090. */
const POR_PASO = 78;

function aro(seccion: HTMLElement, tarjetas: HTMLElement[], quieta: boolean): Modo {
  const total = tarjetas.length;
  const titulo = seccion.querySelector<HTMLElement>("[data-cierre-titulo]")!;
  const botones = seccion.querySelector<HTMLElement>("[data-cierre-botones]")!;
  let visible = false;
  let cuadro = 0;
  /** Lo bajado, con la inercia de quien gira algo. `null`, sin arrancar. */
  let bajado: number | null = null;
  /** Cuándo fue el cuadro anterior; 0 si el aro estaba quieto. */
  let antes = 0;

  function pintar() {
    const w = seccion.clientWidth;
    const h = seccion.clientHeight;
    const medio = tarjetas[0].offsetWidth / 2;
    // El aro pasa siempre por afuera del título y los botones, aunque la pantalla sea baja.
    const libre = Math.hypot(
      Math.max(titulo.offsetWidth, botones.offsetWidth) / 2 + medio,
      (altura(botones, seccion) + botones.offsetHeight - altura(titulo, seccion)) / 2 + medio
    );
    const radio = Math.max(Math.min(w * 0.64, h * 0.42), libre * 0.98);
    const pasos = quieta ? 6 : (bajado ?? 0) / POR_PASO;
    const cabeza = Math.floor(pasos);
    tarjetas.forEach((t, i) => {
      const angulo = ((i + pasos) / total) * 2 * Math.PI - Math.PI;
      t.style.transform = poner(w / 2 + Math.sin(angulo) * radio, h / 2 - Math.cos(angulo) * radio);
      t.style.opacity = String(((((cabeza - i) % total) + total) % total) / (total - 1));
    });
  }

  function girar(ahora: number) {
    cuadro = 0;
    const parte = acercar(0.16, antes ? ahora - antes : 1000 / 60);
    antes = ahora;
    const meta = window.innerHeight - seccion.getBoundingClientRect().top;
    bajado = bajado === null ? meta : bajado + (meta - bajado) * parte;
    if (Math.abs(meta - bajado) < 0.3) bajado = meta;
    pintar();
    if (visible && !quieta && bajado !== meta) cuadro = requestAnimationFrame(girar);
    else antes = 0;
  }

  function mirar() {
    if (visible && !cuadro) cuadro = requestAnimationFrame(girar);
  }

  function salir() {
    visible = false;
    cancelAnimationFrame(cuadro);
    cuadro = 0;
    antes = 0;
    bajado = null;
  }

  seccion.dataset.aro = "";
  window.addEventListener("scroll", mirar, { passive: true });
  window.addEventListener("resize", mirar);
  return {
    entrar: () => {
      visible = true;
      mirar();
    },
    salir,
    quitar: () => {
      salir();
      window.removeEventListener("scroll", mirar);
      window.removeEventListener("resize", mirar);
      delete seccion.dataset.aro;
    },
  };
}

/** Pone en marcha el cierre y devuelve cómo desarmarlo. Cambia solo de un modo al otro si cambia la pantalla. */
export function montarRastro(seccion: HTMLElement, tarjetas: HTMLElement[]): () => void {
  if (tarjetas.length === 0 || typeof IntersectionObserver === "undefined") return () => {};
  const conMouse = window.matchMedia(MOUSE);
  const quieta = window.matchMedia(QUIETA);
  let visible = false;
  let modo: Modo | null = null;

  function desarmar() {
    modo?.quitar();
    modo = null;
    tarjetas.forEach((t) => {
      t.getAnimations().forEach((a) => a.cancel());
      t.removeAttribute("style");
    });
  }

  function armar() {
    desarmar();
    modo = (conMouse.matches ? rastro : aro)(seccion, tarjetas, quieta.matches);
    if (visible) modo.entrar();
  }

  armar();
  const io = new IntersectionObserver((entradas) => {
    // Con el hilo ocupado llegan dos avisos juntos, «todavía no» y «ya entró»: vale el último.
    visible = entradas[entradas.length - 1].isIntersecting;
    if (visible) modo?.entrar();
    else modo?.salir();
  });
  io.observe(seccion);
  conMouse.addEventListener("change", armar);
  quieta.addEventListener("change", armar);
  return () => {
    io.disconnect();
    conMouse.removeEventListener("change", armar);
    quieta.removeEventListener("change", armar);
    desarmar();
  };
}

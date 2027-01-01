import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Helpers compartidos por los specs E2E. No hay backend real en CI: todo
 * `/api/v1/*` se mockea con page.route. Estos helpers cubren lo que se repite
 * en más de un spec (sesión en localStorage, hosts externos, notificaciones).
 */

// Claves EXACTAS que usa frontend/lib/auth-context.tsx para la sesión. Si
// cambian ahí, hay que actualizarlas acá.
// Donde las versiones anteriores de la app guardaban el token de acceso. La
// app ya no lo escribe (ADR-0035: la sesión vive en cookies que la página no
// puede leer); los specs la usan para comprobar que quede vacía.
export const TOKEN_KEY = "staffya_token";
// La marca liviana, sin secreto, que le dice al frontend que hay una sesión
// por la que vale la pena preguntar al abrir la app.
export const HAS_SESSION_KEY = "staffya_has_session";
// Hay dos claves más, que escribe y limpia `auth-context.tsx` para las
// otras pestañas y que los specs no necesitan inyectar:
// `staffya_session_end` (por qué se borró la marca) y `staffya_session_user`
// (el id de la cuenta dueña de la sesión, que no es un secreto).
// En `sessionStorage`, `staffya_reloaded_for` evita recargar dos veces la
// misma pestaña por la misma cuenta.
// Y una que escribe `lib/push.ts`: `staffya_push_release_pending`, los ids de
// las cuentas cuya baja del dispositivo todavía no llegó al servidor (se
// reintenta al abrir la app, al volver la conexión y al volver la pestaña).

// Claves de localStorage de los mini-tours de `components/GuidedTour.tsx`
// (uno por pantalla). `injectSession` los marca como ya vistos por
// defecto: sin esto, cualquier spec que navegue a `/feed` como worker se
// topa con el overlay del tour tapando la pantalla entera y bloqueando
// clicks — el mismo síntoma que ya rompió specs de `Sheet`/`Modal` antes
// de portarlos a `document.body` (ver docs/BUGS.md). El spec dedicado al
// tour (`guided-tour.spec.ts`) limpia esta clave a propósito para
// ejercitar el flujo real.
export const GUIDED_TOUR_KEYS = ["staffya_tour_worker_feed", "staffya_tour_employer_panel"];

/** Deja dicho que hay una sesión abierta antes de la primera carga. La sesión
 * en sí (las cookies) no existe en los specs: la API está mockeada y contesta
 * `/auth/me` sin mirarla. */
export async function injectSession(page: Page) {
  await page.addInitScript(
    ({ hasSessionKey, tourKeys }) => {
      window.localStorage.setItem(hasSessionKey, "1");
      for (const key of tourKeys) window.localStorage.setItem(key, "1");
    },
    { hasSessionKey: HAS_SESSION_KEY, tourKeys: GUIDED_TOUR_KEYS }
  );
}

/** ¿El pedido sale con la sesión en cookie de la pestaña? Lleva la marca de la
 * app y ningún `Authorization` (ese header es sólo de «Ver como»). */
export function conSesionEnCookie(headers: Record<string, string>): boolean {
  return headers["x-oido-app"] !== undefined && headers["authorization"] === undefined;
}

/** El pase de un solo uso con el que la app abre los WebSocket (avisos, chat):
 * sin este mock el socket no llega a conectarse. */
export async function mockWsTicket(page: Page) {
  await page.route("**/api/v1/auth/ws-ticket", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ticket: "e2e-pase-de-socket", expires_in: 30 }),
    })
  );
}

/**
 * Bloquea hosts externos que no hacen falta para los flujos testeados
 * (fotos demo y estilo de mapa) para que ningún spec dependa de la red.
 */
export async function blockExternalHosts(page: Page) {
  await page.route(
    (url) =>
      /cartocdn\.com$/.test(url.hostname) ||
      /loremflickr\.com$/.test(url.hostname) ||
      /pravatar\.cc$/.test(url.hostname),
    (route) => route.abort()
  );
  // Cualquier pedido de estilo de mapa (MapLibre) se responde con un estilo
  // vacío para no depender de CARTO.
  await page.route(/\/style\.json(\?.*)?$/, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ version: 8, sources: {}, layers: [] }),
    })
  );
}

/**
 * Saltaba la splash de marca, que se mostraba una vez por `sessionStorage`
 * y en un screenshot tapaba el contenido. Desde el 2026-12-13 no hay splash
 * (Julieta la sacó junto con la marca celeste); queda como función vacía de
 * efecto para no tocar las más de cien pruebas que la llaman.
 */
export async function skipSplash(page: Page) {
  await page.addInitScript(() => {
    window.sessionStorage.setItem("staffya_splash_seen", "1");
  });
}

/**
 * La portada ya a la vista: mientras caen las fotos de la apertura (`components/landing/pase/Apertura.tsx`),
 * el primer toque sólo la corta. Esperala antes de tocar algo de «/».
 */
export async function pasarApertura(page: Page) {
  await expect(page.locator(".pase-apertura")).toHaveCount(0);
}

/**
 * Arranca la página en el tema pedido (misma clave que `lib/theme.tsx`). Es
 * lo que necesitan las capturas en claro y oscuro del protocolo de sesión;
 * cada sesión lo resolvía con un `page.evaluate` propio.
 */
export async function setTheme(page: Page, theme: "light" | "dark") {
  await page.addInitScript((t) => {
    window.localStorage.setItem("oido-theme", t);
  }, theme);
}

/** GET /notifications -> [] (lo pide el Navbar en cuanto hay sesión). */
export async function mockEmptyNotifications(page: Page) {
  await page.route("**/api/v1/notifications", (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
    }
    return route.continue();
  });
}

/**
 * Un día futuro, en hora de Argentina, para llenar el horario del formulario de
 * publicar. El servidor y el formulario rechazan un inicio que ya pasó (G14),
 * así que los specs no pueden usar una fecha fija: tarde o temprano el reloj la
 * alcanza. Devuelve el valor de un `<input type="datetime-local">`
 * ("2026-12-20T20:00"); `dias` cuenta desde hoy.
 */
export function enDias(dias: number, hora = "20:00"): string {
  const dia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(
    new Date(Date.now() + dias * 24 * 60 * 60 * 1000)
  );
  return `${dia}T${hora}`;
}

/** Lo mismo como ISO con el offset de Argentina, para armar respuestas de la API. */
export function isoEnDias(dias: number, hora = "20:00"): string {
  return `${enDias(dias, hora)}:00-03:00`;
}

/**
 * Mis turnos filtra por semana (la tira de días, 2026-11-21): un spec cuyos
 * turnos tienen que verse a la vez fija el reloj del navegador con
 * `page.clock.setFixedTime(AHORA_JUEVES)` y arma las fechas con
 * `isoDesdeJueves`, en vez de `isoEnDias`, que depende del día en que corre el
 * spec. Jueves 19/11/2026, 12:00 en Argentina: la semana del 16 (-3) al 22 (+3).
 */
export const AHORA_JUEVES = new Date("2026-11-19T12:00:00-03:00");

/** Lo mismo que `isoEnDias`, contando desde `AHORA_JUEVES`. */
export function isoDesdeJueves(dias: number, hora = "20:00"): string {
  const dia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(
    new Date(AHORA_JUEVES.getTime() + dias * 24 * 60 * 60 * 1000)
  );
  return `${dia}T${hora}:00-03:00`;
}

/**
 * «¿Elegís a Ana?» (ADR-0053): la pregunta antes de asignar. Contesta que sí.
 * `nombre` es el de pila; con quien se ofreció para ya, el verbo es «aceptar».
 */
export async function confirmarEleccion(page: Page, nombre: string, verbo: "elegir" | "aceptar" = "elegir") {
  const pregunta = page.getByRole("dialog", { name: `¿${verbo === "elegir" ? "Elegís" : "Aceptás"} a ${nombre}?` });
  await pregunta.getByRole("button", { name: `Sí, ${verbo} a ${nombre}`, exact: true }).click();
}

/**
 * Los textos que no entran en su lugar: más anchos que su elemento, o tapados
 * por un contenedor que recorta. Mide la letra y no `scrollWidth`, que
 * redondea: con medio píxel de más, la misma pantalla pasaba con el navegador
 * de la sesión y fallaba con el de GitHub (2026-12-24, #956).
 */
export async function textosCortados(textos: Locator): Promise<(string | null)[]> {
  return textos.evaluateAll((els) =>
    els
      .filter((el) => {
        const rango = document.createRange();
        rango.selectNodeContents(el);
        const letra = rango.getBoundingClientRect();
        if (letra.width > el.getBoundingClientRect().width + 0.1) return true;
        for (let c = el.parentElement; c; c = c.parentElement) {
          if (getComputedStyle(c).overflowX === "visible") continue;
          const caja = c.getBoundingClientRect();
          if (letra.right > caja.right + 0.1 || letra.left < caja.left - 0.1) return true;
        }
        return false;
      })
      .map((el) => el.textContent)
  );
}

/** El puesto de «Publicar turno»: se abre su renglón y se toca en la hoja. */
export async function elegirPuesto(page: Page, puesto = "Mozo/a") {
  await page.locator("#turno-puesto button").click();
  const caja = page.getByRole("dialog", { name: "¿Qué puesto?" });
  const ficha = caja.getByRole("button", { name: puesto, exact: true });
  if (!(await ficha.isVisible())) await caja.getByRole("button", { name: /^Ver los \d+$/ }).click();
  await ficha.click();
  await expect(caja).toHaveCount(0);
}

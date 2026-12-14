import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * Ingreso y páginas públicas en tarjetas (ADR-0033, 2026-12-08; maquetas
 * `docs/design-system/propuestas/compu-tarjetas/{ingresar,crear-cuenta,recuperar,restablecer,
 * verificar-email,bienvenida,legal,encuesta}.html`), a 1440 y 1920 px: el título alineado al
 * logo de la barra, las tarjetas de una misma fila a la misma y (±1), a lo sumo un ámbar en el
 * contenido y sin scroll de costado. A 390 sigue como hoy (sin barra, cielo y hoja). API mockeada.
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

async function abrir(page: Page, ancho: number, ruta: string, sesion?: "worker" | "employer") {
  await page.setViewportSize({ width: ancho, height: 900 });
  await setTheme(page, "light");
  await skipSplash(page);
  await blockExternalHosts(page);
  if (sesion) {
    await injectSession(page);
    await mockEmptyNotifications(page);
  }
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await page.route("**/api/v1/auth/guest", (r) => r.fulfill(json({ enabled: false })));
  if (sesion) {
    await page.route("**/api/v1/auth/me", (r) =>
      r.fulfill(json({ id: "u", email: "n@oido.test", full_name: "Nuevo", role: sesion, status: "activo", is_active: true, is_verified: true })),
    );
    await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json({ detail: "no" }, 404)));
    await page.route("**/api/v1/workers/me/profile", (r) => r.fulfill(json({ detail: "no" }, 404)));
  }
  await page.goto(ruta);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;
const sinScrollLateral = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
const ambarEnElContenido = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main button, main a")].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).backgroundImage.includes("rgb(246, 169, 42)");
    }).length
  );

const PANTALLAS: { nombre: string; ruta: string; sesion?: "worker" | "employer"; hoja: string; lateral: string }[] = [
  { nombre: "login", ruta: "/login", hoja: ".acceso-hoja", lateral: ".acceso-lateral" },
  { nombre: "register", ruta: "/register", hoja: ".acceso-hoja", lateral: ".acceso-lateral" },
  { nombre: "register con rol", ruta: "/register?rol=trabajador", hoja: ".acceso-hoja", lateral: ".acceso-lateral" },
  { nombre: "recuperar", ruta: "/recuperar", hoja: ".acceso-hoja", lateral: ".acceso-lateral" },
  { nombre: "restablecer", ruta: "/restablecer?token=abc", hoja: ".acceso-hoja", lateral: ".acceso-lateral" },
  { nombre: "verificar-email", ruta: "/verificar-email", hoja: ".acceso-hoja", lateral: ".acceso-lateral" },
  { nombre: "bienvenida", ruta: "/bienvenida?paso=zona", sesion: "worker", hoja: ".acceso-hoja", lateral: ".acceso-lateral" },
  { nombre: "encuesta", ruta: "/encuesta", hoja: "main.encuesta-tarjeta-compu", lateral: "header.encuesta-cielo-compu" },
];

for (const ancho of [1440, 1920]) {
  for (const p of PANTALLAS) {
    test(`${p.nombre} a ${ancho}: tarjetas a la misma y, bordes de la grilla, a lo sumo un ámbar, sin scroll de costado`, async ({ page }) => {
      await abrir(page, ancho, p.ruta, p.sesion);
      const logo = await box(page, "header a");
      const margen = Math.round(logo.x);
      const h = (await page.locator(p.hoja).first().boundingBox())!;
      const l = (await page.locator(p.lateral).first().boundingBox())!;
      expect(Math.abs(h.y - l.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(h.height - l.height)).toBeLessThanOrEqual(1);
      // Las dos tarjetas ocupan de borde a borde de la grilla, a 20 px una de otra.
      const izq = h.x < l.x ? h : l;
      const der = h.x < l.x ? l : h;
      expect(Math.abs(izq.x - logo.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(izq.x + izq.width + 20 - der.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(der.x + der.width - (ancho - margen))).toBeLessThanOrEqual(1);
      if (p.nombre !== "encuesta") {
        const titulo = await box(page, "h1");
        expect(Math.abs(titulo.x - logo.x)).toBeLessThanOrEqual(1);
      }
      expect(await ambarEnElContenido(page)).toBeLessThanOrEqual(1);
      await sinScrollLateral(page);
    });
  }

  for (const ruta of ["/terminos", "/privacidad"]) {
    test(`${ruta} a ${ancho}: índice y texto en tarjetas a la misma y, título alineado al logo`, async ({ page }) => {
      await abrir(page, ancho, ruta);
      const logo = await box(page, "header a");
      const titulo = await box(page, "h1");
      const vuelta = await box(page, 'a[aria-label="Volver al inicio"]');
      expect(Math.abs(vuelta.x - logo.x)).toBeLessThanOrEqual(1);
      expect(titulo.x).toBeGreaterThan(vuelta.x + vuelta.width);
      const indice = await box(page, ".legal-indice");
      const texto = await box(page, "#cuerpo-legal");
      expect(Math.abs(indice.y - texto.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(indice.x - logo.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(texto.x + texto.width - (ancho - Math.round(logo.x)))).toBeLessThanOrEqual(1);
      expect(await ambarEnElContenido(page)).toBe(0);
      await sinScrollLateral(page);
    });
  }
}

test("a 390 sigue como hoy: sin barra, la cabecera con el «oído» y la hoja debajo, sin la tarjeta de Oído", async ({ page }) => {
  await abrir(page, 390, "/login");
  await expect(page.locator("header")).toHaveCount(0);
  await expect(page.locator(".acceso-lateral")).toBeHidden();
  const cielo = (await page.locator(".acceso > .acceso-pase-arriba").boundingBox())!;
  const hoja = (await page.locator(".acceso > .acceso-hoja").boundingBox())!;
  expect(hoja.y).toBeGreaterThan(cielo.y + cielo.height - 40);
  expect(await page.locator(".acceso > .acceso-pase-arriba").evaluate((el) => getComputedStyle(el).display)).not.toBe("contents");
  await sinScrollLateral(page);
});

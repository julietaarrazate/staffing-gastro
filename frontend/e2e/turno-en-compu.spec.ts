import { test, expect } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";
import { ANTES_DEL_TURNO, ID_TURNO as ID, PUERTO_TURNO as PUERTO, TURNO_PUBLICO as PUBLICO } from "./turno-api-simulada";

/**
 * Escritorio, renglón 12 (2026-11-24): el detalle del turno en la compu pone la
 * portada (la foto del local, o el cielo) a la izquierda y la hoja con el
 * pago, el cuándo, el dónde y la acción a la derecha. En el celular, la
 * portada arriba y la hoja debajo, como siempre.
 *
 * ADR-0033 (2026-12-08): quien trabaja ya no ve la portada y la hoja en la
 * compu sino las tarjetas (`compu-tarjetas-detalle.spec.ts`). La portada y la
 * hoja siguen para el comercio dueño del turno, y por eso los dos primeros
 * casos corren como comercio (antes, como trabajador); la cinta «¡Oído!» es de
 * quien se postula, así que su caso pasó al celular. Única aserción cambiada: la cinta ya no mide contra la barra de 64 px de la compu (en el celular no hay) sino contra el borde de la ventana.
 *
 * Ver `turno-api-simulada.ts` para cómo correrlo.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

test.skip(!PUERTO, "necesita un build apuntando a una API simulada (TURNO_API_PORT)");
test.describe.configure({ mode: "serial" });



// Quién mira: el comercio dueño en los casos de la hoja, quien trabaja en el del celular.
let rol: "worker" | "employer" = "employer";

test.beforeEach(async ({ page }) => {
  // Cada caso arranca como comercio dueño; los de quien trabaja lo cambian adentro.
  rol = "employer";
  await page.clock.setFixedTime(ANTES_DEL_TURNO);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json({ id: "u1", email: "w@oido.test", full_name: "Lu", role: rol, status: "activo", is_active: true, is_verified: true })));
  await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json({ id: "c1" })));
  await page.route(`**/api/v1/shifts/${ID}`, (r) => r.fulfill(json({ ...PUBLICO, company_id: "c1", quantity: 1, status: "publicado", address: null, latitude: null, longitude: null, title: null, description: null, worker_profile_id: null, created_at: "2026-11-01T12:00:00-03:00" })));
  await page.route("**/api/v1/applications/mine**", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/saved-shifts**", (r) => r.fulfill(json([])));
});

test("en la compu la portada va a la izquierda y la hoja con la acción a la derecha (comercio dueño, ADR-0033)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/turno/${ID}`);
  const hoja = page.getByRole("region", { name: "El turno" });
  await expect(hoja.getByRole("heading", { level: 1, name: "Mozo/a" })).toBeVisible();
  const portada = (await page.locator("header").filter({ has: page.getByRole("button", { name: "Volver" }) }).boundingBox())!;
  const h = (await hoja.boundingBox())!;
  expect(h.x).toBeGreaterThanOrEqual(portada.x + portada.width);
  expect(Math.abs(h.y - portada.y)).toBeLessThan(2);
  // ADR-0032: la portada ocupa 7 de las 12 columnas y la hoja 5 (a 1440 px: margen de 48, separación de 32).
  const col = (1344 - 11 * 32) / 12;
  expect(portada.x).toBe(48);
  expect(Math.abs(portada.width - (7 * col + 6 * 32))).toBeLessThan(2);
  expect(Math.abs(h.width - (5 * col + 4 * 32))).toBeLessThan(2);
  expect(Math.round(h.x + h.width)).toBe(1392);
  // La hoja queda pegada arriba al bajar, por debajo de la barra de 64 px (`--chrome-top` + 1 rem).
  expect(await hoja.evaluate((el) => { const c = getComputedStyle(el); return `${c.position} ${c.top}`; })).toBe("sticky 80px");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const accion = (await page.getByRole("link", { name: "Ver postulantes" }).boundingBox())!;
  expect(accion.x).toBeGreaterThanOrEqual(h.x);
  expect(accion.y + accion.height).toBeLessThanOrEqual(h.y + h.height);
});

test("con una descripción larga, «Ver postulantes» (comercio dueño) se ve sin bajar y la hoja se desplaza adentro, bajo la barra", async ({ page }) => {
  const larga = "Buscamos mozo con experiencia para la noche del jueves, con servicio de barra y salón. ".repeat(30);
  await page.route(`**/api/v1/shifts/${ID}`, (r) => r.fulfill(json({ ...PUBLICO, company_id: "c1", quantity: 1, status: "publicado", address: null, latitude: null, longitude: null, title: null, description: larga, worker_profile_id: null, created_at: "2026-11-01T12:00:00-03:00" })));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/turno/${ID}`);
  const hoja = page.getByRole("region", { name: "El turno" });
  await expect(hoja.getByText(/Buscamos mozo/)).toBeVisible();
  const post = page.getByRole("link", { name: "Ver postulantes" });
  await expect(post).toBeInViewport({ ratio: 1 });
  const h = (await hoja.boundingBox())!;
  expect(h.y).toBeGreaterThanOrEqual(64);
  expect(h.y + h.height).toBeLessThanOrEqual(900 - 24);
  // La hoja tiene su propio scroll (la descripción no entra) y la acción queda pegada al pie.
  const scroll = hoja.locator(":scope > div").last();
  expect(await scroll.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await scroll.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(post).toBeInViewport({ ratio: 1 });
  await scroll.evaluate((el) => el.scrollTo(0, 0));
  await expect(post).toBeInViewport({ ratio: 1 });
  // Bajar la página no mete la hoja bajo la barra.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect((await hoja.boundingBox())!.y).toBeGreaterThanOrEqual(64);
});

test("al postularse la cinta «¡Oído!» se ve entera sobre la hoja, sin que su scroll la recorte (celular, ADR-0033)", async ({ page }) => {
  rol = "worker";
  await page.route(`**/api/v1/applications/shifts/${ID}`, (r) => r.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ id: "a1", status: "pendiente", shift_id: ID }) }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/turno/${ID}`);
  const hoja = page.getByRole("region", { name: "El turno" });
  await page.getByRole("button", { name: "Postularme" }).click();
  const cinta = page.locator(".cinta-oido");
  await expect(cinta).toBeVisible();
  await page.waitForTimeout(900); // termina el golpe de la animación
  const c = (await cinta.boundingBox())!;
  const h = (await hoja.boundingBox())!;
  // Asoma sobre el borde de arriba de la hoja, adentro de la ventana.
  expect(c.y).toBeGreaterThanOrEqual(0);
  expect(c.y).toBeLessThan(h.y);
  expect(c.y + c.height).toBeGreaterThan(h.y);
  // Ningún ancestro con overflow la recorta.
  const recortada = await cinta.evaluate((el) => {
    const r = el.getBoundingClientRect();
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
      const p = n.getBoundingClientRect();
      if (r.top < p.top - 0.5 || r.bottom > p.bottom + 0.5 || r.left < p.left - 0.5 || r.right > p.right + 0.5) return true;
    }
    return false;
  });
  expect(recortada).toBe(false);
});

test("en el celular la portada va arriba y la hoja debajo", async ({ page }) => {
  rol = "worker";
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/turno/${ID}`);
  const hoja = page.getByRole("region", { name: "El turno" });
  await expect(hoja).toBeVisible();
  const portada = (await page.locator("header").filter({ has: page.getByRole("button", { name: "Volver" }) }).boundingBox())!;
  const h = (await hoja.boundingBox())!;
  expect(h.y).toBeGreaterThan(portada.y + portada.height - 40);
  expect(portada.width).toBeGreaterThan(380);
});

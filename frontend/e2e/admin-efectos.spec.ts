import { test, expect, type Page } from "@playwright/test";
import { prepararGuardian } from "./guardian-mocks";

/**
 * La Administración, el lugar de prueba de los efectos (Julieta, 2026-12-27): la
 * cabecera que se achica, tirar para actualizar, los minutos que suben; y la compu
 * con el mismo estilo claro que el teléfono.
 */

const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

const turno = (i: number, minutos: number) => ({
  id: `s${i}`, title: `Turno ${i}`, position: "mozo", status: "buscando_personal",
  start_at: "2026-12-28T22:00:00Z", end_at: "2026-12-29T02:00:00Z", city: "Palermo", company_name: "Bodegón Pepe",
  company_user_id: "u3", urgent: i === 0, notified_count: 4, published_at: "2026-12-27T12:00:00Z", minutes_open: minutos, applications: 1,
});

/** Turnos en vivo con doce turnos; cada pedido suma un minuto. Devuelve cuántas veces se pidió. */
async function enVivo(page: Page) {
  const pedidos = { n: 0 };
  await prepararGuardian(page, "admin", "light");
  await page.route("**/api/v1/admin/live-shifts**", (r) => {
    const suma = pedidos.n++;
    return r.fulfill(json({
      generated_at: "2026-12-27T15:00:00Z", total: 12, urgent: 1, nobody_near: 0, no_shows: 0, limit: 100, shown_live: 12,
      shifts: Array.from({ length: 12 }, (_, i) => turno(i, 25 + i + suma)),
    }));
  });
  await page.goto("/admin/en-vivo");
  await expect(page.getByText("Turno 11")).toBeAttached();
  return pedidos;
}

const consulta = (i: number, asunto: string) => ({
  id: `t${i}`, user_id: "u1", user_full_name: "Ana Mozo", user_role: "worker", category: "otro", subject: asunto,
  status: "abierto", message_count: 2, created_at: "2026-12-27T12:00:00Z", updated_at: "2026-12-27T12:00:00Z",
});

/** Arrastra un dedo de verdad (el navegador decide si es suyo o de la página). */
async function dedo(page: Page, desde: { x: number; y: number }, hasta: { x: number; y: number }, { soltar = true } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const tocar = (type: "touchStart" | "touchMove" | "touchEnd", p?: { x: number; y: number }) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [p] : [] });
  await tocar("touchStart", desde);
  const pasos = 12;
  for (let i = 1; i <= pasos; i++)
    await tocar("touchMove", { x: desde.x + ((hasta.x - desde.x) * i) / pasos, y: desde.y + ((hasta.y - desde.y) * i) / pasos });
  if (soltar) await tocar("touchEnd");
  return () => tocar("touchEnd");
}

test.describe("la cabecera que se achica", () => {
  const tira = (page: Page) => page.getByTestId("cabecera-chica");

  test("al bajar queda el nombre y el dato pegados a la barra; al subir vuelve el bloque", async ({ page }) => {
    await enVivo(page);
    await expect(tira(page)).toBeHidden();
    await page.evaluate(() => window.scrollTo(0, 1200));
    await expect(tira(page)).toBeVisible();
    await expect(tira(page)).toHaveText(/En vivo\s*12 sin cubrir/);
    // Pegada a la barra de arriba, sin hueco y sin taparla.
    await expect.poll(async () => (await tira(page).boundingBox())?.y).toBe(64);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(tira(page)).toBeHidden();
    await expect(page.getByTestId("bloque-admin")).toBeInViewport();
  });

  test("no aparece mientras el bloque todavía se ve", async ({ page }) => {
    await enVivo(page);
    const alto = await page.getByTestId("bloque-admin").evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY);
    // Quedan 150 px de bloque por debajo de la barra.
    await page.evaluate((y) => window.scrollTo(0, y), alto - 64 - 150);
    await page.waitForTimeout(400);
    await expect(tira(page)).toBeHidden();
  });

  for (const ancho of [820, 1280])
    test(`a ${ancho} px no hay cabecera chica`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 800 });
      await enVivo(page);
      await page.evaluate(() => window.scrollTo(0, 1200));
      await page.waitForTimeout(400);
      await expect(tira(page)).toHaveCount(0);
    });

  test("lo que se enfoca con el teclado no queda tapado", async ({ page }) => {
    await enVivo(page);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(tira(page)).toBeVisible();
    const links = page.locator('main ul[aria-label="Turnos sin cubrir"] a');
    await links.last().focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+Tab");
    const arriba = await page.evaluate(() => document.activeElement!.getBoundingClientRect().top);
    expect(arriba).toBeGreaterThanOrEqual(64 + 44);
  });
});

test.describe("tirar para actualizar", () => {
  test.use({ hasTouch: true, isMobile: true });
  const indicador = (page: Page) => page.getByTestId("tirar-indicador");

  test("Turnos en vivo: tirando se pide de nuevo y los minutos quedan al día", async ({ page }) => {
    const pedidos = await enVivo(page);
    await expect(page.getByText("25 min", { exact: true })).toBeVisible();
    await expect(indicador(page)).toBeHidden();
    const antes = pedidos.n;
    const soltar = await dedo(page, { x: 200, y: 300 }, { x: 205, y: 460 }, { soltar: false });
    await expect(indicador(page)).toHaveText("Soltá para actualizar");
    await soltar();
    await expect(indicador(page)).toHaveText("Actualizando…");
    await expect(page.getByText("Turno 11")).toBeAttached(); // la lista no se va
    await expect(indicador(page)).toBeHidden();
    expect(pedidos.n).toBe(antes + 1);
    await expect(page.getByText(`${25 + antes} min`, { exact: true }).first()).toBeVisible();
  });

  test("un tirón corto, de costado o con la página a la mitad no actualiza", async ({ page }) => {
    const pedidos = await enVivo(page);
    const antes = pedidos.n;
    await dedo(page, { x: 200, y: 300 }, { x: 200, y: 360 });
    await expect(indicador(page)).toBeHidden();
    await dedo(page, { x: 60, y: 500 }, { x: 320, y: 560 });
    await expect(indicador(page)).toBeHidden();
    await page.evaluate(() => window.scrollTo(0, 600));
    await dedo(page, { x: 200, y: 300 }, { x: 200, y: 520 });
    await page.waitForTimeout(700);
    expect(pedidos.n).toBe(antes);
  });

  test("Soporte: tirar y el botón hacen lo mismo, y la lista no se va", async ({ page }) => {
    await prepararGuardian(page, "admin", "light");
    let lista = [consulta(1, "No puedo subir mi CV")];
    await page.route("**/api/v1/support/tickets**", (r) => r.fulfill(json(lista)));
    await page.goto("/admin/support");
    await expect(page.getByText("No puedo subir mi CV")).toBeVisible();
    lista = [consulta(2, "Me cobraron dos veces"), ...lista];
    await dedo(page, { x: 200, y: 300 }, { x: 200, y: 460 });
    await expect(page.getByText("Me cobraron dos veces")).toBeVisible();
    lista = [consulta(3, "No me llegan avisos"), ...lista];
    await page.getByRole("button", { name: "Actualizar" }).click();
    await expect(page.getByText("No me llegan avisos")).toBeVisible();
    await expect(page.getByText(/^Actualizado \d{2}:\d{2}$/)).toBeVisible();
  });

  test("Soporte: si falla al actualizar, lo dice y la lista sigue a la vista", async ({ page }) => {
    await prepararGuardian(page, "admin", "light");
    let falla = false;
    await page.route("**/api/v1/support/tickets**", (r) =>
      falla ? r.fulfill(json({ detail: "x" }, 500)) : r.fulfill(json([consulta(1, "No puedo subir mi CV")])));
    await page.goto("/admin/support");
    await expect(page.getByText("No puedo subir mi CV")).toBeVisible();
    falla = true;
    await dedo(page, { x: 200, y: 300 }, { x: 200, y: 460 });
    await expect(page.getByRole("alert").filter({ hasText: /./ }).first()).toBeVisible();
    await expect(page.getByText("No puedo subir mi CV")).toBeVisible();
    // En otro filtro no queda la lista del anterior.
    await page.getByRole("button", { name: "Cerrados" }).click();
    await expect(page.getByText("No puedo subir mi CV")).toHaveCount(0);
  });
});

test.describe("la compu, con el mismo estilo claro", () => {
  test.use({ viewport: { width: 1280, height: 860 } });

  for (const [tema, pagina, carta] of [
    ["light", "rgb(255, 255, 255)", "rgb(244, 243, 242)"],
    ["dark", "rgb(15, 15, 15)", "rgb(28, 28, 28)"],
  ] as const)
    test(`${tema}: página lisa, tarjetas y menú del mismo gris`, async ({ page }) => {
      await prepararGuardian(page, "admin", tema);
      await page.goto("/admin");
      await expect(page.locator("main")).toHaveCSS("background-color", pagina);
      await expect(page.locator(".admin-suave")).toHaveCSS("background-color", pagina);
      const tarjeta = page.locator("section.tarjeta-compu", { hasText: "Pendientes" });
      await expect(tarjeta).toHaveCSS("background-color", carta);
      await expect(page.locator(".admin-menu")).toHaveCSS("background-color", carta);
      // Las cifras de adentro no son otra caja, y cada una lleva su ícono.
      const caja = tarjeta.locator(".rec-compu").first();
      await expect(caja).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(caja).toHaveCSS("border-top-width", "0px");
      await expect(page.locator("a.rec-compu svg")).toHaveCount(5);
    });

  test("los filtros llevan la esquina de los botones y el prendido, un borde", async ({ page }) => {
    await prepararGuardian(page, "admin", "light");
    await page.goto("/admin/personas");
    const todos = page.getByRole("button", { name: "Todos", exact: true });
    await expect(todos).toHaveCSS("border-radius", "12px");
    await expect(todos).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(page.getByRole("button", { name: "Comercios", exact: true })).toHaveCSS("background-color", "rgb(244, 243, 242)");
    // Confirmado es lo normal: sólo se dice lo que falta.
    await expect(page.getByText("Email sin confirmar", { exact: true }).last()).toBeVisible();
    await expect(page.getByText("Email confirmado", { exact: true })).toHaveCount(0);
  });

  test("Aprobar y Rechazar son claros, con el color en el ícono", async ({ page }) => {
    await prepararGuardian(page, "admin", "light");
    await page.goto("/admin/verificacion");
    for (const nombre of ["Aprobar", "Rechazar"]) {
      const boton = page.getByRole("button", { name: nombre }).first();
      await expect(boton).toHaveCSS("background-color", "rgb(244, 243, 242)");
      await expect(boton.locator("svg")).toHaveCount(1);
    }
  });
});

import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";
import { deContrato } from "./contrato";

/**
 * El Inicio de quien trabaja en tarjetas (ADR-0033, 2026-12-08; maqueta
 * `docs/design-system/propuestas/compu-tarjetas/inicio-trabajador.html`) a 1440 y 1920 px:
 * sin cielo ni hoja; la protagonista y la primera tarjeta de la derecha a la misma y;
 * las tarjetas de «Para vos» del mismo ancho y alto por fila; un solo relleno ámbar y sin
 * scroll de costado. A 390 sigue el cielo de hoy. Reloj fijo: sábado 21/11/2026, 12:00.
 */
const AHORA = new Date("2026-11-21T12:00:00-03:00");
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const en = (min: number) => new Date(AHORA.getTime() + min * 60_000).toISOString();
const turno = (id: string, min: number, extra: Record<string, unknown> = {}) => ({
  id,
  start_at: en(min),
  end_at: en(min + 240),
  company_name: `Local ${id}`,
  position: "bartender",
  pay_amount: "30000",
  ...extra,
});
const CON_URGENTES = () => [
  turno("ya", 45, { urgent: true, pay_amount: "25000" }),
  turno("medio", 100, { pay_amount: "28000" }),
  turno("tarde", 300),
  turno("lejos", 420),
  turno("b", 600),
  turno("c", 700),
  turno("d", 800),
];
const SIN_URGENTES = () => [turno("a", 400), turno("b", 500), turno("c", 600), turno("d", 700), turno("e", 800)];
const HOY = [
  {
    status: "aceptada",
    shift_id: "h1",
    shift: { id: "h1", position: "bartender", status: "confirmado", company_name: "Bar Mirasol", address: "Thames 1840", city: "Palermo", latitude: -34.58, longitude: -58.43, start_at: "2026-11-21T20:00:00-03:00", end_at: "2026-11-22T02:00:00-03:00" },
  },
];

async function abrir(page: Page, ancho: number, turnos: unknown[], postulaciones: unknown[] = [], perfil: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: ancho, height: ancho < 1024 ? 844 : 900 });
  await page.clock.install({ time: AHORA });
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(deContrato("auth_me_worker", { full_name: "Sofía Demo" }))));
  await page.route("**/api/v1/shifts/feed**", (r) => r.fulfill(json(deContrato("feed", turnos as never))));
  await page.route("**/api/v1/applications/mine**", (r) => r.fulfill(json(deContrato("postulaciones_mias", postulaciones as never))));
  await page.route("**/api/v1/workers/me/profile", (r) =>
    r.fulfill(json(deContrato("perfil_trabajador", { city: "Palermo, CABA", skills: ["mozo"], ...perfil })))
  );
  await page.goto("/feed");
  // Ya cargado, no el esqueleto: mientras carga, la protagonista mide 15 px menos y todavía no se sabe qué va al lado.
  await expect(page.getByTestId("inicio-titulo")).toBeVisible();
}
const caja = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;
/** Varias cajas del mismo instante: de a una, entre medida y medida la pantalla puede cambiar. */
const cajasJuntas = async (page: Page, ...ids: string[]) => {
  for (const id of ids) await expect(page.getByTestId(id)).toBeVisible();
  return page.evaluate(
    (todos) =>
      todos.map((id) => {
        const { x, y, width, height } = document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
        return { x, y, width, height };
      }),
    ids,
  );
};
const sinScrollDePagina = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
/** Los botones y enlaces visibles con relleno ámbar (el degradé de `--barra-ambar`): su texto. */
const ambares = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main button, main a")]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(e).backgroundImage.includes("rgb(184, 50, 28)");
      })
      .map((e) => (e.textContent ?? "").trim()),
  );

for (const ancho of [1440, 1920]) {
  test(`a ${ancho}: sin cielo, protagonista y «Urgentes» a la misma y, «Para vos» pareja, un solo tomate`, async ({ page }) => {
    await abrir(page, ancho, CON_URGENTES());
    await expect(page.locator(".app-cielo")).toHaveCount(0);
    await expect(page.locator(".hoja")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hay turno a la vuelta");
    await expect(page.getByTestId("feed-grid-card")).toHaveCount(7);

    // La protagonista (izquierda) y «Urgentes» (derecha) arrancan a la misma y.
    const [prot, urg] = await cajasJuntas(page, "inicio-cielo", "feed-urgentes");
    expect(Math.abs(prot.y - urg.y)).toBeLessThanOrEqual(1);
    expect(urg.x).toBeGreaterThan(prot.x + prot.width);
    // Terminan a la misma altura (la fila se estira).
    expect(Math.abs(prot.y + prot.height - (urg.y + urg.height))).toBeLessThanOrEqual(1);
    // Alineada al logo.
    const logo = await caja(page, "header.barra-compu a");
    expect(Math.abs(prot.x - logo.x)).toBeLessThanOrEqual(1);
    // Saludo, zona, «Estoy acá», buscador y «Disponible» siguen adentro de la protagonista.
    const protagonista = page.getByTestId("inicio-cielo");
    await expect(protagonista).toContainText("Hola, Sofía.");
    await expect(protagonista).toContainText("Turnos cerca de");
    await expect(protagonista.getByRole("button", { name: "Estoy acá" })).toBeVisible();
    await expect(protagonista.getByTestId("inicio-buscador")).toContainText("¿Qué necesitás?");
    await expect(protagonista.getByRole("button", { name: /Recibo turnos: cambiar disponibilidad/ })).toBeVisible();

    // «Urgentes»: tres filas con la cuenta y cada una lleva a su turno.
    const filas = page.getByRole("region", { name: "Urgentes" }).getByTestId("feed-urgente-card");
    await expect(filas).toHaveCount(3);
    await expect(filas.nth(0)).toHaveAttribute("href", "/turno/ya");
    await expect(filas.nth(0)).toContainText("Empieza en 45 min");
    await expect(page.getByTestId("feed-urgentes-cuenta")).toHaveText("3");

    // «Para vos»: la cuenta y las tarjetas del mismo ancho, y del mismo alto en cada fila.
    await expect(page.getByTestId("feed-grid-cuenta")).toHaveText("7 turnos");
    const tarjetas = page.getByTestId("feed-grid-card");
    const cajas = [];
    for (let i = 0; i < 7; i++) cajas.push((await tarjetas.nth(i).boundingBox())!);
    const porFila: Record<number, number[]> = {};
    for (const c of cajas) {
      expect(Math.abs(c.width - cajas[0].width)).toBeLessThanOrEqual(1);
      (porFila[Math.round(c.y)] ??= []).push(Math.round(c.height));
    }
    for (const alturas of Object.values(porFila)) expect(new Set(alturas).size).toBe(1);
    const columnas = ancho === 1440 ? 4 : 5;
    expect(Object.values(porFila)[0]).toHaveLength(columnas);

    // Un solo relleno ámbar: el «Postularme» de la primera tarjeta.
    expect(await ambares(page)).toEqual(["Postularme"]);
    await expect(tarjetas.first().getByRole("button", { name: "Postularme" })).toHaveClass(/boton-compu-ambar/);
    expect(await sinScrollDePagina(page)).toBe(true);
  });

  test(`a ${ancho}: sin urgentes la protagonista ocupa todo el ancho`, async ({ page }) => {
    await abrir(page, ancho, SIN_URGENTES());
    await expect(page.getByTestId("feed-urgentes")).toHaveCount(0);
    const [prot, grilla] = await cajasJuntas(page, "inicio-cielo", "feed-grid");
    expect(Math.abs(prot.x - grilla.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(prot.x + prot.width - (grilla.x + grilla.width))).toBeLessThanOrEqual(1);
    expect(await ambares(page)).toEqual(["Postularme"]);
    expect(await sinScrollDePagina(page)).toBe(true);
  });

  test(`a ${ancho}: con «Tu turno de hoy» va al lado de la protagonista y «Urgentes» pasa a su propia fila y «Ver mi turno» es el único tomate`, async ({ page }) => {
    await abrir(page, ancho, CON_URGENTES(), HOY);
    const [prot, proximo, urg] = await cajasJuntas(page, "inicio-cielo", "inicio-proximo", "feed-urgentes");
    expect(Math.abs(prot.y - proximo.y)).toBeLessThanOrEqual(1);
    // Fila 1: protagonista (8) + turno (4), a la misma altura. Fila 2: «Urgentes» a los 12 de ancho.
    expect(Math.abs(prot.y + prot.height - (proximo.y + proximo.height))).toBeLessThanOrEqual(1);
    expect(proximo.x).toBeGreaterThan(prot.x + prot.width);
    expect(urg.y).toBeGreaterThan(prot.y + prot.height);
    expect(Math.abs(urg.x - prot.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(urg.x + urg.width - (proximo.x + proximo.width))).toBeLessThanOrEqual(1);
    const filas = await page.getByTestId("feed-urgente-card").evaluateAll((els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().x))).size);
    expect(filas).toBe(ancho >= 1800 ? 3 : 2);
    const t = page.getByTestId("inicio-proximo");
    await expect(t).toContainText("Tu turno de hoy");
    await expect(t).toContainText("Bartender en Bar Mirasol");
    await expect(t.getByRole("link", { name: /Cómo llegar/ })).toBeVisible();
    await expect(t.getByRole("link", { name: "Mensaje" })).toHaveAttribute("href", "/chats/h1");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    expect(await ambares(page)).toEqual(["Ver mi turno"]);
    expect(await sinScrollDePagina(page)).toBe(true);
  });

  test(`a ${ancho}: sin turnos, el vacío va en una tarjeta y sin tomate de más`, async ({ page }) => {
    await abrir(page, ancho, []);
    await expect(page.getByText("Todavía no hay turnos cerca de tu zona")).toBeVisible();
    await expect(page.getByTestId("feed-grid-card")).toHaveCount(0);
    expect((await ambares(page)).length).toBe(1);
    expect(await sinScrollDePagina(page)).toBe(true);
  });

  test(`a ${ancho}: perfil incompleto, el cartel es una tarjeta con su botón y «Postularme» no es tomate`, async ({ page }) => {
    await abrir(page, ancho, CON_URGENTES(), [], { latitude: null, longitude: null, skills: [] });
    await expect(page.getByTestId("perfil-faltante")).toBeVisible();
    expect(await ambares(page)).toEqual(["Completar mi perfil"]);
    expect(await sinScrollDePagina(page)).toBe(true);
  });
}

test("a 1440 «Postularme» postula y marca la tarjeta; descartar la saca (mismos manejadores que el resto)", async ({ page }) => {
  let posts = 0;
  await page.route("**/api/v1/applications/shifts/*", async (r) => {
    if (r.request().method() === "POST") {
      posts += 1;
      return r.fulfill({ status: 201, contentType: "application/json", body: "{}" });
    }
    return r.fallback();
  });
  await abrir(page, 1440, SIN_URGENTES());
  await expect(page.getByTestId("feed-grid-card")).toHaveCount(5);
  await page.getByTestId("feed-grid-card").nth(1).getByRole("button", { name: "No, gracias" }).click();
  await expect(page.getByTestId("feed-grid-card")).toHaveCount(4);
  await page.getByTestId("feed-grid-card").first().getByRole("button", { name: "Postularme" }).click();
  await expect(page.getByTestId("feed-grid-card").first()).toContainText("Postulado");
  expect(posts).toBe(1);
});

test("a 1024 son tres columnas y las dos tarjetas de arriba se reparten por mitades", async ({ page }) => {
  await abrir(page, 1024, CON_URGENTES());
  const tarjetas = page.getByTestId("feed-grid-card");
  const a = (await tarjetas.nth(0).boundingBox())!;
  const b = (await tarjetas.nth(2).boundingBox())!;
  const c = (await tarjetas.nth(3).boundingBox())!;
  expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
  expect(c.y).toBeGreaterThan(a.y + a.height - 1);
  const [prot, urg] = await cajasJuntas(page, "inicio-cielo", "feed-urgentes");
  expect(Math.abs(prot.width - urg.width)).toBeLessThanOrEqual(12);
  expect(await sinScrollDePagina(page)).toBe(true);
});

test("a 390 sigue el cielo de hoy: sin tarjeta protagonista ni grilla de tarjetas", async ({ page }) => {
  await abrir(page, 390, CON_URGENTES());
  await expect(page.getByTestId("inicio-cielo")).toHaveClass(/app-cielo/);
  await expect(page.getByTestId("inicio-cielo")).not.toHaveClass(/tarjeta-protagonista/);
  await expect(page.getByTestId("feed-urgentes")).toHaveClass(/urgentes/);
  await expect(page.getByTestId("oportunidad-compu")).toHaveCount(0);
  await expect(page.getByTestId("feed-hero-card")).toBeVisible();
  expect(await sinScrollDePagina(page)).toBe(true);
});

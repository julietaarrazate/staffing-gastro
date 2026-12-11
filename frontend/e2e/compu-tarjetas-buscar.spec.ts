import { test, expect, type Page } from "@playwright/test";
import { AHORA_JUEVES, blockExternalHosts, injectSession, isoDesdeJueves, isoEnDias, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * Buscar de quien trabaja en tarjetas (ADR-0033, 2026-12-08; maqueta
 * `docs/design-system/propuestas/compu-tarjetas/buscar-trabajador.html`), a 1440 y
 * 1920 px. Decisión de Julieta: en la compu `/buscar` y `/map` son una sola
 * pantalla. Se mide: sin cielo, lista y mapa a la misma y y altura con 20 px
 * entre ellos y la lista alineada al logo, un solo relleno ámbar, `/map` que
 * termina en la misma pantalla, un pin que resalta su fila (y el ámbar la
 * sigue), el mouse sobre una fila que resalta su pin, los chips de `/map`, y
 * sin scroll de la página a 1440×900. A 390 siguen las dos pantallas de hoy.
 * Toda la API mockeada.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const WORKER = { id: "u", email: "w@oido.test", full_name: "Sofía Demo", role: "worker", status: "activo", is_active: true, is_verified: true };
const turno = (id: string, position: string, company: string, extra: Record<string, unknown> = {}) => ({
  id, company_id: `c-${id}`, position, quantity: 1, start_at: isoEnDias(1, "21:00"), end_at: isoEnDias(2, "02:00"), pay_amount: "20000", currency: "ARS",
  tips: false, meal: false, dress_code: null, urgent: false, address: null, city: "Palermo, CABA", latitude: -34.585, longitude: -58.43, title: null, description: null,
  status: "publicado", worker_profile_id: null, created_at: "2026-11-01T12:00:00-03:00", company_name: company, company_logo_url: null, company_verified: false, ...extra,
});
const TRES = [
  turno("b1", "bartender", "Bar Lavalle", { urgent: true, company_verified: true, pay_amount: "25000", latitude: -34.5872, longitude: -58.4262 }),
  turno("b2", "mozo", "Café Belgrano", { pay_amount: "28000", latitude: -34.5905, longitude: -58.4215 }),
  turno("b3", "cocinero", "La Farola", { pay_amount: "32000", tips: true, latitude: -34.5815, longitude: -58.4345 }),
];
const POS = ["bartender", "mozo", "cocinero", "runner", "barista", "cajero"];
const DOCE = Array.from({ length: 12 }, (_, i) =>
  turno(`m${i}`, POS[i % 6], `Local número ${i + 1}`, { pay_amount: String(18000 + i * 1500), urgent: i === 0, latitude: -34.585 - i * 0.003, longitude: -58.43 + (i % 4) * 0.004 }));

async function abrir(page: Page, ancho: number, alto: number, turnos: unknown[], ruta = "/buscar", theme: "light" | "dark" = "light") {
  await page.setViewportSize({ width: ancho, height: alto });
  await setTheme(page, theme);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  // Catch-all primero: Playwright resuelve la última ruta registrada.
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(WORKER)));
  await page.route("**/api/v1/shifts/feed*", (r) => r.fulfill(json(turnos)));
  await page.route("**/api/v1/workers/me/profile", (r) =>
    r.fulfill(json({ id: "p", city: "Palermo, CABA", latitude: -34.5875, longitude: -58.4257, skills: ["mozo"] })),
  );
  await page.goto(ruta);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}

const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;
const sinScrollLateral = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
/** Los botones ámbar visibles del contenido (la barra de arriba tiene el suyo). */
const ambarEnElContenido = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main button, main a")].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).backgroundImage.includes("rgb(246, 169, 42)");
    }).length
  );
/** El «Postularme» ámbar: de qué fila (por su `data-turno-id`). */
const filaAmbar = (page: Page) =>
  page.evaluate(() => {
    const b = [...document.querySelectorAll("main .fila-buscar-celda button")].find((e) => getComputedStyle(e).backgroundImage.includes("rgb(246, 169, 42)"));
    return b?.closest("[data-turno-id]")?.getAttribute("data-turno-id") ?? null;
  });

for (const ancho of [1440, 1920]) {
  test(`Buscar a ${ancho}: sin cielo, lista y mapa parejos, un solo ámbar, sin scroll de la página`, async ({ page }) => {
    await abrir(page, ancho, ancho === 1440 ? 900 : 1080, DOCE);
    await expect(page.getByTestId("buscar-card")).toHaveCount(12);

    const logo = await box(page, "header.barra-compu a");
    const titulo = await box(page, "main h1");
    expect(Math.abs(titulo.x - logo.x)).toBeLessThanOrEqual(1);
    expect(await page.locator(".cielo-compu").evaluate((el) => getComputedStyle(el).backgroundImage)).toBe("none");
    await expect(page.locator(".app-cielo > svg:visible")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Buscar turnos");
    // «N turnos cerca de <zona> · Estoy acá», debajo del título.
    const linea = page.locator(".ubicacion-compu");
    await expect(linea).toContainText("12 turnos cerca de Palermo, CABA");
    await expect(linea.getByRole("button", { name: "Estoy acá" })).toBeVisible();
    expect((await linea.boundingBox())!.y).toBeGreaterThan(titulo.y + titulo.height - 1);

    const lista = await box(page, ".buscar-tarjeta-compu");
    const mapa = await box(page, ".buscar-mapa");
    expect(Math.abs(lista.y - mapa.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(lista.height - mapa.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(mapa.x - (lista.x + lista.width) - 20)).toBeLessThanOrEqual(1);
    expect(Math.abs(lista.x - logo.x)).toBeLessThanOrEqual(1);
    expect(Math.abs((lista.width + 20) / (mapa.width + 20) - 0.5)).toBeLessThan(0.05);
    expect(lista.height).toBeGreaterThanOrEqual(560);
    if (ancho === 1440) {
      expect(await page.evaluate(() => document.documentElement.scrollHeight <= document.documentElement.clientHeight)).toBe(true);
    }
    // 12 turnos no entran: la lista scrollea adentro de su tarjeta.
    expect(await page.getByTestId("buscar-lista").evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    // El mapa llena su tarjeta, con las esquinas redondeadas y recortado.
    const estilo = await page.locator(".buscar-mapa").evaluate((el) => {
      const s = getComputedStyle(el);
      return { radio: parseFloat(s.borderTopLeftRadius), overflow: s.overflow };
    });
    expect(estilo.radio).toBeGreaterThanOrEqual(16);
    expect(estilo.overflow).toBe("hidden");

    // Los filtros de hoy: «Puesto», «Urgentes», «Mejores pagos»; y los de `/map`.
    await expect(page.getByLabel("Filtrar por puesto")).toBeVisible();
    for (const name of ["Urgentes", "Mejores pagos", "Hoy", "Mañana", "Fin de semana", "Paga más"]) {
      await expect(page.getByRole("button", { name }).or(page.getByRole("switch", { name })).first()).toBeVisible();
    }
    // Un solo relleno ámbar: «Postularme» del primero (nada resaltado todavía).
    expect(await ambarEnElContenido(page)).toBe(1);
    expect(await filaAmbar(page)).toBe("m0");
    await sinScrollLateral(page);
  });

  test(`Buscar a ${ancho}: un pin resalta su fila y el ámbar la sigue; el mouse sobre una fila resalta su pin`, async ({ page }) => {
    await abrir(page, ancho, ancho === 1440 ? 900 : 1080, TRES);
    await expect(page.getByTestId("buscar-card")).toHaveCount(3);
    const pines = page.getByRole("button", { name: /^Turno de / });
    await expect(pines).toHaveCount(3);

    // El mouse sobre la fila de «Cocinero/a»: su pin queda activo, su fila con el
    // borde de la marca y el ámbar pasa a esa fila (la cámara no se mueve).
    await page.locator("[data-turno-id=b3]").hover();
    await expect(page.locator("[data-turno-id=b3]")).toHaveAttribute("data-elegido", "");
    await expect(page.locator("[data-elegido]")).toHaveCount(1);
    await expect(pines.filter({ hasText: "32.000" })).toHaveAttribute("aria-pressed", "true");
    expect(await filaAmbar(page)).toBe("b3");
    expect(await ambarEnElContenido(page)).toBe(1);

    // Tocar el pin de «Mozo/a» ($28.000): su fila con el borde de la marca y el ámbar.
    await pines.filter({ hasText: "28.000" }).click();
    const mozo = page.locator("[data-turno-id=b2]");
    await expect(mozo).toHaveAttribute("data-elegido", "");
    await expect(page.locator("[data-elegido]")).toHaveCount(1);
    const borde = await mozo.evaluate((el) => getComputedStyle(el).borderTopColor);
    const base = await page.locator("[data-turno-id=b1]").evaluate((el) => getComputedStyle(el).borderTopColor);
    expect(borde).not.toBe(base);
    expect(await filaAmbar(page)).toBe("b2");
    expect(await ambarEnElContenido(page)).toBe(1);
  });

  test(`/map a ${ancho} termina en la misma pantalla que /buscar`, async ({ page }) => {
    await abrir(page, ancho, ancho === 1440 ? 900 : 1080, TRES, "/map");
    await page.waitForURL(/\/buscar$/);
    await expect(page.getByTestId("buscar-card")).toHaveCount(3);
    await expect(page.getByRole("heading", { level: 1, name: "Buscar turnos" })).toBeVisible();
    await expect(page.locator(".buscar-mapa")).toBeVisible();
    // «Atrás» no vuelve a /map (fue un reemplazo): el historial no lo guardó.
    expect(await page.evaluate(() => window.history.length)).toBeLessThanOrEqual(2);
  });
}

test("los chips de /map filtran lo cargado, «Estoy acá» está y el filtro sin resultados ofrece quitarlo", async ({ page }) => {
  // Reloj fijo en un jueves y turnos el viernes: con `isoEnDias(1)` este spec
  // fallaba los viernes, porque «mañana» ya era sábado y «Fin de semana» no
  // vaciaba la lista (pasó el 2026-12-11).
  await page.clock.setFixedTime(AHORA_JUEVES);
  const viernes = TRES.map((t) => ({ ...t, start_at: isoDesdeJueves(1, "21:00"), end_at: isoDesdeJueves(2, "02:00") }));
  await abrir(page, 1440, 900, viernes);
  await expect(page.getByTestId("buscar-card")).toHaveCount(3);
  await page.getByRole("button", { name: "Fin de semana", exact: true }).click();
  await expect(page.getByTestId("buscar-card")).toHaveCount(0);
  await expect(page.getByTestId("mapa-sin-filtro")).toContainText("Sin turnos con estos filtros");
  await expect(page.getByTestId("buscar-cuenta")).toHaveText("0 turnos");
  await page.getByRole("button", { name: "Quitar filtros" }).click();
  await expect(page.getByTestId("buscar-card")).toHaveCount(3);
  await expect(page.getByTestId("buscar-cuenta")).toHaveText("3 turnos");
  // «Urgentes» y el puesto de hoy siguen filtrando.
  await page.getByRole("switch", { name: "Urgentes" }).click();
  await expect(page.getByTestId("buscar-card")).toHaveCount(1);
  await page.getByRole("switch", { name: "Urgentes" }).click();
  await page.getByLabel("Filtrar por puesto").selectOption("mozo");
  await expect(page.getByTestId("buscar-card").first()).toBeVisible();
});

test("con un filtro que deja la lista vacía, «Quitar filtros» quita todos (chips, «Urgentes» y puesto) y vuelven los turnos", async ({ page }) => {
  await abrir(page, 1440, 900, TRES);
  await expect(page.getByTestId("buscar-card")).toHaveCount(3);
  await page.getByRole("switch", { name: "Urgentes" }).click();
  await page.getByRole("button", { name: "Hoy", exact: true }).click();
  await page.getByRole("button", { name: "Paga más", exact: true }).click();
  await expect(page.getByTestId("buscar-card")).toHaveCount(0);
  await expect(page.getByTestId("mapa-sin-filtro")).toContainText("Sin turnos con estos filtros");
  await page.getByRole("button", { name: "Quitar filtros" }).click();
  await expect(page.getByTestId("buscar-card")).toHaveCount(3);
  await expect(page.getByRole("switch", { name: "Urgentes" })).toHaveAttribute("aria-checked", "false");
  await expect(page.getByRole("button", { name: "Paga más", exact: true })).toHaveAttribute("aria-pressed", "false");
});

test("a 1023 px (tablet) /map con rol worker NO termina en /buscar", async ({ page }) => {
  await abrir(page, 1023, 800, TRES, "/map");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page).toHaveURL(/\/map$/);
  await expect(page.locator(".buscar-tarjeta-compu")).toHaveCount(0);
});

test("sin turnos y sin ubicación se dicen en su tarjeta, sin scroll de la página a 1280×720", async ({ page }) => {
  await abrir(page, 1280, 720, []);
  await expect(page.getByText("No hay turnos en este rubro")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= document.documentElement.clientHeight)).toBe(true);
  await sinScrollLateral(page);
});

test("a 390 siguen /buscar con el cielo y las teclas de rubro, y /map con el mapa y la hoja", async ({ page }) => {
  await abrir(page, 390, 844, TRES);
  await expect(page.getByTestId("buscar-card")).toHaveCount(3);
  await expect(page.getByTestId("buscar-rubros")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Cómo ver los turnos" })).toBeVisible();
  await expect(page.locator(".buscar-tarjeta-compu")).toHaveCount(0);
  await expect(page.locator(".fila-buscar-compu")).toHaveCount(0);
  await sinScrollLateral(page);

  await page.goto("/map");
  await expect(page).toHaveURL(/\/map$/);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(page.locator(".buscar-tarjeta-compu")).toHaveCount(0);
  await sinScrollLateral(page);
});

import { test, expect, type Page } from "@playwright/test";
import { deContrato } from "./contrato";
import { AHORA_JUEVES, blockExternalHosts, injectSession, isoDesdeJueves, mockEmptyNotifications, skipSplash } from "./mocks";

/**
 * ADR-0032, revisión del 2026-11-30 (Julieta, sobre cinco capturas a 1920 px:
 * «mal distribuidas, administrá mejor los espacios, que sea coherente»). Las
 * reglas R1–R6, medidas a 1440 y 1920 px en las pantallas del comercio:
 * el mismo título en Panel, Favoritos, Mi plan, Mi comercio y Publicar (R2);
 * los vacíos centrados en su área (R4); la franja de «Tu plan» con los bordes
 * de los planes (R3); el formulario de publicar pegado a la vista previa (R6);
 * y sin la vuelta «‹» en las secciones de la barra desde `md` (R5).
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const EMPLOYER = { id: "u-e", email: "e@oido.test", full_name: "Julieta Demo", role: "employer", status: "activo", is_active: true, is_verified: true };
const PERFIL = {
  id: "c1", user_id: "u-e", name: "Bar Lavalle", logo_url: null, category: "Bar", description: null, address: "Honduras 5200",
  city: "Palermo, CABA", latitude: -34.5875, longitude: -58.4257, capacity: null, opening_hours: null, rating: 4.7,
  events_published: 23, on_time_payment_rate: 0.96, payments_recorded: 18, late_cancellations: 0,
};
function shift(id: string, status: string, extra: Record<string, unknown> = {}) {
  return {
    id, company_id: "c1", position: "mozo", quantity: 1, start_at: isoDesdeJueves(1, "21:00"), end_at: isoDesdeJueves(2, "02:00"),
    pay_amount: "20000", currency: "ARS", tips: true, meal: false, dress_code: null, urgent: false, address: null, city: "Palermo, CABA",
    latitude: null, longitude: null, title: null, description: null, status,
    worker_profile_id: status === "publicado" ? null : "wp1", created_at: "2026-07-01T12:00:00-03:00", company_name: "Bar Lavalle", company_logo_url: null, ...extra,
  };
}
// Sólo turnos en el pasado: la semana vacía de la captura de Julieta.
const PASADO = [shift("p1", "pagado", { worker_name: "Camila Rojas", start_at: isoDesdeJueves(-10, "20:00"), end_at: isoDesdeJueves(-9, "01:00") })];

async function abrir(page: Page, ruta: string, ancho: number, o: { turnos?: unknown[]; favoritos?: unknown[] } = {}) {
  await page.setViewportSize({ width: ancho, height: 900 });
  await page.clock.setFixedTime(AHORA_JUEVES);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => r.fulfill(json(r.request().method() === "GET" ? [] : {})));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(EMPLOYER)));
  await page.route("**/api/v1/shifts/me", (r) => r.fulfill(json(o.turnos ?? PASADO)));
  await page.route("**/api/v1/favorites", (r) => r.fulfill(json(o.favoritos ?? [])));
  await page.route("**/api/v1/subscription", (r) => r.fulfill(json(deContrato("suscripcion_comercio"))));
  await page.route("**/api/v1/subscription/plans", (r) => r.fulfill(json(deContrato("planes"))));
  await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json(PERFIL)));
  await page.route("**/api/v1/reviews/received", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/identity/me", (r) => r.fulfill(json({ user_id: "u", assurance_level: "L0", identidad_verificada: false, claims: [] })));
  await page.goto(ruta);
}

const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;
const centro = (b: { x: number; width: number }) => b.x + b.width / 2;
const sinScrollLateral = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
/** El tamaño de letra del título de la pantalla (en el Panel, el del texto del `h1`). */
const tamañoTitulo = (page: Page) =>
  page.locator("main h1").first().evaluate((h) => {
    const texto = h.querySelector(".panel-titulo-compu") ?? h;
    return getComputedStyle(texto).fontSize;
  });

for (const ancho of [1440, 1920]) {
  test(`R2 a ${ancho}: los títulos en tiza miden lo mismo (Favoritos, Mi plan) y el nombre del comercio, su medida`, async ({ page }) => {
    const tamaños: Record<string, string> = {};
    // ADR-0033 (2026-12-01): el Panel ya va en tarjetas, con el título de la
    // compu (38 px, `.encabezado-compu`; lo mide `compu-tarjetas-panel.spec.ts`).
    // Las demás siguen con el de ADR-0032 hasta que migren (Publicar ya migró:
    // 38 px, lo mide `compu-tarjetas-publicar.spec.ts`).
    for (const [nombre, ruta, listo] of [
      ["Favoritos", "/favorites", "favoritos-vacio"],
      ["Mi plan", "/subscription", "planes-grilla"],
      ["Mi comercio", "/profile", null],
    ] as const) {
      await abrir(page, ruta, ancho);
      if (listo) await expect(page.getByTestId(listo)).toBeVisible();
      else await expect(page.getByRole("heading", { level: 1, name: "Bar Lavalle" })).toBeVisible();
      tamaños[nombre] = await tamañoTitulo(page);
    }
    // ADR-0033 (2026-12-05): Mi plan ya va en tarjetas, con el título de la
    // compu (38 px, `.encabezado-compu-titulo`; lo mide
    // `compu-tarjetas-miplan.spec.ts`). ADR-0033 (2026-12-06): Mi comercio
    // también (38 px; lo mide `compu-tarjetas-comercio.spec.ts`). Favoritos
    // sigue en 32.
    // ADR-0039 (2026-12-14): con «Pase» los títulos cortos de pantalla van en
    // tiza a 54 px, todos iguales; el nombre del comercio no es un título corto
    // y sigue en Archivo a 38 px (`.titulo-nombre`).
    expect(tamaños, JSON.stringify(tamaños)).toEqual({ Favoritos: "54px", "Mi plan": "54px", "Mi comercio": "38px" });
    // La letra acompaña la medida: tiza en los títulos, Archivo en el nombre.
    for (const [ruta, listo, tiza] of [
      ["/favorites", "favoritos-vacio", true],
      ["/subscription", "planes-grilla", true],
      ["/profile", null, false],
    ] as const) {
      await abrir(page, ruta, ancho);
      if (listo) await expect(page.getByTestId(listo)).toBeVisible();
      else await expect(page.getByRole("heading", { level: 1, name: "Bar Lavalle" })).toBeVisible();
      const letra = await page.locator("main h1").first().evaluate((h) => {
        const c = getComputedStyle(h);
        return { mayus: c.textTransform, peso: c.fontWeight };
      });
      expect(letra, ruta).toEqual(tiza ? { mayus: "uppercase", peso: "400" } : { mayus: "none", peso: "800" });
    }
  });

  // ADR-0033 (2026-12-01): sin turnos por delante, la protagonista es el vacío
  // compuesto (el dibujo al lado de la frase, con el último turno), en las 8
  // columnas; la lista de la semana, vacía, no repite «Publicar turno» (está en el
  // encabezado) ni ofrece «Ver el próximo turno» (no hay).
  test(`R1 + R4 a ${ancho}: Panel con la semana vacía, la protagonista es el vacío compuesto con el último turno`, async ({ page }) => {
    await abrir(page, "/shifts", ancho);
    const prota = page.getByTestId("panel-protagonista");
    await expect(prota).toContainText("Nada en esta semana");
    await expect(page.getByTestId("protagonista-frase")).toContainText("Tu último turno fue");
    await expect(prota.getByRole("button", { name: "Ver el último turno" })).toBeVisible();
    const area = await box(page, '[data-testid="panel-protagonista"]');
    const dibujo = await box(page, '[data-testid="panel-protagonista"] > svg');
    expect(dibujo.width).toBeGreaterThanOrEqual(96);
    expect(dibujo.width).toBeLessThanOrEqual(120);
    // Centrado en alto: el mismo aire arriba y abajo del dibujo (±24 px).
    expect(Math.abs(dibujo.y - area.y - (area.y + area.height - dibujo.y - dibujo.height))).toBeLessThanOrEqual(24);
    await expect(page.getByTestId("dia-vacio")).toContainText("Nada en esta semana");
    await expect(page.getByTestId("dia-vacio-acciones")).toHaveCount(0);
    await expect(page.getByTestId("panel-cielo")).toHaveCount(0);
    await sinScrollLateral(page);
  });

  test(`R4 a ${ancho}: Panel con turnos más adelante, «Ver el próximo turno» lleva a su semana aunque esté a tres`, async ({ page }) => {
    // El más cercano es el de dentro de 3 semanas (el otro, a 5, busca personal y va primero en «Más adelante»).
    await abrir(page, "/shifts", ancho, {
      turnos: [
        shift("f2", "publicado", { start_at: isoDesdeJueves(35, "20:00"), end_at: isoDesdeJueves(36, "01:00") }),
        shift("f1", "confirmado", { start_at: isoDesdeJueves(21, "20:00"), end_at: isoDesdeJueves(22, "01:00") }),
      ],
    });
    // Con «Más adelante» abajo, la semana vacía es una línea (2027-01-01).
    await expect(page.getByTestId("dia-vacio")).toContainText("Esta semana no hay turnos");
    await page.getByTestId("dia-vacio-acciones").getByRole("button", { name: "Ver el próximo turno" }).click();
    await expect(page.getByTestId("semana-tira")).toContainText("7 – 13 dic");
    await expect(page.getByTestId("dia-vacio")).toHaveCount(0);
    await expect(page.getByTestId("shift-card")).toHaveCount(1);
  });

  test(`R4 + R5 a ${ancho}: Favoritos vacío, centrado en la hoja con «Buscar personal», y sin la vuelta`, async ({ page }) => {
    await abrir(page, "/favorites", ancho);
    const vacio = page.getByTestId("favoritos-vacio");
    await expect(vacio).toContainText("Tu gente de confianza va acá");
    const hoja = await box(page, ".hoja");
    const titulo = await box(page, '[data-testid="favoritos-vacio"] h2');
    expect(Math.abs(centro(titulo) - centro(hoja))).toBeLessThanOrEqual(24);
    const v = await box(page, '[data-testid="favoritos-vacio"]');
    expect(titulo.y - v.y).toBeGreaterThanOrEqual(48);
    await expect(vacio.getByRole("link", { name: "Buscar personal" })).toHaveAttribute("href", "/search");
    // La frase, en ancho de lectura: dos renglones, no cuatro.
    const frase = await box(page, '[data-testid="favoritos-vacio"] h2 + p');
    expect(frase.height).toBeLessThan(60);
    await expect(page.locator(".app-cielo").getByRole("link", { name: "Volver al perfil" })).toBeHidden();
    await sinScrollLateral(page);
  });

  test(`R3 + R5 a ${ancho}: Mi plan, la franja «Tu plan» y los tres planes comparten los bordes`, async ({ page }) => {
    await abrir(page, "/subscription", ancho);
    await expect(page.getByTestId("planes-grilla")).toBeVisible();
    // ADR-0033 (2026-12-05): la franja de «Tu plan» ya no es una sola tarjeta a
    // todo el ancho sino dos en la grilla de 12 («Tu plan», 8 columnas, y «Este
    // mes», 4): la primera empieza donde el primer plan y termina donde el
    // segundo; la segunda termina donde el tercero.
    const tarjetasFila = page.getByTestId("plan-franja").locator(":scope > *");
    await expect(tarjetasFila).toHaveCount(2);
    const franja = (await tarjetasFila.first().boundingBox())!;
    const este = (await tarjetasFila.last().boundingBox())!;
    const planes = page.getByTestId("planes-grilla").locator(":scope > *");
    await expect(planes).toHaveCount(3);
    const primero = (await planes.first().boundingBox())!;
    const segundo = (await planes.nth(1).boundingBox())!;
    const ultimo = (await planes.last().boundingBox())!;
    expect(Math.abs(franja.x - primero.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(franja.x + franja.width - (segundo.x + segundo.width))).toBeLessThanOrEqual(1);
    expect(Math.abs(este.x + este.width - (ultimo.x + ultimo.width))).toBeLessThanOrEqual(1);
    // Los tres de 4 columnas: el mismo ancho.
    const anchos = await planes.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
    expect(Math.max(...anchos) - Math.min(...anchos)).toBeLessThanOrEqual(1);
    // El estado («Activo») a la altura del «Tu plan» de la cabeza, a la derecha de la tarjeta.
    const activo = await box(page, '[data-testid="plan-franja"] >> text=Activo');
    const cabeza = await box(page, '[data-testid="plan-franja"] .tarjeta-compu-titulo');
    expect(activo.x).toBeGreaterThan(franja.x + (franja.width * 2) / 3 - 24);
    expect(Math.abs(activo.y - cabeza.y)).toBeLessThan(40);
    await expect(page.locator(".app-cielo").getByRole("link", { name: "Volver al perfil" })).toBeHidden();
    await sinScrollLateral(page);
  });

  test(`R3 a ${ancho}: Mi comercio en 8 + 4, «A cargo» en una tarjeta debajo de los accesos`, async ({ page }) => {
    await abrir(page, "/profile", ancho);
    await expect(page.getByRole("heading", { level: 1, name: "Bar Lavalle" })).toBeVisible();
    // ADR-0033 (2026-12-06): los accesos son una `.tarjeta-compu` (`.tarjeta-compu-filas`)
    // y «A cargo» otra, debajo; la verificación es su propia tarjeta. Mismas
    // aserciones (misma x y ancho, debajo, con sombra, la verificación a la
    // izquierda) con los selectores nuevos.
    const accesos = await box(page, ".tarjeta-compu-filas");
    const aCargo = page.locator(".tarjeta-compu", { hasText: "A cargo" }).last();
    await expect(aCargo).toContainText("A cargo");
    const c = (await aCargo.boundingBox())!;
    expect(Math.abs(c.x - accesos.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(c.width - accesos.width)).toBeLessThanOrEqual(1);
    expect(c.y).toBeGreaterThan(accesos.y + accesos.height);
    expect(await aCargo.evaluate((e) => getComputedStyle(e).boxShadow)).not.toBe("none");
    // La verificación, a la izquierda de los accesos.
    const verif = await box(page, '[aria-label="Verificación del comercio"]');
    expect(verif.x + verif.width).toBeLessThanOrEqual(accesos.x);
    await sinScrollLateral(page);
  });

  // ADR-0033 (2026-12-01): Publicar ya va en tarjetas (8 + 4 columnas, 20 px entre
  // las dos); el costado es una tarjeta con fondo, borde y radio propios (antes un
  // contenedor transparente que dejaba lugar a la sombra). Lo mide en detalle
  // `compu-tarjetas-publicar.spec.ts`.
  for (const ruta of ["/shifts/new", "/shifts/new-event"]) {
    test(`R6 a ${ancho}: ${ruta}, el formulario en sus 8 columnas y el costado al lado, sin hueco`, async ({ page }) => {
      await abrir(page, ruta, ancho);
      const form = await box(page, '[data-testid="publicar-formulario"]');
      const lado = await box(page, '[data-testid="publicar-costado"]');
      const hueco = lado.x - (form.x + form.width);
      expect(hueco).toBeGreaterThan(0);
      expect(hueco).toBeLessThanOrEqual(40);
      // El costado es una tarjeta: fondo propio y radio de 16 px (ADR-0039).
      const estilo = await page.getByTestId("publicar-costado").evaluate((e) => {
        const c = getComputedStyle(e);
        return [c.backgroundColor, c.borderTopLeftRadius];
      });
      expect(estilo[0]).not.toBe("rgba(0, 0, 0, 0)");
      expect(estilo[1]).toBe("16px");
      await sinScrollLateral(page);
    });
  }
}

test("R5 en el celular: Favoritos y Mi plan conservan la vuelta «‹»", async ({ page }) => {
  for (const ruta of ["/favorites", "/subscription"]) {
    await abrir(page, ruta, 390);
    await expect(page.locator(".app-cielo").getByRole("link", { name: "Volver al perfil" })).toBeVisible();
  }
});

test("R5 en tablet (768): Favoritos y Mi plan sin la vuelta", async ({ page }) => {
  for (const ruta of ["/favorites", "/subscription"]) {
    await abrir(page, ruta, 768);
    await expect(page.locator("main h1")).toBeVisible();
    await expect(page.locator(".app-cielo").getByRole("link", { name: "Volver al perfil" })).toBeHidden();
  }
});

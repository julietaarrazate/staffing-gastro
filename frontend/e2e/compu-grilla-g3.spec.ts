import { test, expect, type Page } from "@playwright/test";
import sharp from "sharp";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";
import { deContrato } from "./contrato";

/**
 * ADR-0032, tanda 2, grupo 3: Inicio de quien trabaja, perfiles propios y
 * fichas públicas. A 1024, 1440 y 1920 px: el cielo va de borde a borde (x = 0),
 * la hoja se alinea con el logo de la barra (margen de la grilla), las columnas
 * son las diseñadas y la página no corre de costado. El reloj está fijado: hoy
 * es el sábado 21/11/2026 a las 12:00 en Argentina.
 */
const AHORA = new Date("2026-11-21T12:00:00-03:00");
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const en = (min: number) => new Date(AHORA.getTime() + min * 60_000).toISOString();
const turno = (id: string, min: number, extra: Record<string, unknown> = {}) => ({
  id, company_id: "c1", position: "mozo", quantity: 1, start_at: en(min), end_at: en(min + 300), pay_amount: "42000", currency: "ARS", tips: true, meal: false,
  dress_code: null, urgent: false, address: "Thames 1234", city: "Palermo", latitude: -34.5875, longitude: -58.4257, title: null, description: null, status: "publicado",
  worker_profile_id: null, created_at: en(-1000), company_name: `Local ${id}`, company_logo_url: null, company_verified: false, ...extra,
});
const FEED = ["a", "b", "c", "d", "e", "f"].map((id, i) => turno(id, 60 * (i + 1) * (i < 2 ? 1 : 8)));
const RESENAS = [{ id: "r1", shift_id: "s1", reviewer_user_id: "x", reviewee_user_id: "u-9", rating: 5, comment: "Impecable.", created_at: "2026-11-10T12:00:00-03:00" }];
const MARGEN: Record<number, number> = { 1024: 32, 1440: 48, 1920: 64 };
const SEPARACION: Record<number, number> = { 1024: 24, 1440: 32, 1920: 32 };

async function preparar(page: Page, rol: "worker" | "employer", ancho = 1440, tema: "light" | "dark" = "light") {
  await page.clock.install({ time: AHORA });
  await page.setViewportSize({ width: ancho, height: 900 });
  await setTheme(page, tema);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/identity/me", (r) => r.fulfill(json({ user_id: "u", assurance_level: "L0", identidad_verificada: false, claims: [] })));
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(deContrato(rol === "worker" ? "auth_me_worker" : "auth_me_employer", {}))));
}
const sinCorrerseDeCostado = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const caja = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;

async function cieloYHoja(page: Page, ancho = 1440) {
  const cielo = await caja(page, ".app-cielo:visible");
  const hoja = await caja(page, ".hoja:visible");
  const margen = MARGEN[ancho];
  expect(cielo.x).toBe(0);
  expect(cielo.width).toBe(ancho);
  expect(hoja.x).toBe(margen);
  expect(hoja.width).toBe(ancho - 2 * margen);
  expect(await sinCorrerseDeCostado(page)).toBe(true);
  return { cielo, hoja };
}
/** El ancho de 4 columnas del costado y dónde termina el contenido de la hoja. */
function costado(ancho: number, hoja: { x: number; width: number }) {
  const gap = SEPARACION[ancho];
  const util = hoja.width - 48;
  const col = (util - 11 * gap) / 12;
  return { ancho: 4 * col + 3 * gap, borde: Math.round(hoja.x + hoja.width - 24), col, gap };
}

const luminancia = ([r, g, b]: number[]) => {
  const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const contraste = (a: number[], b: number[]) => {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const rgb = (css: string) => (css.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);

/** El peor contraste entre el color de la letra y los píxeles de fondo de una caja (la letra se oculta para medir el fondo). */
async function contrasteSobreFondo(page: Page, sel: string) {
  const el = page.locator(sel).first();
  const letra = await el.evaluate((n) => getComputedStyle(n).color);
  await page.addStyleTag({ content: `${sel}, ${sel} * { color: transparent !important; text-shadow: none !important; } ${sel} svg, ${sel} .tecla-blanca { visibility: hidden !important; }` });
  const { data, info } = await sharp(await el.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let peor = Infinity;
  // Sin los 16 px de las esquinas redondas, que dejan ver lo de afuera de la caja.
  for (let y = 16; y < info.height - 16; y += 3) {
    for (let x = 16; x < info.width - 16; x += 3) {
      const i = (y * info.width + x) * 3;
      peor = Math.min(peor, contraste(rgb(letra), [data[i], data[i + 1], data[i + 2]]));
    }
  }
  return peor;
}

type EstadoTurno = "mas-tarde" | "por-empezar" | "en-curso" | "empezo";
const MIO: Record<EstadoTurno, Record<string, unknown>> = {
  "mas-tarde": turno("m1", 240, { status: "asignado", company_name: "Bodegón Lucio" }),
  "por-empezar": turno("m1", 30, { status: "asignado", company_name: "Bodegón Lucio" }),
  "en-curso": turno("m1", -60, { status: "check_in", company_name: "Bodegón Lucio" }),
  empezo: turno("m1", -30, { status: "asignado", company_name: "Bodegón Lucio" }),
};
async function inicio(page: Page, ancho: number, mio: Record<string, unknown> | null, tema: "light" | "dark" = "light") {
  await preparar(page, "worker", ancho, tema);
  await page.route("**/api/v1/shifts/feed**", (r) => r.fulfill(json(FEED)));
  await page.route("**/api/v1/applications/mine**", (r) =>
    r.fulfill(json(mio ? [{ id: "a1", status: "aceptada", shift_id: "m1", worker_profile_id: "wp", created_at: en(-500), shift: mio }] : []))
  );
  await page.route("**/api/v1/workers/me/profile", (r) => r.fulfill(json(deContrato("perfil_trabajador", { skills: ["mozo"], latitude: -34.5875, longitude: -58.4257 }))));
  await page.goto("/feed");
  await expect(page.getByTestId("feed-grid-card").first()).toBeVisible();
}

for (const tema of ["light", "dark"] as const) {
  test(`Inicio a 1440 (${tema}): sin cielo, protagonista de 8 + 4 columnas con el turno de hoy, y grilla de 4 tarjetas`, async ({ page }) => {
    await inicio(page, 1440, MIO["mas-tarde"], tema);
    await expect(page.getByTestId("inicio-proximo")).toBeVisible();
    // ADR-0033 (2026-12-08): el Inicio de quien trabaja va en tarjetas sobre el lienzo, sin cielo ni
    // hoja (el detalle, en `compu-tarjetas-inicio.spec.ts`). Se mide lo mismo con la otra cáscara:
    // con el turno de hoy la columna de la derecha ocupa 4 de las 12 y termina en el margen de la barra.
    await expect(page.locator(".app-cielo")).toHaveCount(0);
    await expect(page.locator(".hoja")).toHaveCount(0);
    expect(await sinCorrerseDeCostado(page)).toBe(true);
    const proximo = page.getByTestId("inicio-proximo");
    await expect(proximo).toContainText("Tu turno de hoy");
    await expect(proximo).toContainText("Bodegón Lucio");
    await expect(proximo.getByRole("link", { name: "Mensaje" })).toHaveAttribute("href", "/chats/m1");
    const pb = (await proximo.boundingBox())!;
    const columna = ((1344 - 11 * 20) / 12) * 4 + 3 * 20;
    expect(Math.abs(pb.width - columna)).toBeLessThan(2);
    expect(Math.round(pb.x + pb.width)).toBe(1440 - MARGEN[1440]);
    // Cuatro tarjetas por fila; las de una misma fila miden lo mismo y ninguna pasa de 420 px.
    const tarjetas = page.getByTestId("feed-grid-card");
    await expect(tarjetas).toHaveCount(6);
    const xs = new Set<number>();
    const altos: Record<number, number[]> = {};
    for (let i = 0; i < 6; i++) {
      const b = (await tarjetas.nth(i).boundingBox())!;
      xs.add(Math.round(b.x));
      (altos[Math.round(b.y)] ??= []).push(Math.round(b.height));
      expect(b.height).toBeLessThanOrEqual(420);
      expect(b.width).toBeGreaterThanOrEqual(296);
    }
    expect(xs.size).toBe(4);
    for (const fila of Object.values(altos)) expect(new Set(fila).size).toBe(1);
    // Las dos teclas que no son «Postularme» siguen en la tarjeta.
    await expect(tarjetas.first().getByRole("button", { name: "Cómo llegar" })).toBeVisible();
    await expect(tarjetas.first().getByRole("button", { name: "Compartir" })).toBeVisible();
  });
}

test("Inicio a 1024: tres tarjetas por fila y sin la tarjeta «Tu turno de hoy» sin turno", async ({ page }) => {
  await inicio(page, 1024, null);
  await expect(page.getByTestId("feed-grid-card")).toHaveCount(6);
  await expect(page.getByTestId("inicio-proximo")).toHaveCount(0);
  const xs = new Set<number>();
  for (let i = 0; i < 6; i++) xs.add(Math.round((await page.getByTestId("feed-grid-card").nth(i).boundingBox())!.x));
  expect(xs.size).toBe(3);
  // ADR-0033: sin cielo ni hoja.
  await expect(page.locator(".app-cielo")).toHaveCount(0);
  expect(await sinCorrerseDeCostado(page)).toBe(true);
});

test("Inicio a 1024: «Postularme» queda en una línea y ningún botón de la fila de la tarjeta mide menos de 40 px", async ({ page }) => {
  await inicio(page, 1024, null);
  const tarjeta = page.getByTestId("feed-grid-card").first();
  const botones = tarjeta.locator("button:visible");
  expect(await botones.count()).toBeGreaterThanOrEqual(4);
  for (const nombre of ["No, gracias", "Cómo llegar", "Compartir", "Postularme"]) {
    const b = (await tarjeta.getByRole("button", { name: nombre }).boundingBox())!;
    // ADR-0033: las teclas y «Postularme» son de 40 px (como los botones chicos de la compu), no de 44.
    expect(b.width, nombre).toBeGreaterThanOrEqual(40);
    expect(b.height, nombre).toBeGreaterThanOrEqual(40);
  }
  const post = tarjeta.getByRole("button", { name: "Postularme" });
  const medidas = await post.evaluate((el) => ({ cortado: el.scrollWidth > el.clientWidth, alto: el.getBoundingClientRect().height, linea: parseFloat(getComputedStyle(el).lineHeight) }));
  expect(medidas.cortado).toBe(false);
  expect(medidas.alto).toBeLessThan(medidas.linea * 2 + 16);
});

test("Inicio a 1920: cinco tarjetas por fila", async ({ page }) => {
  await inicio(page, 1920, null);
  const xs = new Set<number>();
  for (let i = 0; i < 6; i++) xs.add(Math.round((await page.getByTestId("feed-grid-card").nth(i).boundingBox())!.x));
  expect(xs.size).toBe(5);
  await expect(page.locator(".app-cielo")).toHaveCount(0);
  expect(await sinCorrerseDeCostado(page)).toBe(true);
});

test.describe("«Tu turno de hoy» dice la verdad según el estado", () => {
  const ROTULO: Record<EstadoTurno, string> = {
    "mas-tarde": "Tu turno de hoy",
    "por-empezar": "Tu turno de hoy",
    "en-curso": "Tu turno de hoy · En curso",
    empezo: "Tu turno de hoy · Ya empezó",
  };
  for (const estado of ["mas-tarde", "por-empezar", "en-curso", "empezo"] as const) {
    test(`${estado}: el rótulo es «${ROTULO[estado]}»`, async ({ page }) => {
      await inicio(page, 1440, MIO[estado]);
      await expect(page.getByTestId("inicio-proximo").getByText(ROTULO[estado], { exact: true })).toBeVisible();
    });
  }
  const NEGATIVOS: Array<[string, Record<string, unknown>]> = [
    ["un turno que ya terminó", turno("m1", -400, { status: "asignado" })],
    ["un turno cancelado", turno("m1", 240, { status: "cancelado" })],
    ["un turno de otro día", turno("m1", 60 * 48, { status: "asignado" })],
    ["un turno que todavía no se asignó", turno("m1", 240, { status: "publicado" })],
  ];
  for (const [nombre, mio] of NEGATIVOS) {
    test(`con ${nombre} la tarjeta no aparece`, async ({ page }) => {
      await inicio(page, 1440, mio);
      await expect(page.getByTestId("inicio-proximo")).toHaveCount(0);
    });
  }
});

for (const tema of ["light", "dark"] as const) {
  // ADR-0033: en la compu ya no hay cielo hondo; «Tu turno de hoy» es una tarjeta blanca (de noche, la tarjeta
  // noche) con las teclas de la familia. Se mide que se lean (contraste ≥ 4,5) y que el foco se vea.
  test(`Con el turno en curso (${tema}) la tarjeta «Tu turno de hoy» y sus teclas se leen (contraste ≥ 4,5)`, async ({ page }) => {
    await inicio(page, 1440, MIO["en-curso"], tema);
    await expect(page.getByTestId("inicio-cielo")).toHaveAttribute("data-estado", "hoy-en-curso");
    const proximo = page.getByTestId("inicio-proximo");
    await expect(proximo).toBeVisible();
    for (const nombre of ["Cómo llegar", "Mensaje"]) {
      const tecla = proximo.getByRole("link", { name: nombre });
      const [fondo, letra] = await tecla.evaluate((n) => [getComputedStyle(n).backgroundColor, getComputedStyle(n).color]);
      expect(contraste(rgb(letra), rgb(fondo))).toBeGreaterThanOrEqual(4.5);
    }
    expect(await contrasteSobreFondo(page, '[data-testid="inicio-proximo"]')).toBeGreaterThanOrEqual(4.5);
  });
}

test("Con el turno de hoy (claro) la letra de la tarjeta se lee (contraste ≥ 4,5)", async ({ page }) => {
  await inicio(page, 1440, MIO["mas-tarde"]);
  await expect(page.getByTestId("inicio-proximo")).toBeVisible();
  expect(await contrasteSobreFondo(page, '[data-testid="inicio-proximo"]')).toBeGreaterThanOrEqual(4.5);
});

for (const ancho of [1024, 1440, 1920]) {
  test(`Perfil de quien trabaja a ${ancho}: hoja de 8 + 4 columnas`, async ({ page }) => {
    await preparar(page, "worker", ancho);
    await page.route("**/api/v1/workers/me/profile", (r) => r.fulfill(json(deContrato("perfil_trabajador", { events_completed: 12, rating: 4.6 }))));
    await page.route("**/api/v1/reviews/received", (r) => r.fulfill(json(RESENAS)));
    await page.goto("/profile");
    await expect(page.getByRole("main").getByRole("link", { name: "Ajustes" })).toBeVisible();
    // ADR-0033 (2026-12-08): Mi perfil de quien trabaja ya va en tarjetas sobre el
    // lienzo, sin cielo ni hoja. Lo que se mide es lo mismo con otra cáscara: la
    // tarjeta de los accesos ocupa las 4 columnas de la derecha de la grilla de 12
    // y termina en el margen de la barra (el detalle, en `compu-tarjetas-ficha-perfil.spec.ts`).
    const margen = MARGEN[ancho];
    const gap = 20; // ADR-0033: 20 px entre tarjetas
    const col = (ancho - 2 * margen - 11 * gap) / 12;
    const accesos = (await page.locator(".tarjeta-compu-filas").boundingBox())!;
    expect(Math.round(accesos.x + accesos.width)).toBe(ancho - margen);
    expect(Math.abs(accesos.width - (4 * col + 3 * gap))).toBeLessThan(2);
    expect(await sinCorrerseDeCostado(page)).toBe(true);
  });

  test(`Perfil del comercio a ${ancho}: hoja de 8 + 4 columnas`, async ({ page }) => {
    await preparar(page, "employer", ancho);
    await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json(deContrato("perfil_comercio", { name: "Bar Lavalle" }))));
    await page.goto("/profile");
    await expect(page.getByRole("main").getByRole("link", { name: "Mi plan" })).toBeVisible();
    // ADR-0033 (2026-12-06): Mi comercio ya va en tarjetas sobre el lienzo, sin
    // cielo ni hoja. Lo que se mide es lo mismo con otra cáscara: la tarjeta de
    // los accesos ocupa las 4 columnas de la derecha de la grilla de 12 y termina
    // en el margen de la barra (el detalle, en `compu-tarjetas-comercio.spec.ts`).
    const margen = MARGEN[ancho];
    const gap = 20; // ADR-0033: 20 px entre tarjetas (las demás pantallas, SEPARACION)
    const col = (ancho - 2 * margen - 11 * gap) / 12;
    const accesos = (await page.locator(".tarjeta-compu-filas").boundingBox())!;
    expect(Math.round(accesos.x + accesos.width)).toBe(ancho - margen);
    expect(Math.abs(accesos.width - (4 * col + 3 * gap))).toBeLessThan(2);
    expect(await sinCorrerseDeCostado(page)).toBe(true);
  });

  const COMERCIO = (extra: Record<string, unknown> = {}) => ({ id: "c-1", user_id: "u", owner_full_name: null, name: "Bar Lavalle", logo_url: null, cover_photo_url: null, category: "bar", description: "Bar de barrio con música en vivo los jueves, con cocina abierta hasta la madrugada y una carta que cambia cada temporada.", address: "Lavalle 1234", city: "Palermo", latitude: -34.6, longitude: -58.43, capacity: 80, opening_hours: "18 a 2", rating: 4.7, events_published: 23, on_time_payment_rate: 0.96, payments_recorded: 18, late_cancellations: 0, ...extra });
  test(`Ficha de un comercio a ${ancho}: datos en 8 columnas y el mapa en 4`, async ({ page }) => {
    await preparar(page, "worker", ancho);
    await page.route("**/api/v1/companies/c-1", (r) => r.fulfill(json(COMERCIO())));
    await page.goto("/companies/c-1");
    await expect(page.getByRole("heading", { level: 1, name: "Bar Lavalle" })).toBeVisible();
    const { hoja } = await cieloYHoja(page, ancho);
    const lado = costado(ancho, hoja);
    const mapa = (await page.getByRole("button", { name: "Cómo llegar" }).boundingBox())!;
    expect(Math.round(mapa.x + mapa.width)).toBe(lado.borde);
    expect(Math.abs(mapa.width - lado.ancho)).toBeLessThan(2);
    // El texto no pasa de ~68 caracteres por renglón.
    expect((await page.getByText(/Bar de barrio con música/).boundingBox())!.width).toBeLessThanOrEqual(700);
  });

  test(`Ficha de un comercio sin ubicación a ${ancho}: lo principal toma todo el ancho de la hoja`, async ({ page }) => {
    await preparar(page, "worker", ancho);
    await page.route("**/api/v1/companies/c-1", (r) => r.fulfill(json(COMERCIO({ latitude: null, longitude: null }))));
    await page.goto("/companies/c-1");
    await expect(page.getByRole("heading", { level: 1, name: "Bar Lavalle" })).toBeVisible();
    const { hoja } = await cieloYHoja(page, ancho);
    await expect(page.getByRole("button", { name: "Cómo llegar" })).toHaveCount(0);
    const datos = (await page.getByText("Capacidad").locator("xpath=ancestor::dl[1]").boundingBox())!;
    expect(Math.round(datos.x + datos.width)).toBe(Math.round(hoja.x + hoja.width - 24));
  });

  test(`Ficha de una persona a ${ancho}: lo principal en 8 columnas y las reseñas en 4`, async ({ page }) => {
    await preparar(page, "employer", ancho);
    await page.route("**/api/v1/workers/wp-1", (r) =>
      r.fulfill(json({ id: "wp-1", user_id: "u-9", full_name: "Vera Mozo", photo_url: null, birth_date: null, age: 29, city: "Palermo", bio: "Seis años en salón y barra.", latitude: null, longitude: null, skills: ["mozo"], years_experience: 6, languages: [], certifications: [], cv_url: null, cv_filename: null, cv_kind: null, is_available: true, rating: 4.6, events_completed: 12, punctuality_rate: 0.95, cancellations: 0, no_shows: 0, badges: [], level: "plata", identidad_verificada: false }))
    );
    await page.route("**/api/v1/reviews/worker/**", (r) => r.fulfill(json(RESENAS)));
    await page.goto("/workers/wp-1");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Vera");
    // ADR-0033 (2026-12-08): la ficha pública va en tarjetas sobre el lienzo, sin
    // cielo ni hoja: «Reseñas» ocupa las 4 columnas de la derecha de la grilla de
    // 12 y termina en el margen de la barra (el detalle, en `compu-tarjetas-ficha-perfil.spec.ts`).
    const margen = MARGEN[ancho];
    const gap = 20;
    const col = (ancho - 2 * margen - 11 * gap) / 12;
    const resenas = (await page.locator('section[aria-labelledby="resenas"]').boundingBox())!;
    expect(Math.round(resenas.x + resenas.width)).toBe(ancho - margen);
    expect(Math.abs(resenas.width - (4 * col + 3 * gap))).toBeLessThan(2);
    expect(await sinCorrerseDeCostado(page)).toBe(true);
  });
}

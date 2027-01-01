import { test, expect, type Locator, type Page } from "@playwright/test";
import {
  blockExternalHosts,
  injectSession,
  mockEmptyNotifications,
  setTheme,
  skipSplash,
} from "./mocks";
import { deContrato } from "./contrato";

/**
 * «Quién está activo ahora» (dentro de «Turnos en vivo») y «Personas» con el
 * color por sector, lo que hay que mirar primero y la última actividad
 * (pedido de Abril, 2026-12-29).
 */

const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();

const PERSONAS_AHORA = [
  { user_id: "w-lucia", full_name: "Lucía Méndez", skills: ["bartender"], zone: "Palermo", available_until: "2026-12-29T20:40:00-03:00", identity_verified: true },
  { user_id: "w-tomas", full_name: "Tomás Ríos", skills: ["mozo", "runner"], zone: "Villa Crespo", available_until: "2026-12-29T20:15:00-03:00", identity_verified: true },
  { user_id: "w-camila", full_name: "Camila Acosta", skills: ["bartender", "barista"], zone: "Palermo", available_until: "2026-12-29T19:30:00-03:00", identity_verified: true },
  { user_id: "w-julian", full_name: "Julián Paz", skills: ["bachero"], zone: "Almagro", available_until: "2026-12-29T20:55:00-03:00", identity_verified: false },
];

function turno(id: string, extra: Record<string, unknown>) {
  return {
    id, title: "Barra", position: "bartender", status: "publicado",
    start_at: "2026-12-29T20:00:00-03:00", end_at: "2026-12-30T00:00:00-03:00",
    city: "Palermo", company_name: "Bodegón Pepe", company_user_id: "u-pepe", urgent: false,
    notified_count: 12, published_at: hace(0), minutes_open: 25, applications: 1, ...extra,
  };
}

const TABLERO = {
  generated_at: "2026-12-29T19:02:00-03:00",
  total: 3, urgent: 0, nobody_near: 0, no_shows: 0,
  available_now: PERSONAS_AHORA,
  shifts: [
    turno("s1", {
      nearby_available: [
        { user_id: "w-lucia", distance_km: 0.6, same_position: true },
        { user_id: "w-camila", distance_km: 1.4, same_position: true },
        { user_id: "w-tomas", distance_km: 2.1, same_position: false },
      ],
    }),
    turno("s2", { title: "Salón", position: "mozo", company_name: "La Esquina", nearby_available: [] }),
    turno("s3", { title: "Cocina", position: "cocinero", company_name: "El Ceibo", nearby_available: null }),
  ],
};

const persona = (id: string, extra: Record<string, unknown>) => ({
  id, email: `${id}@mail.com`, full_name: id, role: "worker", status: "active", is_verified: true,
  created_at: "2026-09-01T12:00:00Z", photo_url: null, is_test_account: false,
  last_activity_at: null, main_skill: null, skills: [], company_name: null, company_category: null,
  zone: null, needs_attention: false, ...extra,
});

const USUARIOS = [
  persona("u-pepe", { full_name: "Pepe Bodegón", role: "employer", company_name: "Bodegón Don Pepe", zone: "Almagro", is_verified: false, needs_attention: true, last_activity_at: hace(5) }),
  persona("u-caro", { full_name: "Caro Barra", main_skill: "bartender", skills: ["bartender"], zone: "San Telmo", is_verified: false, needs_attention: true, last_activity_at: hace(1) }),
  persona("u-ana", { full_name: "Ana Mozo", main_skill: "mozo", skills: ["mozo"], zone: "Palermo", last_activity_at: hace(-3) }),
  persona("u-beto", { full_name: "Beto Cocina", main_skill: "cocinero", skills: ["cocinero"], zone: "Villa Crespo" }),
  persona("u-dante", { full_name: "Dante Salón", role: "employer", company_category: "salon_eventos", zone: "Caballito", status: "suspended" }),
];

const STATS = {
  workers: 70, employers: 40, suspended: 3, needs_attention_count: 2, companies_published_7d: 5,
  workers_by_skill: { mozo: 30, runner: 4, cocinero: 20, bachero: 2, bartender: 14 }, workers_without_skill: 4,
};

async function preparar(page: Page, { tablero = TABLERO as unknown, usuarios = USUARIOS as unknown, stats = STATS as unknown } = {}) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(deContrato("auth_me_admin"))));
  await page.route("**/api/v1/identity/claims/pending", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/support/tickets?**", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/admin/leads/summary**", (r) => r.fulfill(json({ counts: { nuevo: 0 }, total: 0 })));
  await page.route("**/api/v1/admin/live-shifts**", (r) => r.fulfill(json(tablero)));
  await page.route(/\/api\/v1\/admin\/users\?/, (r) => r.fulfill(json(usuarios)));
  await page.route("**/api/v1/admin/stats", (r) => r.fulfill(json(stats)));
}

const sinScrollLateral = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("en vivo: la vista de personas disponibles dice quiénes son y lleva a su ficha", async ({ page }) => {
  await preparar(page);
  await page.goto("/admin/en-vivo");
  await page.getByRole("button", { name: "Personas disponibles · 4" }).click();
  await expect(page).toHaveURL(/vista=personas/);
  await expect(page.getByText("4 personas disponibles ahora · 3 con identidad verificada")).toBeVisible();
  const lista = page.getByRole("list", { name: "Personas disponibles" });
  await expect(lista.getByRole("listitem")).toHaveCount(4);
  const lucia = lista.getByRole("link", { name: /Lucía Méndez/ });
  await expect(lucia).toContainText("Bartender · Palermo");
  await expect(lucia).toContainText("Hasta las 20:40");
  await expect(lucia).toContainText("Identidad verificada");
  await expect(lucia).toHaveAttribute("href", "/admin/personas/w-lucia");
  await expect(lista.getByRole("link", { name: /Julián Paz/ })).toContainText("sin verificar");
  await expect(lista.getByRole("link", { name: /Tomás Ríos/ })).toContainText("Mozo/a, runner · Villa Crespo");
  // La vista sobrevive a recargar, y de ahí se vuelve a los turnos.
  await page.reload();
  await expect(lista.getByRole("listitem")).toHaveCount(4);
  await page.getByRole("button", { name: "Turnos sin cubrir · 3" }).click();
  await expect(page.getByRole("list", { name: "Turnos sin cubrir" }).getByRole("listitem")).toHaveCount(3);
  await expect(page).not.toHaveURL(/vista=/);
});

test("en vivo: cada turno dice cuántas hay cerca y al tocarlo sube quiénes son", async ({ page }) => {
  await preparar(page);
  await page.goto("/admin/en-vivo");
  const turnos = page.getByRole("list", { name: "Turnos sin cubrir" }).getByRole("listitem");
  await expect(turnos.nth(1)).toContainText("Nadie cerca ahora");
  // Sin punto contra el que medir, ese turno no dice nada de cercanía.
  await expect(turnos.nth(2)).not.toContainText("cerca ahora");
  await expect(turnos.nth(2)).not.toContainText("disponible");
  await turnos.nth(0).getByRole("button", { name: "3 disponibles cerca" }).click();
  const hoja = page.getByRole("dialog", { name: "Disponibles cerca" });
  await expect(hoja).toContainText("Barra · Bodegón Pepe");
  const filas = hoja.getByRole("listitem");
  await expect(filas).toHaveCount(3);
  await expect(filas.nth(0)).toContainText("Lucía Méndez");
  await expect(filas.nth(0)).toContainText("600 m");
  await expect(filas.nth(1)).toContainText("1,4 km");
  await expect(filas.nth(2)).toContainText("2,1 km");
  await expect(filas.nth(2)).toContainText("otro puesto");
  await expect(filas.nth(0)).not.toContainText("otro puesto");
  await expect(hoja).toContainText("La distancia es aproximada.");
  await hoja.getByRole("button", { name: "Cerrar" }).click();
  await expect(hoja).toHaveCount(0);
});

test("en vivo: una lista que llega al tope no dice un número exacto", async ({ page }) => {
  const muchas = Array.from({ length: 200 }, (_, i) => ({ ...PERSONAS_AHORA[0], user_id: `w${i}`, full_name: `Persona ${i}` }));
  const cerca = muchas.slice(0, 20).map((p) => ({ user_id: p.user_id, distance_km: 1, same_position: true }));
  await preparar(page, { tablero: { ...TABLERO, available_now: muchas, shifts: [turno("s1", { nearby_available: cerca })] } });
  await page.goto("/admin/en-vivo");
  await expect(page.getByRole("button", { name: "20+ disponibles cerca" })).toBeVisible();
  await page.getByRole("button", { name: "Personas disponibles · 200+" }).click();
  await expect(page.getByText("200+ personas disponibles ahora", { exact: true })).toBeVisible();
});

test("en vivo: sin nadie disponible lo dice, y con un servidor viejo no ofrece la vista", async ({ page }) => {
  await preparar(page, { tablero: { ...TABLERO, available_now: [], shifts: [] } });
  await page.goto("/admin/en-vivo?vista=personas");
  await expect(page.getByText("Nadie disponible ahora")).toBeVisible();

  const viejo = { generated_at: TABLERO.generated_at, total: 1, urgent: 0, shifts: [turno("s1", {})] };
  await page.route("**/api/v1/admin/live-shifts**", (r) => r.fulfill(json(viejo)));
  await page.reload();
  await expect(page.getByRole("list", { name: "Turnos sin cubrir" }).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Personas disponibles/ })).toHaveCount(0);
});

test("en vivo en la compu: las dos vistas y la hoja", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await preparar(page);
  await page.goto("/admin/en-vivo");
  await page.getByRole("button", { name: "3 disponibles cerca" }).click();
  await expect(page.getByRole("dialog", { name: "Disponibles cerca" }).getByRole("listitem")).toHaveCount(3);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Personas disponibles · 4" }).click();
  const lista = page.getByRole("list", { name: "Personas disponibles" });
  await expect(lista.getByRole("listitem")).toHaveCount(4);
  // Las tarjetas llenan su columna: miden todas lo mismo.
  const anchos = await lista.getByRole("link").evaluateAll((as) => as.map((a) => Math.round(a.getBoundingClientRect().width)));
  expect(new Set(anchos).size).toBe(1);
  await sinScrollLateral(page);
});

test("personas: la barra por sector sale del resumen y no promete sumar «Trabajan»", async ({ page }) => {
  await preparar(page);
  await page.goto("/admin/personas");
  const leyenda = page.getByRole("list", { name: "De qué trabajan" });
  await expect(leyenda.getByRole("listitem")).toHaveText(["34 salón", "22 cocina", "14 barra", "4 sin oficio"]);
});

test("personas: primero lo que hay que mirar, y cada fila dice qué hace, dónde y cuándo estuvo", async ({ page }) => {
  await preparar(page);
  await page.goto("/admin/personas");
  const mirar = page.getByRole("region", { name: "Para mirar" });
  const resto = page.getByRole("region", { name: "El resto" });
  await expect(mirar.getByRole("heading")).toHaveText(/Para mirar\s*2/);
  await expect(mirar.getByRole("listitem")).toHaveCount(2);
  await expect(resto.getByRole("heading")).toHaveText(/El resto\s*3/);
  await expect(resto.getByRole("listitem")).toHaveCount(3);

  const pepe = mirar.getByRole("link", { name: /Pepe Bodegón/ });
  await expect(pepe).toContainText("Bodegón Don Pepe · Almagro");
  await expect(pepe).toContainText("Sin confirmar");
  await expect(pepe).toContainText("Hace 5 días");
  const caro = mirar.getByRole("link", { name: /Caro Barra/ });
  await expect(caro).toContainText("Bartender · San Telmo");
  await expect(caro).toContainText("Ayer");
  // Un turno asignado que todavía no empezó es una fecha futura: es «Hoy».
  const ana = resto.getByRole("link", { name: /Ana Mozo/ });
  await expect(ana).toContainText("Mozo/a · Palermo");
  await expect(ana).toContainText("Hoy");
  await expect(ana).not.toContainText(/en \d+ días/);
  await expect(resto.getByRole("link", { name: /Beto Cocina/ })).toContainText("Nunca se postuló");
  const dante = resto.getByRole("link", { name: /Dante Salón/ });
  await expect(dante).toContainText("Salón de eventos · Caballito");
  await expect(dante).toContainText("Suspendido");

  // Sin número: el resumen no cuenta lo mismo que trae cada filtro.
  await expect(page.getByRole("button", { name: "Email sin confirmar", exact: true })).toHaveText("Email sin confirmar");
  await expect(page.getByRole("button", { name: "Suspendidos", exact: true })).toHaveText("Suspendidos");
});

test("personas en la compu: la tarjeta negra con las tres cifras", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await preparar(page);
  await page.goto("/admin/personas");
  const bloque = page.getByTestId("bloque-admin");
  await expect(bloque).toHaveCSS("background-color", "rgb(10, 10, 10)");
  await expect(bloque).toContainText("70");
  await expect(bloque).toContainText("5 publicaron un turno en los últimos 7 días");
  await expect(bloque).toContainText("No confirmaron el mail");
  await expect(bloque.getByRole("list", { name: "De qué trabajan" }).getByRole("listitem")).toHaveCount(4);
  await sinScrollLateral(page);
});

test("personas en la compu: sin nadie para mirar, lo dice de las cuentas activas", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await preparar(page, { stats: { ...STATS, needs_attention_count: 0 } });
  await page.goto("/admin/personas");
  await expect(page.getByTestId("bloque-admin")).toContainText("Ninguna cuenta activa debe confirmar el mail");
});

test("en vivo: la hoja de cercanas sigue al refresco y no vuelve a subir sola", async ({ page }) => {
  await preparar(page);
  let tablero: unknown = TABLERO;
  await page.route("**/api/v1/admin/live-shifts**", (r) => r.fulfill(json(tablero)));
  // La pantalla se renueva al volver a la pestaña.
  const refrescar = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const [primero, ...otros] = TABLERO.shifts;
  const boton = page.getByRole("button", { name: "3 disponibles cerca" });
  const hoja = page.getByRole("dialog", { name: "Disponibles cerca" });
  await page.goto("/admin/en-vivo");
  await boton.click();
  await expect(hoja.getByRole("listitem")).toHaveCount(3);

  tablero = { ...TABLERO, shifts: [{ ...primero, nearby_available: [] }, ...otros] };
  await refrescar();
  await expect(hoja).toContainText("Nadie cerca ahora");
  await expect(hoja.getByRole("list")).toHaveCount(0);

  tablero = { ...TABLERO, total: 2, shifts: otros };
  await refrescar();
  await expect(hoja).toHaveCount(0);

  tablero = TABLERO;
  await refrescar();
  await expect(boton).toBeVisible();
  await page.waitForTimeout(500);
  await expect(hoja).toHaveCount(0);
});

test("personas: con un servidor viejo no inventa barra, rótulos ni actividad", async ({ page }) => {
  const viejos = USUARIOS.map(({ id, email, full_name, role, status, is_verified, created_at, photo_url }) => ({ id, email, full_name, role, status, is_verified, created_at, photo_url }));
  await preparar(page, { usuarios: viejos, stats: { workers: 70, employers: 40, suspended: 3 } });
  await page.goto("/admin/personas");
  await expect(page.getByRole("link", { name: /Ana Mozo/ })).toBeVisible();
  await expect(page.getByRole("list", { name: "De qué trabajan" })).toHaveCount(0);
  await expect(page.getByText("Para mirar")).toHaveCount(0);
  await expect(page.getByText("Nunca se postuló")).toHaveCount(0);
  await expect(page.getByText("Sin oficio")).toHaveCount(0);
});

for (const [ancho, letra] of [[320, "100%"], [390, "200%"]] as const) {
  test(`a ${ancho} px con la letra al ${letra}, nada corre la página de costado`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await preparar(page);
    for (const [ruta, ver] of [["/admin/en-vivo", "3 disponibles cerca"], ["/admin/en-vivo?vista=personas", "Julián Paz"], ["/admin/personas", "Ana Mozo"]]) {
      await page.goto(ruta);
      await expect(page.getByText(ver)).toBeVisible();
      await page.addStyleTag({ content: `html{font-size:${letra}!important}` });
      await page.waitForTimeout(400);
      await sinScrollLateral(page);
      if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/angosto-${ancho}-${letra.replace("%", "")}-${ruta.split("/").pop()!.replace("?vista=", "-")}.png`, fullPage: true });
    }
    await page.goto("/admin/en-vivo");
    await page.getByRole("button", { name: "3 disponibles cerca" }).click();
    await expect(page.getByRole("dialog", { name: "Disponibles cerca" })).toBeVisible();
    await page.waitForTimeout(600);
    await sinScrollLateral(page);
  });
}

const CAPTURAS = process.env.CAPTURAS;

/** De cada cuadradito: su sector, si el fondo es el del token `--sector-*` y si
 * el ícono contrasta. El token se lee crudo: sin él, o sin la regla que lo
 * pinta, el fondo queda transparente y no coincide. */
const cuadros = (lista: Locator) =>
  lista.locator("span[data-sector]").evaluateAll((els) =>
    els.map((el) => {
      const luz = (color: string) => {
        const [r, g, b] = color.match(/\d+/g)!.slice(0, 3).map((v) => {
          const c = Number(v) / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const sector = el.getAttribute("data-sector");
      const hex = getComputedStyle(document.documentElement).getPropertyValue(`--sector-${sector}`).trim();
      const esperado = /^#[0-9a-f]{6}$/i.test(hex)
        ? `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`
        : `falta --sector-${sector}`;
      const { color, backgroundColor } = getComputedStyle(el);
      const [a, b] = [luz(color), luz(backgroundColor)].sort((x, y) => y - x);
      return {
        sector,
        fondo: backgroundColor === esperado ? "el del sector" : backgroundColor,
        alcanza: (a + 0.05) / (b + 0.05) >= 4.5,
      };
    }),
  );
const pintados = (...sectores: string[]) => sectores.map((sector) => ({ sector, fondo: "el del sector", alcanza: true }));

for (const tema of ["light", "dark"] as const) {
  for (const [vista, ancho, alto] of [["teléfono", 390, 844], ["compu", 1440, 900]] as const) {
    test(`en vivo: el cuadradito va en el color de su sector (${vista}, ${tema})`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: alto });
      await setTheme(page, tema);
      await preparar(page);
      await page.goto("/admin/en-vivo");
      await expect(page.locator("html")).toHaveAttribute("data-theme", tema);
      const turnos = page.getByRole("list", { name: "Turnos sin cubrir" });
      await expect(turnos.getByRole("listitem")).toHaveCount(3);
      expect(await cuadros(turnos)).toEqual(pintados("barra", "salon", "cocina"));
      await page.getByRole("button", { name: /Personas disponibles/ }).click();
      const personas = page.getByRole("list", { name: "Personas disponibles" });
      await expect(personas.getByRole("listitem")).toHaveCount(4);
      expect(await cuadros(personas)).toEqual(pintados("barra", "salon", "barra", "cocina"));
    });
  }
}

for (const tema of ["light", "dark"] as const) {
  for (const marco of [
    { nombre: "telefono", width: 390, height: 844 },
    { nombre: "compu", width: 1440, height: 900 },
  ]) {
    test(`capturas · ${tema} · ${marco.nombre}`, async ({ page }) => {
      test.skip(!CAPTURAS, "sólo con CAPTURAS=<carpeta>");
      await page.setViewportSize({ width: marco.width, height: marco.height });
      await setTheme(page, tema);
      await preparar(page);
      const foto = async (nombre: string, fullPage = true) => {
        await page.waitForTimeout(700);
        await page.screenshot({ path: `${CAPTURAS}/${nombre}-${marco.nombre}-${tema}.png`, fullPage });
      };
      await page.goto("/admin/en-vivo");
      await expect(page.getByRole("button", { name: "3 disponibles cerca" })).toBeVisible();
      await foto("en-vivo-turnos");
      await foto("en-vivo-turnos-ventana", false);
      await page.getByRole("button", { name: "3 disponibles cerca" }).click();
      await foto("en-vivo-hoja-cerca", false);
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Personas disponibles · 4" }).click();
      await foto("en-vivo-personas");
      await page.goto("/admin/personas");
      await expect(page.getByText("Ana Mozo")).toBeVisible();
      await foto("personas");
      await foto("personas-ventana", false);
      await page.route("**/api/v1/admin/live-shifts**", (r) => r.fulfill(json({ ...TABLERO, available_now: [], total: 0, shifts: [] })));
      await page.route(/\/api\/v1\/admin\/users\?/, (r) => r.fulfill(json([])));
      await page.goto("/admin/en-vivo?vista=personas");
      await expect(page.getByText("Nadie disponible ahora")).toBeVisible();
      await foto("en-vivo-personas-vacio");
      await page.goto("/admin/personas");
      await expect(page.getByText("No hay nadie con ese criterio")).toBeVisible();
      await foto("personas-vacio");
    });
  }
}

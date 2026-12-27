import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, enDias, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";
import { alUltimoPaso, armar, seguir, sumarPuesto } from "./evento-pasos";

/**
 * «Publicar turno» y «Publicar evento» con la dirección suave (ADR-0028,
 * 2026-11-19): el cielo arriba con el título en letra normal grande (no en
 * brocha), la hoja blanca abajo, los puestos como teclas, el sí/no como una
 * casilla redonda, y el pedido del último paso como la tarjeta del turno con
 * el pago grande. En claro y en oscuro, y sin scroll horizontal a 320 px.
 */
const EMPLOYER = {
  id: "user-1",
  email: "comercio@oido.test",
  full_name: "Bar La Esquina",
  role: "employer",
  status: "activo",
  is_active: true,
  is_verified: true,
};

const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

const PERFIL = {
  id: "c1",
  user_id: "user-1",
  name: "Bar La Esquina",
  logo_url: null,
  category: null,
  description: null,
  address: "Honduras 5200",
  city: "Palermo, CABA",
  latitude: -34.5875,
  longitude: -58.4257,
  capacity: null,
  opening_hours: null,
  rating: 4.5,
  events_published: 0,
  on_time_payment_rate: 1,
  late_cancellations: 0,
};

async function preparar(page: Page, theme: "light" | "dark" = "light") {
  await setTheme(page, theme);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (route) =>
    route.fulfill(json(route.request().method() === "GET" ? [] : {}))
  );
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (route) => route.fulfill(json(EMPLOYER)));
  await page.route("**/api/v1/companies/me/profile", (route) => route.fulfill(json(PERFIL)));
}

async function sinScrollHorizontal(page: Page) {
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(ancho).toBeLessThanOrEqual(0);
}

for (const theme of ["light", "dark"] as const) {
  test(`publicar turno, de punta a punta en la dirección suave (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await preparar(page, theme);
    await page.goto("/shifts/new");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect(page.locator(".estilo-suave")).toHaveCount(1);

    // El título en letra normal, no en brocha.
    const titulo = page.getByRole("heading", { level: 1, name: "¿Qué necesitás?" });
    await expect(titulo).toHaveClass(/titulo-pantalla/);
    await expect(titulo).not.toHaveClass(/letra-cartel/);
    await expect(page.getByRole("list", { name: "Paso 1 de 4: Puesto" })).toBeVisible();

    // Los puestos son teclas, sin íconos.
    const mozo = page.getByRole("button", { name: "Mozo/a" });
    await expect(mozo).toHaveClass(/tecla/);
    await expect(mozo.locator("svg")).toHaveCount(0);
    await mozo.click();

    await expect(page.getByRole("heading", { name: "¿Cuándo?" })).toBeVisible();
    const fechas = page.locator('input[type="datetime-local"]');
    await fechas.nth(0).fill(enDias(3, "20:00"));
    await fechas.nth(1).fill(enDias(4, "03:00"));
    await page.getByRole("button", { name: "Continuar" }).click();

    // El sí/no: casilla redonda a la vista, el interruptor de antes oculto.
    await expect(page.getByRole("heading", { name: "¿Cuánto pagás?" })).toBeVisible();
    await page.getByPlaceholder("48.000").fill("48000");
    const comida = page.getByRole("switch", { name: /Incluye comida/ });
    await expect(comida.locator(".casilla")).toBeVisible();
    await expect(comida.locator(".interruptor")).toBeHidden();
    await expect(comida).toHaveAttribute("aria-checked", "false");
    await comida.click();
    await expect(comida).toHaveAttribute("aria-checked", "true");
    await page.getByRole("button", { name: "Continuar" }).click();

    // El pedido: la tarjeta con el puesto, el horario y el pago grande.
    await expect(page.getByRole("heading", { name: "¿Dónde es?" })).toBeVisible();
    const pedido = page.getByRole("region", { name: "El turno" });
    await expect(pedido).toBeVisible();
    await expect(pedido.getByRole("heading", { name: "Mozo/a" })).toBeVisible();
    await expect(pedido.getByText("$48.000")).toBeVisible();
    await expect(pedido.getByText(/→/)).toBeVisible();
    await expect(pedido.getByText("Comida")).toBeVisible();
    await expect(page.getByRole("button", { name: "Publicar turno" })).toBeEnabled();
    await sinScrollHorizontal(page);
  });
}

test("a 320 px ningún paso se sale de la pantalla", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await preparar(page);
  await page.goto("/shifts/new");
  await page.evaluate(() => document.fonts.ready);
  await sinScrollHorizontal(page);
  await page.getByRole("button", { name: "Personal de eventos" }).click();
  await expect(page.getByRole("heading", { name: "¿Cuándo?" })).toBeVisible();
  await sinScrollHorizontal(page);
  const fechas = page.locator('input[type="datetime-local"]');
  await fechas.nth(0).fill(enDias(3, "20:00"));
  await fechas.nth(1).fill(enDias(4, "03:00"));
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByPlaceholder("48.000").fill("1250000");
  await sinScrollHorizontal(page);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("region", { name: "El turno" })).toBeVisible();
  await sinScrollHorizontal(page);
});

test("en la compu, la vista previa es la misma tarjeta y se va llenando", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await preparar(page);
  await page.goto("/shifts/new");
  const vista = page.getByRole("region", { name: "Vista previa del turno" });
  await expect(vista).toBeVisible();
  await expect(vista.getByText("¿Qué puesto?")).toBeVisible();
  await page.getByRole("button", { name: "Bartender" }).click();
  await expect(vista.getByRole("heading", { name: "Bartender" })).toBeVisible();
});

for (const theme of ["light", "dark"] as const) {
  test(`publicar evento en la dirección suave (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await preparar(page, theme);
    await page.goto("/shifts/new-event");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect(page.locator(".estilo-suave")).toHaveCount(1);
    const titulo = page.getByRole("heading", { level: 1, name: "¿Qué necesitás?" });
    await expect(titulo).toHaveClass(/titulo-pantalla/);
    await sinScrollHorizontal(page);
    await armar(page);
    await expect(page.getByText("Honduras 5200").first()).toBeVisible();
    await sinScrollHorizontal(page);
    await seguir(page);
    const propinas = page.getByRole("switch", { name: /Acepta propinas/ });
    // Una llave: apagada en gris, puesta en tinta.
    const llave = propinas.locator("span[aria-hidden]").last();
    await expect(propinas).toHaveAttribute("aria-checked", "false");
    await expect(llave).toHaveCSS("background-color", "rgb(138, 136, 136)");
    await propinas.click();
    await expect(propinas).toHaveAttribute("aria-checked", "true");
    await expect(llave).not.toHaveCSS("background-color", "rgb(138, 136, 136)");
    await sinScrollHorizontal(page);
  });
}

test("en la compu, el último paso no repite la tarjeta del turno: queda sólo la vista previa", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await preparar(page);
  await page.goto("/shifts/new");
  await page.getByRole("button", { name: "Bartender" }).click();
  const fechas = page.locator('input[type="datetime-local"]');
  await fechas.nth(0).fill(enDias(3, "20:00"));
  await fechas.nth(1).fill(enDias(4, "03:00"));
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByPlaceholder("48.000").fill("48000");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "¿Dónde es?" })).toBeVisible();
  await expect(page.getByRole("region", { name: "El turno", exact: true })).toBeHidden();
  const vista = page.getByRole("region", { name: "Vista previa del turno" });
  await expect(vista.getByText("$48.000")).toBeVisible();
  // ADR-0033 (2026-12-01): sin cielo de franja ni hoja; el encabezado y las
  // tarjetas sobre el lienzo, alineados a la grilla (x=48), el formulario en 8
  // columnas con «Tu turno» en 4 a la derecha, pegado arriba al bajar. (Antes,
  // ADR-0032: cielo de borde a borde y hoja de la grilla con 7 + 5 columnas.)
  const cielo = await page.locator(".cielo-franja").boundingBox();
  expect(cielo!.x).toBe(48);
  const hoja = await page.locator(".hoja").boundingBox();
  expect(hoja!.x).toBe(48);
  expect(hoja!.width).toBe(1440 - 96);
  expect(await page.locator(".hoja").evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  const caja = await vista.boundingBox();
  const campoForm = await page.getByRole("button", { name: "Publicar turno" }).boundingBox();
  expect(campoForm!.width).toBeGreaterThan(200);
  expect(caja!.x).toBeGreaterThan(campoForm!.x + campoForm!.width);
  expect(caja!.x + caja!.width).toBeLessThanOrEqual(hoja!.x + hoja!.width);
  expect(await page.getByTestId("publicar-costado").evaluate((el) => getComputedStyle(el).position)).toBe("sticky");
  const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sobra).toBeLessThanOrEqual(0);
});

test("en la compu, publicar evento suma un resumen al costado y el formulario queda en ancho de lectura", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await preparar(page);
  await page.goto("/shifts/new-event");
  const resumen = page.getByRole("complementary", { name: "Resumen del evento" });
  await expect(resumen).toBeVisible();
  await armar(page);
  await alUltimoPaso(page);
  await expect(resumen.getByText("Boda Martínez")).toBeVisible();
  await expect(resumen.getByText("1 × Mozo/a")).toBeVisible();
  // ADR-0033 (2026-12-01): el total va en un renglón («Total en pagos» / «$30.000»).
  await expect(resumen.getByTestId("comanda-total")).toHaveText("Total en pagos: $30.000");
  // ADR-0033: sin cielo de franja ni hoja (el cielo es el encabezado, a x=48), el
  // formulario en tarjetas de 8 columnas y el resumen en las 4 de la derecha,
  // pegado arriba al bajar. (Antes, ADR-0032: cielo de borde a borde, hoja de la
  // grilla y 7 + 5 columnas.)
  const cielo = await page.locator(".cielo-franja").boundingBox();
  expect(cielo!.x).toBe(48);
  const hoja = await page.locator(".hoja").boundingBox();
  const lado = await resumen.boundingBox();
  expect(hoja!.x).toBe(48);
  expect(hoja!.width).toBe(1440 - 96);
  await expect(page.getByLabel("Nombre del evento")).toBeVisible();
  const campo = await page.getByLabel("Nombre del evento").boundingBox();
  expect(campo!.width).toBeGreaterThan(640);
  // El nombre se escribe dentro del bloque negro (con el lápiz al lado): lo que
  // llega hasta el costado es el bloque.
  const bloque = (await page.locator("#evento-nombre").boundingBox())!;
  expect(campo!.x + campo!.width).toBeLessThanOrEqual(bloque.x + bloque.width);
  expect(lado!.x).toBeGreaterThan(bloque.x + bloque.width);
  expect(lado!.x - (bloque.x + bloque.width)).toBeLessThanOrEqual(60);
  expect(lado!.x + lado!.width).toBeLessThanOrEqual(hoja!.x + hoja!.width);
  expect(await resumen.locator("> div").evaluate((el) => getComputedStyle(el).position)).toBe("sticky");
  const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sobra).toBeLessThanOrEqual(0);
});

test("en el celular, publicar evento no muestra el resumen del costado", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await preparar(page);
  await page.goto("/shifts/new-event");
  await expect(page.getByRole("heading", { name: "¿Qué necesitás?" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Resumen del evento" })).toBeHidden();
});

// Revisión de la tanda 2 (ADR-0032, 2026-11-30): la vista previa y el Resumen se
// pegan de verdad (siguen dentro de la ventana y debajo de la barra al bajar),
// y en tablet el formulario no pasa de 640 px.
async function aPaso4(page: Page) {
  await page.goto("/shifts/new");
  await page.getByRole("button", { name: "Bartender" }).click();
  const fechas = page.locator('input[type="datetime-local"]');
  await fechas.nth(0).fill(enDias(3, "20:00"));
  await fechas.nth(1).fill(enDias(4, "03:00"));
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByPlaceholder("48.000").fill("48000");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "¿Dónde es?" })).toBeVisible();
}

async function pegado(page: Page, bloque: ReturnType<Page["locator"]>) {
  await page.evaluate(() => window.scrollTo(0, 600));
  await page.waitForTimeout(200);
  const y = await page.evaluate(() => window.scrollY);
  expect(y).toBeGreaterThan(0);
  const c = (await bloque.boundingBox())!;
  const alto = await page.evaluate(() => window.innerHeight);
  // ADR-0033 (2026-12-01): el costado es una tarjeta a la altura de su contenido,
  // sin contenedor con scroll: pegada debajo de la barra (64 px + 20 de aire) y,
  // si es más alta que la ventana, el resto se ve al llegar al final de la página.
  expect(c.y).toBeGreaterThanOrEqual(64);
  expect(c.y).toBeLessThanOrEqual(64 + 24);
  if (c.height <= alto - 84) expect(c.y + c.height).toBeLessThanOrEqual(alto);
}

// ADR-0033 (2026-12-01): «Tu turno» es una tarjeta a la altura de su contenido, sin
// contenedor con scroll (antes, a 1440×600, un contenedor pegado con scroll propio).
// En el último paso el costado es más alto que el formulario, así que no hay
// recorrido para pegarse: a 1440×800 se ve entero, debajo de la barra, también
// después de bajar al final de la página.
test("a 1440×800 «Tu turno» de Publicar turno se ve entero al bajar la página", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await preparar(page);
  await aPaso4(page);
  await page.evaluate(() => window.scrollTo(0, 600));
  await page.waitForTimeout(200);
  const c = (await page.getByTestId("publicar-costado").boundingBox())!;
  expect(c.y).toBeGreaterThanOrEqual(64);
  expect(c.y + c.height).toBeLessThanOrEqual(800);
  expect(await page.getByTestId("publicar-costado").evaluate((e) => getComputedStyle(e).overflowY)).toBe("visible");
});

test("a 1440×700 el Resumen de Publicar evento sigue a la vista con muchos roles", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await preparar(page);
  await page.goto("/shifts/new-event");
  await sumarPuesto(page, /^Mozo/);
  for (let i = 0; i < 6; i++) await sumarPuesto(page, /^Mozo/, String(16000 + i));
  await pegado(page, page.getByTestId("publicar-costado"));
});

for (const ancho of [768, 900]) {
  test(`a ${ancho} px los formularios de publicar miden 640 px como mucho y no corren de costado`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    await preparar(page);
    await page.goto("/shifts/new-event");
    await armar(page);
    await alUltimoPaso(page);
    const campo = (await page.getByLabel("Nombre del evento").boundingBox())!;
    // Medio píxel de margen: la caja sale en subpíxeles (640,0000076 en CI).
    expect(campo.width).toBeLessThanOrEqual(640.5);
    await sinScrollHorizontal(page);
    await aPaso4(page);
    const boton = (await page.getByRole("button", { name: "Publicar turno" }).boundingBox())!;
    expect(boton.width).toBeLessThanOrEqual(640.5);
    await sinScrollHorizontal(page);
  });
}

for (const [ancho, tema] of [[1024, "light"], [1920, "light"], [1440, "dark"]] as const) {
  test(`a ${ancho} px (${tema}) publicar turno y evento van en la grilla`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    await preparar(page, tema);
    const margen = ancho >= 1920 ? 64 : ancho >= 1440 ? 48 : 32;
    await page.goto("/shifts/new-event");
    await expect(page.locator("html")).toHaveAttribute("data-theme", tema);
    for (const ruta of ["evento", "turno"]) {
      if (ruta === "turno") await aPaso4(page);
      // ADR-0033 (2026-12-01): el cielo es el encabezado, alineado al margen (sin franja de borde a borde).
      const cielo = (await page.locator(".cielo-franja").boundingBox())!;
      expect(cielo.x).toBe(margen);
      expect(cielo.width).toBe(ancho - 2 * margen);
      const hoja = (await page.locator(".hoja").boundingBox())!;
      expect(hoja.x).toBe(margen);
      expect(hoja.width).toBe(ancho - 2 * margen);
      await sinScrollHorizontal(page);
    }
  });
}

test("si el fin queda antes del inicio el mismo día, el campo pasa al día siguiente", async ({ page }) => {
  await preparar(page);
  await page.goto("/shifts/new");
  await page.getByRole("button", { name: "Mozo/a" }).click();
  await expect(page.getByRole("heading", { name: "¿Cuándo?" })).toBeVisible();
  const fechas = page.locator('input[type="datetime-local"]');
  const dia = enDias(3, "21:00").slice(0, 10);
  const diaSiguiente = enDias(4, "02:00").slice(0, 10);
  await fechas.nth(0).fill(`${dia}T21:00`);
  await fechas.nth(1).fill(`${dia}T02:00`);
  await expect(fechas.nth(1)).toHaveValue(`${diaSiguiente}T02:00`);
  // Cambiar el inicio a después del fin del mismo día: el fin vuelve a saltar.
  await fechas.nth(1).fill(`${dia}T23:00`);
  await fechas.nth(0).fill(`${dia}T23:30`);
  await expect(fechas.nth(1)).toHaveValue(`${diaSiguiente}T23:00`);
});

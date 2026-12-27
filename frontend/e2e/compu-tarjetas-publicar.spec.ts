import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";
import { ponerHorario, seguir, sumarPuesto } from "./evento-pasos";

/**
 * ADR-0033 (2026-12-01): «Publicar turno» y «Publicar evento» en tarjetas
 * (maqueta `docs/design-system/propuestas/compu-tarjetas/publicar.html`). A
 * 1440 y 1920 px: el encabezado en una fila, el formulario (8 columnas) y
 * «Tu turno» (4) arrancando a la misma altura, el costado pegado, un solo
 * botón tomate (ADR-0039) y sin correr de costado. En el celular el `h1` sigue siendo la
 * pregunta del paso.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const EMPLOYER = { id: "user-1", email: "c@oido.test", full_name: "Bar La Esquina", role: "employer", status: "activo", is_active: true, is_verified: true };
const PERFIL = { id: "c1", user_id: "user-1", name: "Bar La Esquina", logo_url: null, category: null, description: null, address: "Honduras 5200", city: "Palermo, CABA", latitude: -34.5875, longitude: -58.4257, capacity: null, opening_hours: null, rating: 4.5, events_published: 0, on_time_payment_rate: 1, late_cancellations: 0 };

async function abrir(page: Page, ruta: string, ancho: number, tema: "light" | "dark" = "light") {
  await page.setViewportSize({ width: ancho, height: 900 });
  await setTheme(page, tema);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => r.fulfill(json(r.request().method() === "GET" ? [] : {})));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(EMPLOYER)));
  await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json(PERFIL)));
  await page.goto(ruta);
}
const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;
const sinScrollLateral = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

/** Los botones tomate visibles: el relleno es el tomate liso de la barra (`--barra-ambar`, hoy #b8321c). */
async function tomateVisibles(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("button, a")].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).backgroundImage.includes("rgb(184, 50, 28)");
    }).length
  );
}

for (const ancho of [1440, 1920]) {
  test(`a ${ancho}: Publicar turno, encabezado en una fila, formulario y «Tu turno» parejos, un solo tomate`, async ({ page }) => {
    await abrir(page, "/shifts/new", ancho);
    const h1 = page.getByRole("heading", { level: 1 });
    await expect(h1).toHaveText("Publicar turno");
    await expect(page.getByTestId("publicar-formulario")).toBeVisible();

    // Encabezado: la vuelta, el título y los pasos en la misma fila; el título y los pasos terminan juntos (±8 px).
    const vuelta = await box(page, 'button[aria-label="Cerrar"]');
    const t = await box(page, "h1");
    const bajada = await box(page, ".encabezado-compu-bajada");
    const pasos = await box(page, ".pasos-pastillas");
    expect(vuelta.width).toBe(44);
    expect(vuelta.x + vuelta.width).toBeLessThanOrEqual(t.x);
    expect(pasos.x).toBeGreaterThan(t.x + t.width);
    expect(Math.abs(pasos.y + pasos.height - (bajada.y + bajada.height))).toBeLessThanOrEqual(8);
    await expect(page.getByRole("listitem").filter({ hasText: "Puesto" }).first()).toHaveAttribute("aria-current", "step");

    // La x del encabezado y de la primera tarjeta = la x del logo de la barra.
    const logo = await box(page, "header.barra-compu a");
    expect(Math.abs(vuelta.x - logo.x)).toBeLessThanOrEqual(1);
    // El paso entra con una animación de 40 px de costado (`motion.div`): se mide cuando terminó de entrar
    // (en CI a 1920 se medía a mitad de camino: 2,3 px de diferencia).
    const tarjeta = '[data-testid="publicar-formulario"] .tarjeta-compu';
    await expect.poll(async () => Math.abs((await box(page, tarjeta)).x - logo.x)).toBeLessThanOrEqual(1);
    // Con «a 1 px del logo» la entrada todavía puede estar en su último tramo: la separación con el costado
    // se medía en 19,1 px en vez de 20 (una de cada diez corridas). Se espera a que la tarjeta quede quieta.
    let anterior = -1;
    await expect
      .poll(async () => {
        const x = (await box(page, tarjeta)).x;
        const quieta = x === anterior;
        anterior = x;
        return quieta;
      })
      .toBe(true);
    const primera = await box(page, tarjeta);

    // La tarjeta del formulario y «Tu turno» arrancan a la misma altura.
    const costado = await box(page, '[data-testid="publicar-costado"]');
    expect(Math.abs(primera.y - costado.y)).toBeLessThanOrEqual(1);
    expect(costado.x).toBeGreaterThan(primera.x + primera.width);
    // 8 + 4 columnas: el costado mide la mitad del formulario, con 20 px entre las dos.
    expect(costado.x - (primera.x + primera.width)).toBeCloseTo(20, 0);
    expect(Math.abs(primera.width / costado.width - 2)).toBeLessThan(0.1);

    // Los puestos en 5 columnas.
    // La primera fila son los cinco primeros de la lista (agrupada por salón, barra y cocina desde el
    // 2026-12-11); el sexto ya baja a la fila siguiente.
    const puestos = await page
      .getByRole("button", { name: /^(Mozo\/a|Runner|Personal de salón|Encargado\/a de salón|Recepcionista)$/ })
      .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().y)));
    expect(puestos).toHaveLength(5);
    expect(new Set(puestos).size).toBe(1);
    const sexto = await page.getByRole("button", { name: /^Cajero\/a$/ }).boundingBox();
    expect(sexto!.y).toBeGreaterThan(puestos[0]);

    // «Tu turno»: la vista previa y los renglones con lo que falta dicho en palabras.
    await expect(page.getByTestId("publicar-costado")).toContainText("Tu turno");
    await expect(page.getByTestId("publicar-costado")).toContainText("Paso 1 de 4");
    await expect(page.getByTestId("publicar-costado")).toContainText("En el paso 2");
    await expect(page.getByTestId("publicar-costado")).not.toContainText("Quién lo ve");
    await expect(page.getByLabel("Vista previa del turno")).toBeVisible();

    // Un solo botón tomate (el principal, «Continuar», deshabilitado hasta elegir el puesto).
    expect(await tomateVisibles(page)).toBe(0);
    await page.getByRole("button", { name: "Mozo/a" }).click();
    await expect(page.getByTestId("publicar-costado")).toContainText("Mozo/a");
    await page.locator("input[type=datetime-local]").nth(0).fill("2027-03-05T20:00");
    await page.locator("input[type=datetime-local]").nth(1).fill("2027-03-06T01:00");
    await expect(page.getByRole("button", { name: "Continuar" })).toBeEnabled();
    expect(await tomateVisibles(page)).toBe(1);
    // Sobre el tomate la letra va en blanco (5,9:1).
    await expect(page.getByRole("button", { name: "Continuar" })).toHaveCSS("color", "rgb(255, 255, 255)");
    await expect(page.getByTestId("publicar-costado")).toContainText("En el paso 3");
    await sinScrollLateral(page);
  });

  test(`a ${ancho}: el costado (Resumen del evento) queda pegado al bajar`, async ({ page }) => {
    await abrir(page, "/shifts/new-event", ancho);
    await sumarPuesto(page, /^Mozo/);
    for (let i = 0; i < 5; i++) await page.getByRole("button", { name: "Otro grupo de Mozo/a" }).first().click();
    await page.setViewportSize({ width: ancho, height: 700 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(200);
    const antes = await box(page, '[data-testid="publicar-costado"]');
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(300);
    const despues = await box(page, '[data-testid="publicar-costado"]');
    // Sigue a la vista, pegado debajo de la barra.
    expect(despues.y).toBeGreaterThanOrEqual(64);
    expect(despues.y).toBeLessThan(antes.y);
    expect(despues.y).toBeLessThanOrEqual(64 + 24);
    await sinScrollLateral(page);
  });

  test(`a ${ancho}: Publicar evento, encabezado en una fila, tarjetas parejas y un solo tomate`, async ({ page }) => {
    await abrir(page, "/shifts/new-event", ancho);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Publicar para un evento");
    const vuelta = await box(page, 'button[aria-label="Cerrar"]');
    const t = await box(page, "h1");
    expect(vuelta.width).toBe(44);
    expect(vuelta.x + vuelta.width).toBeLessThanOrEqual(t.x);
    const logo = await box(page, "header.barra-compu a");
    expect(Math.abs(vuelta.x - logo.x)).toBeLessThanOrEqual(1);
    // El paso entra deslizándose (0,25 s): se mide cuando ya llegó.
    const tarjeta = '[data-testid="publicar-formulario"] .tarjeta-compu';
    await expect.poll(async () => Math.abs((await box(page, tarjeta)).x - logo.x)).toBeLessThanOrEqual(1);
    const primera = await box(page, tarjeta);
    const costado = await box(page, '[data-testid="publicar-costado"]');
    expect(Math.abs(primera.y - costado.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(primera.width / costado.width - 2)).toBeLessThan(0.1);
    expect(await tomateVisibles(page)).toBe(0);
    await sumarPuesto(page, /^Mozo/, "30000");
    await expect(page.getByRole("button", { name: "Seguir" })).toBeEnabled();
    expect(await tomateVisibles(page)).toBe(1);
    await seguir(page);
    await ponerHorario(page, "2027-03-05T20:00", "2027-03-06T01:00");
    await expect(page.getByRole("button", { name: "Seguir" })).toBeEnabled();
    expect(await tomateVisibles(page)).toBe(1);
    await seguir(page);
    await page.getByPlaceholder("Ej: Boda Martínez").fill("Boda");
    await expect(page.getByRole("button", { name: "Publicar evento" })).toBeEnabled();
    expect(await tomateVisibles(page)).toBe(1);
    await sinScrollLateral(page);
  });
}

test("en el celular (390): el h1 es la pregunta del paso y no hay tarjetas ni pie de compu", async ({ page }) => {
  await abrir(page, "/shifts/new", 390);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("¿Qué necesitás?");
  await expect(page.locator(".pie-compu")).toHaveCount(0);
  await expect(page.getByTestId("publicar-costado")).toBeHidden();
  await page.getByRole("button", { name: "Mozo/a" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("¿Cuándo?");
  await sinScrollLateral(page);
});

// Revisión del 2026-12-01: en la compu el pie vive adentro del paso (que se
// desmonta al cambiar), así que el foco tiene que volver al botón del paso nuevo.
test("a 1440: con el teclado, «Continuar» deja el foco en el botón del paso siguiente (no en el body)", async ({ page }) => {
  await abrir(page, "/shifts/new", 1440);
  await page.getByRole("button", { name: "Mozo/a" }).click();
  await page.locator("input[type=datetime-local]").nth(0).fill("2027-03-05T20:00");
  await page.locator("input[type=datetime-local]").nth(1).fill("2027-03-06T01:00");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByLabel("Pago por la jornada, en pesos").fill("48000");
  // Recién cambiado el paso, «Continuar» queda apagado un segundo (`useTapGuard`): no es un bug.
  await expect(page.getByRole("button", { name: "Continuar" })).toBeEnabled({ timeout: 3000 });
  await page.getByLabel("Pago por la jornada, en pesos").focus();
  for (let i = 0; i < 30; i++) {
    if (await page.evaluate(() => document.activeElement?.textContent?.trim() === "Continuar")) break;
    await page.keyboard.press("Tab");
  }
  await expect(page.locator(":focus")).toHaveText("Continuar");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 2, name: "¿Dónde es?" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("BUTTON");
  await expect(page.locator(":focus")).toHaveText("Publicar turno");
});

test("a 1440: el paso 1 tiene su h2 para el lector de pantalla y la caja del formulario no invade el costado", async ({ page }) => {
  await abrir(page, "/shifts/new", 1440);
  await expect(page.getByRole("heading", { level: 2, name: "¿Qué necesitás?" })).toBeAttached();
  const caja = await page.getByTestId("publicar-formulario").locator("div.overflow-hidden").first().boundingBox();
  const costado = await box(page, '[data-testid="publicar-costado"]');
  expect(caja!.x + caja!.width).toBeLessThanOrEqual(costado.x);
});

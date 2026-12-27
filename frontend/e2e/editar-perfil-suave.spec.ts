import { test, expect, type Page } from "@playwright/test";
import { deContrato, opcionesDeContrato } from "./contrato";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * «Editar perfil», «Datos del comercio» y «Ajustes» con la dirección suave
 * (ADR-0028, 2026-11-20, docs/historial/2026-11-20-editar-perfil-y-ajustes-direccion-suave.md):
 * el cielo corto con la vuelta al perfil en un botón de vidrio y el título en
 * letra normal; debajo, la hoja con el formulario o las filas. Las habilidades
 * y la apariencia elegidas iban en azul hondo y el único ámbar era «Guardar
 * cambios». Con «Pase» (2026-12-14, ADR-0039) lo de arriba es negro, lo
 * elegido va en negro (de noche, un blanco al 16 % sobre la hoja) y el único
 * tomate es «Guardar cambios». Qué se carga, qué se guarda y a dónde lleva
 * cada cosa no cambia.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const TOMATE = /rgb\(184, 50, 28\)/;
// Lo elegido: negro con letra blanca de día; de noche, blanco con letra negra.
const ELEGIDO = {
  light: "linear-gradient(rgb(10, 10, 10), rgb(10, 10, 10))",
  dark: "linear-gradient(rgb(255, 255, 255), rgb(255, 255, 255))",
} as const;
const TINTA = { light: "rgb(10, 10, 10)", dark: "rgb(255, 255, 255)" } as const;
// El mozo elegido escribe con el color del papel.
const LETRA_MOZO = { light: "rgb(255, 255, 255)", dark: "rgb(31, 31, 31)" } as const;
const LETRA_ELEGIDO = { light: "rgb(255, 255, 255)", dark: "rgb(10, 10, 10)" } as const;
const tomates = (page: Page) =>
  page.locator("button:visible, a:visible").evaluateAll(
    (els) => els.filter((el) => /rgb\(184, 50, 28\)/.test(getComputedStyle(el).backgroundImage) || getComputedStyle(el).backgroundColor === "rgb(184, 50, 28)").length,
  );

async function abrir(page: Page, theme: "light" | "dark", rol: "worker" | "employer", ruta: string) {
  await setTheme(page, theme);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(opcionesDeContrato(rol === "worker" ? "auth_me_worker" : "auth_me_employer")));
  await page.route("**/api/v1/workers/me/profile", (r) =>
    r.fulfill(json(deContrato("perfil_trabajador", { skills: ["bartender", "cajero"], city: "Retiro, CABA" }))),
  );
  await page.route("**/api/v1/companies/me**", (r) => r.fulfill(opcionesDeContrato("perfil_comercio")));
  await page.goto(ruta);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}

async function cieloYHoja(page: Page, titulo: string) {
  const h1 = page.getByRole("heading", { level: 1, name: titulo });
  await expect(h1).toHaveClass(/titulo-pantalla/);
  await expect(h1.locator("xpath=..")).toHaveClass(/app-cielo/);
  await expect(page.locator(".estilo-suave .hoja")).toBeVisible();
  const volver = page.getByRole("link", { name: "Volver al perfil" });
  await expect(volver).toHaveClass(/boton-vidrio/);
  await expect(volver).toHaveAttribute("href", "/profile");
  expect((await volver.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: Editar perfil va sobre el negro de arriba y la hoja, las habilidades elegidas en negro y un solo tomate`, async ({ page }) => {
    await abrir(page, theme, "worker", "/profile/edit");
    await cieloYHoja(page, "Editar perfil");
    // El resumen no tiene ningún tomate: la acción está en cada parte.
    expect(await tomates(page)).toBe(0);
    await page.getByRole("button", { name: /^Oficio/ }).click();
    const habilidades = page.getByRole("group", { name: "Habilidades" });
    const elegida = habilidades.getByRole("button", { name: "Bartender" });
    const otra = habilidades.getByRole("button", { name: "Mozo/a" });
    // La elegida lleva su nombre en una etiqueta llena de tinta, y el tilde.
    const nombreDe = (boton: typeof otra) => boton.locator(":scope > span").last();
    await expect(elegida).toHaveAttribute("aria-pressed", "true");
    await expect(nombreDe(elegida)).toHaveCSS("background-color", TINTA[theme]);
    await expect(nombreDe(elegida)).toHaveCSS("color", LETRA_MOZO[theme]);
    await expect(otra).toHaveAttribute("aria-pressed", "false");
    await expect(nombreDe(otra)).not.toHaveCSS("background-color", TINTA[theme]);
    expect((await otra.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    // Tocar una la elige (y se puede sacar): la lógica es la de siempre.
    await otra.click();
    await expect(otra).toHaveAttribute("aria-pressed", "true");
    await expect(nombreDe(otra)).toHaveCSS("background-color", TINTA[theme]);
    // Los campos, con relleno y sin filete; el único tomate es «Guardar».
    await expect(page.getByRole("textbox", { name: "Años de oficio" })).toHaveValue("2");
    await expect(page.getByRole("button", { name: "Guardar", exact: true })).toHaveCSS("background-image", TOMATE);
    expect(await tomates(page)).toBe(1);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^Zona/ }).click();
    await expect(page.getByRole("searchbox", { name: "Buscar barrio" })).toHaveClass(/campo/);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^Sobre mí/ }).click();
    await expect(page.getByRole("textbox", { name: /Sobre mí/ })).toHaveClass(/campo/);
  });

  test(`${theme}: Ajustes va sobre el negro de arriba y la hoja, con la apariencia elegida en negro y la cuenta en filas suaves`, async ({ page }) => {
    await abrir(page, theme, "worker", "/profile/settings");
    await cieloYHoja(page, "Ajustes");
    const apariencia = page.getByRole("radiogroup", { name: "Apariencia" });
    const elegida = apariencia.getByRole("radio", { checked: true });
    await expect(elegida).toHaveCSS("background-image", ELEGIDO[theme]);
    await expect(elegida).toHaveCSS("color", LETRA_ELEGIDO[theme]);
    await expect(page.locator(".perfil-filas").getByRole("link", { name: "Soporte" })).toHaveAttribute("href", "/support");
    await expect(page.locator(".perfil-filas").getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
    // Sin tomate en esta pantalla: no hay una acción principal.
    expect(await tomates(page)).toBe(0);
  });
}

test("Datos del comercio usa la misma cáscara y el formulario sigue guardando con su botón", async ({ page }) => {
  await abrir(page, "light", "employer", "/profile/edit");
  await cieloYHoja(page, "Datos del comercio");
  await expect(page.getByRole("button", { name: "Guardar cambios" })).toHaveCSS("background-image", TOMATE);
});

test("cambiar la apariencia desde Ajustes sigue cambiando el tema", async ({ page }) => {
  await abrir(page, "light", "worker", "/profile/settings");
  await page.getByRole("radio", { name: "Oscuro" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("radio", { name: "Oscuro" })).toHaveCSS("background-image", ELEGIDO.dark);
});

// En la compu (1440 px) los formularios y los ajustes miden 640 px de lectura, a
// la izquierda de la grilla y alineados con la barra (ADR-0032, 2026-11-30; antes
// iban centrados bajo un marco de 640): ni un celular perdido en el medio ni
// renglones de 1000 px. El cielo va de borde a borde. El celular no cambia.
for (const [rol, ruta] of [["worker", "/profile/edit"], ["employer", "/profile/edit"], ["worker", "/profile/settings"]] as const) {
  test(`en la compu ${ruta} (${rol}) es tarjetas dentro de la grilla y sin scroll horizontal`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await abrir(page, "light", rol, ruta);
    const hoja = page.locator(".estilo-suave .hoja");
    await expect(hoja).toBeVisible();
    const cascara = page.locator(".estilo-suave").first();
    const cielo = (await page.locator(".estilo-suave .app-cielo").boundingBox())!;
    // ADR-0033 (2026-12-08): estas tres pantallas son tarjetas; el encabezado va en el marco de la
    // grilla (48 → 1344 px) sin cielo de borde a borde, y el formulario ya no es una columna de 640 px.
    expect(cielo.x).toBe(48);
    expect(cielo.width).toBe(1344);
    const caja = (await hoja.boundingBox())!;
    expect(caja.x).toBe(48);
    expect(caja.width).toBe(1344);
    // La columna del formulario: 640 px, arrancando en el relleno de la hoja.
    const columna = (await page.locator(".estilo-suave .hoja > div > div").first().boundingBox())!;
    expect(columna.x).toBeGreaterThanOrEqual(caja.x);
    expect(columna.x + columna.width).toBeLessThanOrEqual(caja.x + caja.width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await cascara.boundingBox())!.width).toBeLessThanOrEqual(390);
  });
}

test("los puestos nuevos aparecen sin tildar, y se tildan y destildan como los demás (2026-12-11)", async ({ page }) => {
  await abrir(page, "light", "worker", "/profile/edit");
  let skills = ["bartender", "cajero"];
  const guardados: string[][] = [];
  await page.route("**/api/v1/workers/me/profile", async (r) => {
    if (r.request().method() === "PUT") {
      skills = (r.request().postDataJSON() as { skills: string[] }).skills;
      guardados.push(skills);
    }
    await r.fulfill(json(deContrato("perfil_trabajador", { skills, city: "Retiro, CABA" })));
  });
  await page.getByRole("button", { name: /^Oficio/ }).click();
  const habilidades = page.getByRole("group", { name: "Habilidades" });
  await habilidades.getByRole("button", { name: "Ver más puestos" }).click();
  await expect(habilidades.getByRole("button")).toHaveCount(20);
  const parrillero = habilidades.getByRole("button", { name: "Parrillero/a" });
  await expect(parrillero).toHaveAttribute("aria-pressed", "false");
  await expect(habilidades.getByRole("button", { name: "Bachero/a" })).toHaveAttribute("aria-pressed", "false");

  await parrillero.click();
  await expect(parrillero).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect.poll(() => guardados.length).toBe(1);
  expect(guardados[0]).toEqual(expect.arrayContaining(["bartender", "cajero", "parrillero"]));

  await page.goto("/profile/edit");
  await page.getByRole("button", { name: /^Oficio/ }).click();
  // Lo elegido queda a la vista sin desplegar la lista.
  const otraVez = page.getByRole("group", { name: "Habilidades" }).getByRole("button", { name: "Parrillero/a" });
  await expect(otraVez).toHaveAttribute("aria-pressed", "true");
  await otraVez.click();
  await expect(otraVez).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect.poll(() => guardados.length).toBe(2);
  expect(guardados[1]).not.toContain("parrillero");
  expect(guardados[1]).toEqual(expect.arrayContaining(["bartender", "cajero"]));
});


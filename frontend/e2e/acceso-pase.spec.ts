import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * Las pantallas de acceso con la estética de la landing «Pase» (ADR-0038,
 * 2026-12-14, docs/historial/2026-12-14-acceso-pase.md): arriba el negro con
 * el «oído» en blanco y el título en tiza; debajo la hoja (blanca de día,
 * oscura de noche) con el formulario; el único relleno tomate de la pantalla
 * es su botón principal. La lógica, los enlaces y el consentimiento legal no
 * cambian. La bienvenida sigue celeste (`bienvenida-suave.spec.ts`).
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const NEGRO = "rgb(10, 10, 10)";
const TOMATE_BOTON = "rgb(184, 50, 28)";
const HOJA = { light: "rgb(255, 255, 255)", dark: "rgb(22, 22, 22)" } as const;

/** Cuántos botones o enlaces a la vista van rellenos de tomate. */
const tomates = (page: Page) =>
  page
    .locator("button:visible, a:visible")
    .evaluateAll((els, tomate) => els.filter((el) => getComputedStyle(el).backgroundColor === tomate).length, TOMATE_BOTON);

async function sinSesion(page: Page, theme: "light" | "dark", ruta: string) {
  await setTheme(page, theme);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => r.fulfill(json({ detail: "no" }, 404)));
  await page.route("**/api/v1/auth/guest", (r) => r.fulfill(json({ enabled: false })));
  await page.goto(ruta);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}

async function negroYHoja(page: Page, titulo: string | RegExp, theme: "light" | "dark" = "light") {
  const h1 = page.getByRole("heading", { level: 1, name: titulo });
  await expect(h1).toHaveCSS("font-family", /Covered By Your Grace/);
  await expect(h1).toHaveCSS("text-transform", "uppercase");
  const arriba = page.locator(".acceso-pase-arriba");
  await expect(arriba).toHaveCSS("background-color", NEGRO);
  // La misma foto que se precarga en `login/layout.tsx` y `register/layout.tsx`.
  await expect(arriba.locator(".acceso-pase-foto")).toHaveCSS("background-image", /acceso-comandas\.webp/);
  await expect(arriba.getByRole("link", { name: "Inicio" })).toBeVisible();
  await expect(page.locator(".acceso-pase .hoja")).toHaveCSS("background-color", HOJA[theme]);
  // Nada del cielo celeste ni de sus nubes.
  await expect(page.locator(".app-cielo")).toHaveCount(0);
  // Sin encabezado en el celular: el «oído» de arriba lo reemplaza.
  await expect(page.locator("header")).toHaveCount(0);
  // La barra del celular toma el negro de la pantalla.
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#0a0a0a");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

for (const theme of ["light", "dark"] as const) {
  test(`${theme}: /login va en negro y hoja, con un solo tomate`, async ({ page }) => {
    await sinSesion(page, theme, "/login?next=/turno/abc");
    await negroYHoja(page, "Ingresar", theme);
    await expect(page.getByLabel("Email", { exact: true })).toHaveClass(/campo/);
    const boton = page.getByRole("button", { name: "Ingresar" });
    await expect(boton).toHaveCSS("background-color", TOMATE_BOTON);
    await expect(boton).toHaveCSS("color", "rgb(255, 255, 255)");
    expect(await tomates(page)).toBe(1);
    await expect(page.getByRole("link", { name: "¿Olvidaste tu contraseña?" })).toHaveAttribute("href", "/recuperar");
    await expect(page.getByRole("link", { name: "Creá una" })).toHaveAttribute("href", /\/register\?next=/);
    // La zona segura de arriba se pinta con el negro de la pantalla.
    expect(await page.evaluate(() => document.documentElement.dataset.cromo)).toBe("app");
  });

  test(`${theme}: /register tiene el rol con los nombres de la landing, un solo tomate y el consentimiento obligatorio`, async ({ page }) => {
    await sinSesion(page, theme, "/register?rol=comercio");
    await negroYHoja(page, "Crear cuenta", theme);
    const comercio = page.getByRole("button", { name: "Necesito personal" });
    const trabajador = page.getByRole("button", { name: "Quiero trabajar" });
    await expect(comercio).toHaveAttribute("aria-pressed", "true");
    await expect(comercio).toHaveClass(/tecla/);
    await expect(trabajador).toHaveAttribute("aria-pressed", "false");
    await trabajador.click();
    await expect(trabajador).toHaveAttribute("aria-pressed", "true");
    // El texto legal y sus links, idénticos a los de antes.
    const casilla = page.getByRole("checkbox", { name: "Acepto los Términos y Condiciones y la Política de Privacidad" });
    await expect(casilla).toHaveClass(/casilla-nativa/);
    await expect(casilla).not.toBeChecked();
    await expect(page.getByRole("link", { name: "Términos y Condiciones" })).toHaveAttribute("href", "/terminos");
    await expect(page.getByRole("link", { name: "Política de Privacidad" })).toHaveAttribute("href", "/privacidad");
    // El requisito de la contraseña queda a la vista, no en el texto de ejemplo.
    await expect(page.getByText("Mínimo 8 caracteres.")).toBeVisible();
    // «Crear cuenta» arranca desactivado (gris): tomate no hay; con todo listo, uno.
    expect(await tomates(page)).toBe(0);
    // Con todo lleno menos la casilla, no se puede crear la cuenta.
    await page.getByLabel("Nombre completo").fill("Ana Mozo");
    await page.getByLabel("Fecha de nacimiento").fill("1995-05-10");
    await page.getByLabel("Email", { exact: true }).fill("ana@mail.com");
    await page.getByLabel("Contraseña", { exact: true }).fill("unaClaveLarga1");
    await expect(page.getByRole("button", { name: "Crear cuenta" })).toBeDisabled();
    await expect(page.getByTestId("motivo-crear-cuenta")).toBeVisible();
    await casilla.check();
    await expect(casilla).toBeChecked();
    await expect(page.getByRole("button", { name: "Crear cuenta" })).toBeEnabled();
    // El gris pasa a tomate con una transición corta.
    await expect.poll(() => tomates(page)).toBe(1);
  });
}

test("recuperar, restablecer y verificar-email van en negro y hoja", async ({ page }) => {
  await sinSesion(page, "light", "/recuperar");
  await negroYHoja(page, "Recuperar contraseña");
  expect(await tomates(page)).toBe(1);
  await page.goto("/restablecer?token=abc");
  await negroYHoja(page, "Elegí una nueva contraseña");
  await expect(page.getByLabel("Nueva contraseña", { exact: true })).toHaveClass(/campo/);
  await page.goto("/verificar-email");
  await negroYHoja(page, "Confirmá tu email");
});

test("a 320 px y con el teclado a 500 px de alto el botón principal se alcanza", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 500 });
  await sinSesion(page, "light", "/register?rol=trabajador");
  const boton = page.getByRole("button", { name: "Crear cuenta" });
  await boton.scrollIntoViewIfNeeded();
  await expect(boton).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("a 360 px «Crear cuenta» entra en un renglón, con la raya sólo bajo la última palabra", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await sinSesion(page, "light", "/register?rol=trabajador");
  const h1 = page.getByRole("heading", { level: 1, name: "Crear cuenta" });
  await expect(h1).toHaveCSS("font-family", /Covered By Your Grace/);
  const { alto, renglon } = await h1.evaluate((el) => ({
    alto: el.getBoundingClientRect().height,
    renglon: parseFloat(getComputedStyle(el).lineHeight),
  }));
  expect(alto).toBeLessThan(renglon * 1.5);
  await expect(h1.locator(".acceso-pase-raya")).toHaveText("cuenta");
});

test("los campos tienen un borde que se ve y lo que se toca mide al menos 44 px", async ({ page }) => {
  await sinSesion(page, "light", "/login");
  const email = page.getByLabel("Email", { exact: true });
  // El borde es una sombra de 1 px por dentro, en la tinta al 45 %: sobre la hoja
  // blanca da 3,1 (el contraste lo mide `acceso-hoja-blanca.spec.ts`).
  await expect(email).toHaveCSS("box-shadow", /rgba\(10, 10, 10, 0\.45\).* 1px inset/);
  for (const el of [email, page.getByRole("button", { name: "Ingresar" }), page.getByRole("link", { name: "¿Olvidaste tu contraseña?" })]) {
    expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
});

test.describe("en la compu", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("la barra negra marca la pantalla en la que estás y el título va en tiza, como a 390", async ({ page }) => {
    await sinSesion(page, "light", "/login");
    const barra = page.locator("header");
    await expect(barra).toHaveCSS("background-color", NEGRO);
    await expect(barra.getByRole("link", { name: "Ingresar" })).toHaveAttribute("aria-current", "page");
    await expect(barra.getByRole("link", { name: "Crear cuenta" })).not.toHaveAttribute("aria-current", "page");
    const h1 = page.getByRole("heading", { level: 1, name: "Ingresar" });
    // En tiza también acá (tanda 5, ADM-13): antes iba en Archivo.
    await expect(h1).toHaveCSS("text-transform", "uppercase");
    await expect(h1).toHaveCSS("font-weight", "400");
    // Un solo relleno tomate: el botón del formulario.
    expect(await tomates(page)).toBe(1);
    // Quien vuelve a ingresar no necesita los tres puntos; quien crea la cuenta, sí.
    const lateral = page.locator(".acceso-pase-lateral");
    await expect(lateral).toHaveCSS("background-color", NEGRO);
    await expect(lateral.getByText("Turnos de gastronomía en CABA")).toBeVisible();
    await expect(lateral.getByRole("listitem")).toHaveCount(0);
    await barra.getByRole("link", { name: "Crear cuenta" }).click();
    await expect(page).toHaveURL(/\/register/);
    await expect(page.locator(".acceso-pase-lateral").getByRole("listitem")).toHaveCount(3);
    await expect(page.locator("header").getByRole("link", { name: "Crear cuenta" })).toHaveAttribute("aria-current", "page");
  });
});

test("con sesión, «Confirmá tu email» se ve adentro de la app con el negro de arriba, no con la hoja del acceso", async ({ page }) => {
  await setTheme(page, "light");
  await skipSplash(page);
  await injectSession(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) =>
    r.fulfill(json({ id: "u", email: "n@oido.test", full_name: "Nuevo", role: "worker", status: "activo", is_active: true, is_verified: false })),
  );
  await page.goto("/verificar-email");
  await expect(page.getByRole("heading", { level: 1, name: "Confirmá tu email" })).toHaveClass(/titulo-pantalla/);
  await expect(page.locator(".app-cielo")).toBeVisible();
  await expect(page.locator(".acceso-pase")).toHaveCount(0);
});

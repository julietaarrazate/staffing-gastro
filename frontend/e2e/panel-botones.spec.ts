import { test, expect, type Locator, type Page } from "@playwright/test";
import { blockExternalHosts, elegirPuesto, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * Los botones y los efectos del Panel del comercio (Julieta, 2026-12-27,
 * docs/historial/2026-12-27-panel-botones-claros.md): el botón contesta lo que
 * hizo, el día marcado corre hasta el que se toca y la semana vacía ofrece
 * repetir el último turno (o seguir el que quedó a medio cargar). Reloj fijo: jueves 19/11/2026, 18:30 en Argentina.
 */
const SESSION = { id: "u-e", email: "e@oido.test", full_name: "Julieta Demo", role: "employer", status: "activo", is_active: true, is_verified: true };
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const AHORA = new Date("2026-11-19T18:30:00-03:00");

function turno(id: string, status: string, dia: string, extra: Record<string, unknown> = {}) {
  return {
    id, company_id: "c1", position: "mozo", quantity: 1,
    start_at: `${dia}T12:00:00-03:00`, end_at: `${dia}T17:00:00-03:00`,
    pay_amount: "20000", currency: "ARS", tips: true, meal: false, dress_code: null, urgent: false,
    address: null, city: "Palermo, CABA", latitude: null, longitude: null, title: null, description: null,
    status, worker_profile_id: "wp1", worker_name: "Ana Pérez", created_at: "2026-11-01T12:00:00-03:00",
    company_name: "Bar Lavalle", company_logo_url: null, ...extra,
  };
}

async function abrir(page: Page, turnos: () => unknown[], { relojQuieto = false } = {}) {
  // Con hojas que se abren y cierran varias veces se fija la hora sin parar el reloj.
  if (relojQuieto) await page.clock.setFixedTime(AHORA);
  else await page.clock.install({ time: AHORA });
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(SESSION)));
  await page.route("**/api/v1/shifts/me", (r) => r.fulfill(json(turnos())));
  await page.goto("/shifts");
}

test("el botón contesta: mientras cierra dice «Cerrando…», después «Turno cerrado», y recién ahí ofrece lo que sigue", async ({ page }) => {
  const enCurso = turno("t1", "check_out", "2026-11-19", { check_in_at: "2026-11-19T12:00:00-03:00", check_out_at: "2026-11-19T17:00:00-03:00" });
  let ahora: Record<string, unknown> = enCurso;
  let soltar = () => {};
  const espera = new Promise<void>((listo) => (soltar = listo));
  await abrir(page, () => [ahora]);
  await page.route("**/api/v1/shifts/t1/finish", async (r) => {
    await espera;
    ahora = { ...enCurso, status: "finalizado" };
    await r.fulfill(json(ahora));
  });
  const fila = page.locator('[data-shift-id="t1"]');
  await fila.getByRole("button", { name: "Cerrar turno" }).click();
  await expect(fila.getByText("Cerrando…")).toBeVisible();
  soltar();
  await expect(fila.getByRole("button", { name: "Turno cerrado" })).toBeVisible();
  await expect(fila.getByRole("button", { name: "Marcar como pagado" })).toHaveCount(0);
  await page.clock.runFor(1500);
  await expect(fila.getByRole("button", { name: "Marcar como pagado" })).toBeVisible();
  await expect(fila.getByRole("button", { name: "Turno cerrado" })).toHaveCount(0);
});

test("con la lista lenta, el botón dice qué pasó antes de ofrecer lo que sigue, y el lector también", async ({ page }) => {
  const enCurso = turno("t1", "check_out", "2026-11-19", { check_in_at: "2026-11-19T12:00:00-03:00", check_out_at: "2026-11-19T17:00:00-03:00" });
  let ahora: Record<string, unknown> = enCurso;
  await abrir(page, () => [ahora]);
  const fila = page.locator('[data-shift-id="t1"]');
  await expect(fila.getByRole("button", { name: "Cerrar turno" })).toBeVisible();
  // Desde acá la lista tarda: el servidor ya cerró el turno y la relectura no llega.
  let soltar = () => {};
  const espera = new Promise<void>((listo) => (soltar = listo));
  await page.route("**/api/v1/shifts/me", async (r) => {
    await espera;
    await r.fulfill(json([ahora]));
  });
  await page.route("**/api/v1/shifts/t1/finish", (r) => {
    ahora = { ...enCurso, status: "finalizado" };
    return r.fulfill(json(ahora));
  });
  await fila.getByRole("button", { name: "Cerrar turno" }).click();
  await expect(fila.getByRole("button", { name: "Turno cerrado" })).toBeVisible();
  await expect(page.getByTestId("lo-que-paso")).toHaveText("Turno cerrado");
  await expect(fila.getByRole("button", { name: "Marcar como pagado" })).toHaveCount(0);
  soltar();
  await expect(async () => {
    await page.clock.runFor(1200);
    await expect(fila.getByRole("button", { name: "Marcar como pagado" })).toBeEnabled({ timeout: 300 });
  }).toPass();
  await expect(fila.getByRole("button", { name: "Turno cerrado" })).toHaveCount(0);
  await expect(page.getByTestId("lo-que-paso")).toHaveText("");
});

// Cuántas copias del círculo están corriendo: la animación que arma `useMarcaQueCorre`. Las
// transiciones de CSS no cuentan: con «reducir movimiento» la regla global deja todo cambio de
// estilo en 0,01 ms, y la copia (`::before`) hereda el color que cambia al tocar un día. Esos dos
// parpadeos viven hasta el cuadro siguiente; contarlos hacía fallar la prueba según cuándo mirara.
const correr = (page: Page) =>
  page.evaluate(
    () =>
      document
        .getAnimations()
        .filter((a) => !(a instanceof CSSTransition) && (a.effect as KeyframeEffect).pseudoElement === "::before").length,
  );

test("el círculo del día corre hasta el que se toca", async ({ page }) => {
  await abrir(page, () => [turno("t1", "confirmado", "2026-11-21")]);
  const sabado = page.getByTestId("panel-cielo").getByRole("button", { name: /sábado 21/ });
  await sabado.click();
  await expect(sabado).toHaveAttribute("aria-pressed", "true");
  expect(await correr(page)).toBe(1);
});

test("con «reducir movimiento» el día cambia sin correr", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await abrir(page, () => [turno("t1", "confirmado", "2026-11-21")]);
  const sabado = page.getByTestId("panel-cielo").getByRole("button", { name: /sábado 21/ });
  await sabado.click();
  await expect(sabado).toHaveAttribute("aria-pressed", "true");
  expect(await correr(page)).toBe(0);
});

test("semana sin turnos: «Repetir» abre publicar con los datos del último", async ({ page }) => {
  await abrir(page, () => [turno("viejo", "pagado", "2026-11-05")]);
  const repetir = page.getByTestId("panel-repetir");
  await expect(repetir).toContainText("Mozo/a, como el último");
  await expect(repetir.getByRole("link", { name: "Repetir el último turno: Mozo/a" })).toHaveAttribute("href", "/shifts/new?duplicate=viejo");
});

test("sin ningún turno anterior no se ofrece repetir", async ({ page }) => {
  await abrir(page, () => []);
  await expect(page.getByTestId("panel-cielo")).toBeVisible();
  await expect(page.getByTestId("panel-repetir")).toHaveCount(0);
});

/** Abre «Publicar turno» desde el Panel, sin recargar la pestaña, y espera a que venga como la última vez. */
async function abrirPublicar(page: Page) {
  await page.locator('a[href="/shifts/new"]:visible').first().click();
  await expect(page.locator("#turno-puesto")).toContainText("Mozo/a");
}

const borrador = (page: Page) => page.evaluate(() => window.sessionStorage.getItem("staffya:borrador:publicar-turno"));

async function volverAlPanel(page: Page) {
  await page.goBack();
  await expect(page).toHaveURL(/\/shifts$/);
}

/** Cambia el puesto, como quien deja el turno a medias, y vuelve al Panel. */
async function dejarTurnoAMedias(page: Page) {
  await abrirPublicar(page);
  await elegirPuesto(page, "Bartender");
  await expect.poll(() => borrador(page)).toContain('"bartender"');
  await volverAlPanel(page);
}

async function seOfreceRepetir(page: Page) {
  await expect(page.locator('a[href="/shifts/new?duplicate=viejo"]:visible')).toHaveCount(1);
  await expect(page.getByText(/Dejaste un turno|Seguir con el que dejaste/)).toHaveCount(0);
}

for (const [ancho, alto] of [[390, 844], [1440, 900]]) {
  const compu = ancho >= 1024;

  test(`${ancho}: con un turno a medio cargar se ofrece seguirlo, no «Repetir», y sigue ahí`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    await abrir(page, () => [turno("viejo", "pagado", "2026-11-05")]);
    const repetir = page.locator('a[href="/shifts/new?duplicate=viejo"]:visible');
    await expect(repetir).toHaveCount(1);
    await dejarTurnoAMedias(page);

    const seguir = compu
      ? page.getByRole("link", { name: "Seguir con el que dejaste" })
      : page.getByTestId("panel-repetir").getByRole("link", { name: "Seguir con el turno a medio cargar" });
    await expect(seguir).toHaveAttribute("href", "/shifts/new");
    if (!compu) await expect(page.getByTestId("panel-repetir")).toContainText("Dejaste un turno a medio cargar");
    await expect(repetir).toHaveCount(0);

    await seguir.click();
    await expect(page.locator("#turno-puesto")).toContainText("Bartender");
  });

  test(`${ancho}: con sólo haber abierto «Publicar turno» se sigue ofreciendo «Repetir»`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    await abrir(page, () => [turno("viejo", "pagado", "2026-11-05")]);
    await abrirPublicar(page);
    await volverAlPanel(page);
    await seOfreceRepetir(page);
  });

  test(`${ancho}: abrir una hoja sin elegir, o deshacer lo tocado, no cuenta como a medio cargar`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    await abrir(page, () => [turno("viejo", "pagado", "2026-11-05")], { relojQuieto: true });
    await abrirPublicar(page);
    // Cada hoja se abre y se cierra sin elegir.
    for (const id of ["puesto", "pago", "horario", "palabras"]) {
      await page.locator(`#turno-${id} button`).first().click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    await volverAlPanel(page);
    await seOfreceRepetir(page);

    // Se cambia el puesto y se vuelve al de antes; se escribe y se borra.
    await abrirPublicar(page);
    await elegirPuesto(page, "Bartender");
    await elegirPuesto(page, "Mozo/a");
    await page.locator("#turno-palabras button").click();
    const texto = page.getByPlaceholder(/necesito un mozo/);
    await texto.fill("un mozo");
    await texto.fill("");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await volverAlPanel(page);
    await seOfreceRepetir(page);
  });
}

for (const tema of ["light", "dark"] as const) {
  test(`${tema}: el foco de teclado de la semana se ve sobre el bloque negro`, async ({ page }) => {
    await setTheme(page, tema);
    await abrir(page, () => [turno("t1", "confirmado", "2026-11-21")]);
    const cielo = page.getByTestId("panel-cielo");
    const anterior = cielo.getByRole("button", { name: /^Semana anterior/ });
    // Ida y vuelta con Tab: así el foco es de teclado (`:focus-visible`).
    const enfocar = async (boton: Locator) => {
      await boton.focus();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Shift+Tab");
      await expect(boton).toBeFocused();
      await expect(boton).not.toHaveCSS("outline-style", "none");
      await expect(boton).toHaveCSS("outline-color", "rgb(255, 255, 255)");
    };
    await enfocar(anterior);
    await page.keyboard.press("Enter");
    await enfocar(cielo.getByRole("button", { name: "Volver a esta semana" }));
  });
}

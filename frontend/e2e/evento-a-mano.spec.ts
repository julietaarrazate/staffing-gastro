import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";
import { enDias } from "./mocks";
import { horarioDel, horarioPropio, seguir, sumarPuesto, tituloDePaso } from "./evento-pasos";

/**
 * «Publicar para un evento» hecho a mano (2026-12-27): el total que manda, el
 * día y las horas que se tocan, y el nombre escrito en el bloque negro.
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const EMPLOYER = { id: "user-1", email: "c@oido.test", full_name: "Bar La Esquina", role: "employer", status: "activo", is_active: true, is_verified: true };
const PERFIL = { id: "c1", user_id: "user-1", name: "Bar La Esquina", address: "Honduras 5200, Palermo", city: "Palermo", latitude: -34.5875, longitude: -58.43 };
// Domingo 27 de diciembre de 2026, al mediodía en Argentina.
const AHORA = new Date("2026-12-27T12:00:00-03:00");

async function abrir(page: Page, ancho = 390) {
  const pedidos: Record<string, unknown>[] = [];
  await page.setViewportSize({ width: ancho, height: 844 });
  await page.clock.setFixedTime(AHORA);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => r.fulfill(json(r.request().method() === "GET" ? [] : {})));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(EMPLOYER)));
  await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json(PERFIL)));
  await page.route("**/api/v1/shifts/events", (r) => {
    pedidos.push(r.request().postDataJSON());
    return r.fulfill(json({ event_id: "ev-1", requested: 1, shifts: [{ id: "s" }] }, 201));
  });
  await page.goto("/shifts/new-event");
  await expect(page.getByRole("group", { name: "Tocá un puesto para sumarlo" })).toBeVisible();
  return pedidos;
}

async function alCuando(page: Page) {
  await sumarPuesto(page, /^Mozo/, "15000");
  await seguir(page);
  await expect(tituloDePaso(page)).toHaveText("¿Cuándo y dónde?");
}

const zona = (page: Page) => page.locator("#evento-horario");
const tira = (page: Page) => page.getByRole("group", { name: "Próximos días" });
const motivo = (page: Page) => page.getByTestId("motivo-continuar");
const boton = (page: Page, name: string) => zona(page).getByRole("button", { name, exact: true });

test("el total y las personas se ven grandes y cambian al tocar; sin todos los pagos lo dice", async ({ page }) => {
  await abrir(page);
  const total = page.getByTestId("total-evento");
  await expect(total).toContainText("$0");
  await expect(total).toContainText("0 personas");
  await sumarPuesto(page, /^Mozo/, "15000");
  await page.getByRole("button", { name: "Sumar un mozo" }).click();
  await expect(total).toContainText("$30.000");
  await expect(total).toContainText("en total");
  await expect(total).toContainText("2 personas");
  await expect(page.locator('[aria-live="polite"]', { hasText: "2 personas, $30.000 en total" })).toHaveCount(1);
  await sumarPuesto(page, /^Runner/);
  await expect(total).toContainText("falta un pago");
});

test("el día se elige en la tira, las horas con una franja y con − y +, y sale así al servidor", async ({ page }) => {
  const pedidos = await abrir(page);
  await alCuando(page);
  await expect(tira(page).getByRole("button")).toHaveCount(5);
  await expect(tira(page).getByRole("button").first()).toHaveAccessibleName(/^Hoy 27, domingo 27 de diciembre$/);
  await tira(page).getByRole("button", { name: /^Jue 31/ }).click();
  await expect(tira(page).getByRole("button", { name: /^Jue 31/ })).toHaveAttribute("aria-pressed", "true");
  await expect(zona(page)).toContainText("jueves 31 de diciembre");
  await expect(zona(page)).toContainText("Faltan 4 días");
  await expect(zona(page).getByTestId("hojita")).toHaveText("DIC31");

  await boton(page, "Noche").click();
  await expect(boton(page, "Noche")).toHaveAttribute("aria-pressed", "true");
  await expect(horarioDel(page).entra).toHaveValue("20:00");
  await expect(horarioDel(page).sale).toHaveValue("02:00");
  await expect(page.getByTestId("termina-otro-dia")).toHaveText("Termina el viernes 1 de enero");
  await expect(page.getByTestId("horas-evento")).toContainText("6 horas");

  await boton(page, "Salir media hora después").click();
  await expect(horarioDel(page).sale).toHaveValue("02:30");
  await expect(boton(page, "Noche")).toHaveAttribute("aria-pressed", "false");
  await boton(page, "Entrar media hora antes").click();
  await expect(horarioDel(page).entra).toHaveValue("19:30");
  await expect(page.getByTestId("horas-evento")).toContainText("7 horas");

  await seguir(page);
  await page.getByLabel("Nombre del evento").fill("Fin de año");
  await page.getByRole("button", { name: "Publicar evento" }).click();
  await expect(page.getByRole("heading", { name: /Evento publicado/ })).toBeVisible();
  expect(pedidos[0]).toMatchObject({ start_at: "2026-12-31T19:30:00-03:00", end_at: "2027-01-01T02:30:00-03:00" });
});

test("el selector del teléfono: otro día fuera de la tira y una hora exacta", async ({ page }) => {
  await abrir(page);
  await alCuando(page);
  await expect(horarioDel(page).dia).toHaveAttribute("min", "2026-12-27");
  await horarioDel(page).dia.fill("2027-01-09");
  await expect(zona(page).getByTestId("hojita")).toHaveText("ENE9");
  await expect(tira(page).locator('[aria-pressed="true"]')).toHaveCount(0);
  await horarioDel(page).entra.fill("19:45");
  await horarioDel(page).sale.fill("23:15");
  await expect(zona(page).getByText("19:45", { exact: true })).toBeVisible();
  await expect(page.getByTestId("termina-otro-dia")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Seguir" })).toBeEnabled();
});

test("lo elegido a medias no inventa un horario y no se pierde al recargar", async ({ page }) => {
  await abrir(page);
  await alCuando(page);
  await expect(motivo(page)).toHaveText("Elegí el día del evento para seguir.");
  await tira(page).getByRole("button", { name: /^Mar 29/ }).click();
  await expect(motivo(page)).toHaveText("Elegí a qué hora entran para seguir.");
  await expect(horarioDel(page).entra).toHaveValue("");
  await expect(page.getByRole("button", { name: "Seguir" })).toBeDisabled();

  await page.reload();
  await expect(horarioDel(page).dia).toHaveValue("2026-12-29");
  await horarioDel(page).entra.fill("21:00");
  await expect(motivo(page)).toHaveText("Elegí a qué hora salen para seguir.");
  await page.reload();
  await expect(horarioDel(page).dia).toHaveValue("2026-12-29");
  await expect(horarioDel(page).entra).toHaveValue("21:00");
  await expect(horarioDel(page).sale).toHaveValue("");
});

test("las horas sin día también se conservan", async ({ page }) => {
  await abrir(page);
  await alCuando(page);
  await boton(page, "Tarde").click();
  await expect(motivo(page)).toHaveText("Elegí el día del evento para seguir.");
  await page.reload();
  await expect(horarioDel(page).entra).toHaveValue("16:00");
  await expect(horarioDel(page).sale).toHaveValue("20:00");
  await expect(horarioDel(page).dia).toHaveValue("");
});

test("el nombre se escribe en el bloque negro y los extras son fichas que se tocan", async ({ page }) => {
  const pedidos = await abrir(page);
  await alCuando(page);
  await tira(page).getByRole("button", { name: /^Jue 31/ }).click();
  await boton(page, "Noche").click();
  await seguir(page);
  const nombre = page.getByLabel("Nombre del evento");
  await expect(nombre).toHaveAttribute("placeholder", "Ponele nombre");
  await nombre.fill("Fin de año");
  await nombre.press("Enter");
  await expect(nombre).toHaveValue("Fin de año");
  const comida = page.getByRole("switch", { name: "Incluye comida del personal" });
  await expect(comida).toContainText("Comida del personal");
  await comida.click();
  await expect(comida).toHaveAttribute("aria-checked", "true");
  await page.getByLabel("Vestimenta (opcional)").fill("Camisa negra");
  await page.getByRole("button", { name: "Publicar evento" }).click();
  await expect(page.getByRole("heading", { name: /Evento publicado/ })).toBeVisible();
  expect(pedidos[0]).toMatchObject({ name: "Fin de año", meal: true, tips: false, dress_code: "Camisa negra" });
});

test("en la compu el total está en el Resumen y el bloque negro no lo repite", async ({ page }) => {
  await abrir(page, 1280);
  await sumarPuesto(page, /^Mozo/, "15000");
  await expect(page.getByTestId("publicar-costado").getByTestId("comanda-total")).toContainText("$15.000");
  await expect(page.getByTestId("total-evento")).toBeHidden();
});

test("un año de cinco cifras o un borrador con la fecha rota no tiran la pantalla", async ({ page }) => {
  await abrir(page);
  await alCuando(page);
  await expect(horarioDel(page).dia).toHaveAttribute("max", "9999-12-31");
  await horarioDel(page).dia.fill("20277-01-09");
  await expect(zona(page)).toContainText("Elegí el día");
  await boton(page, "Noche").click();
  await expect(motivo(page)).toHaveText("Elegí el día del evento para seguir.");

  await page.evaluate(() => {
    const clave = "staffya:borrador:publicar-evento";
    const b = JSON.parse(sessionStorage.getItem(clave)!);
    Object.assign(b, { startAt: "20277-01-09T20:00", endAt: "20277-01-10T02:00", medias: { dia: "roto", entra: "99:99", sale: "02:00" } });
    // Al recargar, la pantalla no puede pisarlo antes de leerlo.
    const poner = sessionStorage.setItem.bind(sessionStorage);
    poner(clave, JSON.stringify(b));
    sessionStorage.setItem = () => {};
  });
  await page.reload();
  await expect(zona(page)).toContainText("Elegí el día");
  await expect(horarioDel(page).entra).toHaveValue("");
  await expect(horarioDel(page).sale).toHaveValue("02:00");
  await expect(page.getByText("Algo salió mal")).toHaveCount(0);
});

test("con un pago sin cargar no se muestra ni se anuncia un total parcial", async ({ page }) => {
  await abrir(page);
  await sumarPuesto(page, /^Mozo/, "15000");
  await sumarPuesto(page, /^Runner/);
  await expect(page.getByTestId("total-evento")).not.toContainText("$15.000");
  await expect(page.locator('p[aria-live="polite"][aria-atomic="true"]')).toHaveText("2 personas, Falta el pago de Runner");
});

test("el último paso dice qué pago falta en vez de un total parcial", async ({ page }) => {
  await page.addInitScript(
    (draft) => sessionStorage.setItem("staffya_ai_event_draft", draft),
    JSON.stringify({
      event_positions: [
        { position: "mozo", quantity: 4, pay_amount: "30000", missing: [], assumptions: [] },
        { position: "bartender", quantity: 1, pay_amount: null, missing: [], assumptions: [] },
      ],
      start_at: `${enDias(30, "21:00")}:00-03:00`,
      end_at: null,
      pay_amount: null,
      urgent: false,
      tips: false,
      meal: false,
    })
  );
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => r.fulfill(json([])));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(EMPLOYER)));
  await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json(PERFIL)));
  await page.goto("/shifts/new-event?ai=1");
  const total = page.getByTestId("total-evento");
  await expect(total).toContainText("Falta el pago de Bartender");
  await expect(total).toContainText("5 personas");
  await expect(total).not.toContainText("$");
});

test("«−» y «+» de «Entra» cruzan la medianoche llevando el día, también en un puesto", async ({ page }) => {
  await abrir(page);
  await alCuando(page);
  await horarioDel(page).dia.fill("2026-12-31");
  await horarioDel(page).entra.fill("00:00");
  await horarioDel(page).sale.fill("06:00");
  await boton(page, "Entrar media hora antes").click();
  await expect(horarioDel(page).entra).toHaveValue("23:30");
  await expect(horarioDel(page).dia).toHaveValue("2026-12-30");
  await expect(page.getByTestId("horas-evento")).toContainText("6,5");
  await boton(page, "Entrar media hora después").click();
  await expect(horarioDel(page).dia).toHaveValue("2026-12-31");
  await expect(horarioDel(page).entra).toHaveValue("00:00");

  await page.getByRole("button", { name: /^Otro horario para Mozo/ }).click();
  await page.getByRole("button", { name: "Entrar media hora antes, Mozo/a" }).click();
  await expect(horarioPropio(page).dia).toHaveValue("2026-12-30");
  await expect(horarioPropio(page).entra).toHaveValue("23:30");
  await expect(horarioDel(page).dia).toHaveValue("2026-12-31");
  await expect(page.getByTestId("otro-dia")).toContainText("miércoles 30");

  // Antes de hoy: el error de siempre.
  await horarioDel(page).dia.fill("2026-12-27");
  await horarioDel(page).entra.fill("00:00");
  await boton(page, "Entrar media hora antes").click();
  await expect(horarioDel(page).dia).toHaveValue("2026-12-26");
  await expect(zona(page).getByRole("alert").first()).toContainText("Ese inicio ya pasó");
});

test("«Sale» cruzando la hora de entrada: la duración nunca salta sin que se vea", async ({ page }) => {
  await abrir(page);
  await alCuando(page);
  await horarioDel(page).dia.fill("2026-12-31");
  await horarioDel(page).entra.fill("20:00");
  await horarioDel(page).sale.fill("20:30");
  const error = zona(page).getByRole("alert");
  await boton(page, "Salir media hora antes").click();
  await expect(error).toContainText("distinto");
  await boton(page, "Salir media hora antes").click();
  await expect(error).toContainText("16 horas");
  await expect(page.getByTestId("termina-otro-dia")).toBeVisible();
  await expect(page.getByRole("button", { name: "Seguir" })).toBeDisabled();
});

test("al volver a la pantalla después de medianoche, «Hoy» es el día nuevo", async ({ page }) => {
  await abrir(page);
  await alCuando(page);
  const primero = tira(page).getByRole("button").first();
  await expect(primero).toHaveAccessibleName(/^Hoy 27,/);
  await page.clock.setFixedTime(new Date("2026-12-28T00:05:00-03:00"));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(primero).toHaveAccessibleName(/^Hoy 28,/);
  await expect(horarioDel(page).dia).toHaveAttribute("min", "2026-12-28");
});

test("a 320 de ancho las tres franjas entran en un renglón", async ({ page }) => {
  await abrir(page, 320);
  await alCuando(page);
  const arribas = await zona(page)
    .getByRole("group", { name: "Horarios de siempre" })
    .getByRole("button")
    .evaluateAll((botones) => botones.map((b) => Math.round(b.getBoundingClientRect().top)));
  expect(new Set(arribas).size).toBe(1);
});

test("en oscuro la ficha elegida de Mozo/a es blanca y las demás llevan su tono", async ({ page }) => {
  await abrir(page);
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  await sumarPuesto(page, /^Mozo/, "15000");
  await sumarPuesto(page, /^Bartender/, "18000");
  const colores = (selector: string) =>
    page.locator(selector).evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color]);
  expect(await colores("#chip-mozo")).toEqual(["rgb(255, 255, 255)", "rgb(10, 10, 10)"]);
  expect((await colores("#chip-bartender"))[1]).toBe("rgb(255, 255, 255)");
  await expect(page.getByTestId("renglon-puesto").first().locator('[data-oficio="mozo"]')).toHaveCSS(
    "background-color",
    "rgb(10, 10, 10)"
  );
});

test("en la compu las fichas llenan el ancho y adentro de la tarjeta no hay otra caja con sombra", async ({ page }) => {
  await abrir(page, 1280);
  await sumarPuesto(page, /^Mozo/, "15000");
  const grupo = (await page.getByRole("group", { name: "Tocá un puesto para sumarlo" }).boundingBox())!;
  const ultima = (await page.locator("#chip-cajero").boundingBox())!;
  expect(grupo.x + grupo.width - (ultima.x + ultima.width)).toBeLessThanOrEqual(4);
  const sombra = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).boxShadow);
  expect(await sombra('[data-testid="renglon-puesto"]')).toBe("none");
  expect(await sombra("#chip-runner")).toBe("none");
  // El título del paso queda para el lector de pantalla; a la vista, un solo texto.
  await expect(page.getByText("Tocá un puesto para sumarlo a tu evento", { exact: false })).toHaveCount(0);

  await seguir(page);
  await horarioDel(page).dia.fill("2026-12-31");
  await boton(page, "Noche").click();
  expect(await sombra('ul[aria-label="Horario de cada puesto"]')).toBe("none");
});

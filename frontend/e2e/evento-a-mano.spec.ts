import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";
import { horarioDel, seguir, sumarPuesto, tituloDePaso } from "./evento-pasos";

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

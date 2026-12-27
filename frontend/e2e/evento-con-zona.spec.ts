import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash, enDias } from "./mocks";
import {
  abrirLugar,
  alUltimoPaso,
  armar,
  cerrarHoja,
  elegirBarrio,
  hastaElUltimoPaso,
  hoja,
  ponerHorario,
  renglonDe,
  sumarPuesto,
  tituloDePaso,
} from "./evento-pasos";

/**
 * Publicar para un evento (`/shifts/new-event`) no sale sin zona.
 *
 * Antes el formulario no precargaba el local ni exigía zona: el alta
 * respondía 201 con ciudad y coordenadas vacías, el panel mostraba
 * «Ubicación a confirmar» y ningún trabajador cercano recibía el aviso
 * (hallazgo U058 de la prueba de punta a punta, 2026-11-13).
 *
 * Ahora arranca en el local del comercio (igual que el asistente de turno),
 * deja cambiarlo, y sin zona el botón queda deshabilitado con una línea que
 * dice qué falta. La zona se pide en el primer paso, con el resto del armado, y
 * sin ella no se sigue.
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

const LOCAL = {
  id: "company-1",
  user_id: "user-1",
  name: "Bar La Esquina",
  address: "Honduras 5200, Palermo",
  city: "Palermo",
  latitude: -34.5875,
  longitude: -58.43,
};

type Cuerpo = Record<string, unknown>;

async function abrirFormulario(page: Page, perfil: Cuerpo | null, ruta = "/shifts/new-event") {
  const publicados: Cuerpo[] = [];
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
      : route.continue()
  );
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(EMPLOYER) })
  );
  await page.route("**/api/v1/companies/me/profile", (route) =>
    perfil
      ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(perfil) })
      : route.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({ detail: "Todavía no cargaste tu local" }),
        })
  );
  await page.route("**/api/v1/shifts/events", (route) => {
    publicados.push(route.request().postDataJSON());
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ event_id: "ev-1", requested: 1, shifts: [{ id: "s-1" }] }),
    });
  });
  await page.goto(ruta);
  return publicados;
}

const publicar = (page: Page) => page.getByRole("button", { name: "Publicar evento" });

const seguirBoton = (page: Page) => page.getByRole("button", { name: "Seguir" });
const PIDE_ZONA = "Elegí la zona del evento para seguir.";

test("con local cargado: toma su zona, la muestra y publica con ella", async ({ page }) => {
  const publicados = await abrirFormulario(page, LOCAL);
  await armar(page);
  await expect(page.getByText("Honduras 5200, Palermo").first()).toBeVisible();
  await expect(page.locator("#evento-zona")).toContainText("En tu local");

  await alUltimoPaso(page);
  await expect(publicar(page)).toBeEnabled();
  await publicar(page).click();

  await expect(page.getByText("¡Evento publicado!")).toBeVisible();
  expect(publicados).toHaveLength(1);
  // En el local, el evento lleva la dirección escrita (J11a, 2026-12-27).
  expect(publicados[0]).toMatchObject({ address: "Honduras 5200, Palermo", city: "Palermo", latitude: -34.5875, longitude: -58.43 });
});

test("más de 25 personas en total (pedido del asistente): no deja publicar y dice por qué", async ({ page }) => {
  // Con «+» no se puede pasar de 25: sólo un pedido del asistente puede traer más.
  const rol = (position: string, quantity: number) => ({ position, quantity, pay_amount: "30000", missing: [], assumptions: [] });
  await page.addInitScript(
    (draft) => {
      if (sessionStorage.getItem("pedido-puesto")) return;
      sessionStorage.setItem("pedido-puesto", "1");
      sessionStorage.setItem("staffya_ai_event_draft", draft);
    },
    JSON.stringify({ event_positions: [rol("mozo", 15), rol("bartender", 10), rol("runner", 1)], start_at: `${enDias(30, "21:00")}:00-03:00`, end_at: `${enDias(31, "04:00")}:00-03:00`, pay_amount: null, urgent: false, tips: false, meal: false })
  );
  const publicados = await abrirFormulario(page, LOCAL, "/shifts/new-event?ai=1");
  await page.getByLabel("Nombre del evento").fill("Boda Martínez");
  await expect(publicar(page)).toBeDisabled();
  // (El freno al doble toque puede comerse el primero.)
  await expect(async () => {
    await page.getByRole("button", { name: "Editar puesto" }).first().click({ timeout: 1000 });
    await expect(hoja(page, "Mozo/a")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await cerrarHoja(page);
  await expect(tituloDePaso(page)).toHaveText("¿Qué necesitás?");
  await expect(page.getByText("Un evento puede tener hasta 25 personas en total.").first()).toBeVisible();

  // Con 25 justos, sí.
  await renglonDe(page, "Runner").click();
  await hoja(page, "Runner").getByRole("button", { name: "Sacar del evento" }).click();
  await page.getByRole("button", { name: "Volver al chequeo" }).click();
  await page.getByRole("switch", { name: "Está todo bien" }).click();
  await publicar(page).click();
  await page.getByRole("button", { name: "Sí, publicar" }).click();
  await expect(page.getByText("¡Evento publicado!")).toBeVisible();
  expect(publicados).toHaveLength(1);
  expect((publicados[0].roles as { count: number }[]).map((r) => r.count)).toEqual([15, 10]);
});

test("el pago de cada puesto con coma se redondea al peso", async ({ page }) => {
  const publicados = await abrirFormulario(page, LOCAL);
  await page.locator("#evento-puestos button").click();
  const caja = hoja(page, "Sumar un puesto");
  await caja.getByRole("button", { name: /^Mozo/ }).click();
  const pago = caja.getByPlaceholder("25.000");
  await pago.pressSequentially("15000,50");
  await pago.blur();
  await expect(pago).toHaveValue("15.001");
  await caja.getByRole("button", { name: "Sumar al evento" }).click();
  await ponerHorario(page, enDias(30, "21:00"), enDias(31, "04:00"));
  await alUltimoPaso(page);
  await publicar(page).click();

  await expect(page.getByText("¡Evento publicado!")).toBeVisible();
  expect(publicados[0]).toMatchObject({ roles: [{ pay_amount: "15001" }] });
});

test("con local cargado: se puede cambiar la zona y se publica la elegida", async ({ page }) => {
  const publicados = await abrirFormulario(page, LOCAL);
  await armar(page);
  await expect(page.getByText("Honduras 5200, Palermo").first()).toBeVisible();
  await elegirBarrio(page, "Almagro");
  await alUltimoPaso(page);
  await publicar(page).click();

  await expect(page.getByText("¡Evento publicado!")).toBeVisible();
  // Con sólo el barrio no hay dirección: no se manda la del local.
  expect(publicados[0]).toMatchObject({ address: null, city: "Almagro, CABA", latitude: -34.6106, longitude: -58.4214 });
});

test("sin local cargado: pide elegir zona, no publica hasta tenerla y ofrece cargar el local", async ({
  page,
}) => {
  const publicados = await abrirFormulario(page, null);
  await armar(page);

  // Todo lo demás está completo y aun así no se puede seguir: falta la zona.
  await expect(page.getByText(PIDE_ZONA)).toBeVisible();
  await expect(seguirBoton(page)).toBeDisabled();
  const caja = await abrirLugar(page);
  await expect(caja.getByRole("link", { name: "Cargá tu local" })).toHaveAttribute("href", "/profile/edit");
  // Pedir la zona no es un error: no hay mensaje de falla.
  await expect(page.getByText(/no se pudo|error/i)).toHaveCount(0);

  await caja.getByRole("radio", { name: "Palermo", exact: true }).check();
  await cerrarHoja(page);
  await expect(seguirBoton(page)).toBeEnabled();
  await expect(page.getByText(PIDE_ZONA)).toHaveCount(0);
  await alUltimoPaso(page);
  await publicar(page).click();

  await expect(page.getByText("¡Evento publicado!")).toBeVisible();
  expect(publicados[0].city).toBe("Palermo, CABA");
  expect(publicados[0].latitude).not.toBeNull();
  expect(publicados[0].longitude).not.toBeNull();
});

test("local sin coordenadas: se trata como sin zona", async ({ page }) => {
  await abrirFormulario(page, { ...LOCAL, latitude: null, longitude: null });
  await armar(page);
  await expect(seguirBoton(page)).toBeDisabled();
  await expect(page.getByText(PIDE_ZONA)).toBeVisible();
});

test("local con punto en el mapa pero sin ciudad: se trata como sin zona y no deja seguir", async ({
  page,
}) => {
  const publicados = await abrirFormulario(page, { ...LOCAL, city: null });
  await armar(page);
  // No se publica un evento que el panel mostraría como «Ubicación a confirmar».
  await expect(seguirBoton(page)).toBeDisabled();
  await expect(page.getByText(PIDE_ZONA)).toBeVisible();

  await elegirBarrio(page, "Palermo");
  await alUltimoPaso(page);
  await publicar(page).click();
  await expect(page.getByText("¡Evento publicado!")).toBeVisible();
  expect(publicados[0].city).toBe("Palermo, CABA");
});

test("con local: abrir «Lugar» sin elegir otra zona deja la del local", async ({ page }) => {
  await abrirFormulario(page, LOCAL);
  await armar(page);
  await abrirLugar(page);
  await cerrarHoja(page);
  await expect(page.locator("#evento-zona")).toContainText("En tu local");
  await expect(seguirBoton(page)).toBeEnabled();
});

test("con local: elegir la primera zona no rehace la hoja ni saca el foco, y se puede volver al local", async ({ page }) => {
  await abrirFormulario(page, LOCAL);
  await armar(page);
  const caja = await abrirLugar(page);
  const almagro = caja.getByRole("radio", { name: "Almagro", exact: true });
  await almagro.evaluate((el) => ((el as HTMLElement & { marca?: boolean }).marca = true));
  await almagro.focus();
  await page.keyboard.press("Space");
  await expect(almagro).toBeChecked();
  await expect(almagro).toBeFocused();
  expect(await almagro.evaluate((el) => (el as HTMLElement & { marca?: boolean }).marca)).toBe(true);
  await caja.getByRole("button", { name: /Usar mi local/ }).click();
  await expect(caja).toHaveCount(0);
  await expect(page.locator("#evento-zona")).toContainText("En tu local");
});

test("si el servidor rechaza por falta de zona, el cartel dice por qué", async ({ page }) => {
  await abrirFormulario(page, LOCAL);
  await page.route("**/api/v1/shifts/events", (route) =>
    route.fulfill({
      status: 422,
      contentType: "application/json",
      body: JSON.stringify({
        detail: [{ type: "zona_requerida", loc: ["body"], msg: "Elegí la zona del evento: sin eso no avisamos." }],
      }),
    })
  );
  await hastaElUltimoPaso(page);
  await publicar(page).click();
  await expect(page.getByText("Elegí la zona del evento: sin eso no avisamos.")).toBeVisible();
  await expect(tituloDePaso(page)).toHaveText("¿Qué necesitás?");
  await expect(page.getByText("Error inesperado")).toHaveCount(0);
});

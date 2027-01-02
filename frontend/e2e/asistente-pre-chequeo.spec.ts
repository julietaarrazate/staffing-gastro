import { test, expect, type Page } from "@playwright/test";
import {
  blockExternalHosts,
  enDias,
  injectSession,
  isoEnDias,
  mockEmptyNotifications,
  setTheme,
  skipSplash,
} from "./mocks";
import { deContrato } from "./contrato";
import { ponerHorario, seguir, sumarPuesto } from "./evento-pasos";
import { LOCAL as DEL_COMERCIO, mockLocales } from "./turno-pasos";

/**
 * El asistente como intérprete (2026-12-19): lo que carga el asistente cae en
 * un CHEQUEO PREVIO («Revisá lo que cargó el asistente», «Lo que supuse»,
 * «Falta completar», «Editar» por dato) y no se publica sin las dos
 * confirmaciones: «Está todo bien» y la confirmación final con el resumen en
 * una línea. Turno, turno repetido y evento (con horario y pago por rol). Del
 * lado del trabajador, el día pedido llega al Inicio. Y el contador de
 * consultas que quedan hoy.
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
  id: "c1",
  name: "Bar La Esquina",
  category: "bar",
  description: null,
  address: "Gorriti 5000",
  city: "Palermo",
  latitude: -34.58,
  longitude: -58.43,
  logo_url: null,
  cover_photo_url: null,
};
const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});
const CAPTURAS = process.env.ASIS_CAPTURAS;

function respuesta(overrides: Record<string, unknown>) {
  return {
    intent: "desconocido",
    message: null,
    position: null,
    start_at: null,
    end_at: null,
    pay_amount: null,
    urgent: null,
    meal: null,
    tips: null,
    dress_code: null,
    event_positions: null,
    query_summary: null,
    query_count: null,
    query_tab: null,
    search_position: null,
    matched_shift_id: null,
    verification_full_name: null,
    verification_verified: null,
    ...overrides,
  };
}

async function comercio(page: Page, tema: "light" | "dark" = "light") {
  await setTheme(page, tema);
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (route) =>
    route.fulfill(json(route.request().method() === "GET" ? [] : {}))
  );
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (route) => route.fulfill(json(EMPLOYER)));
  await page.route("**/api/v1/companies/me/profile", (route) => route.fulfill(json(LOCAL)));
  await page.route("**/api/v1/assistant/quota", (route) =>
    route.fulfill(json({ remaining_today: 60, daily_limit: 60 }))
  );
  await mockLocales(page, { locales: [{ ...DEL_COMERCIO, address: "Gorriti 5000" }] });
}

/** Le pide algo al asistente en `/assistant`, con la respuesta ya simulada. */
async function pedir(page: Page, body: Record<string, unknown>) {
  await page.route("**/api/v1/assistant/query", (route) => route.fulfill(json(body)));
  await page.goto("/assistant");
  await page.getByPlaceholder("Ej: necesito un mozo el sábado a la noche, se paga 45000").fill("pedido");
  await page.getByRole("button", { name: "Enviar" }).click();
}

const chequeo = (page: Page) => page.getByTestId("pre-chequeo");
/** «Editar» espera el segundo que sigue a un cambio de paso (`useTapGuard`). */
async function editarPago(page: Page) {
  await expect(async () => {
    await page.getByRole("button", { name: "Editar pago" }).click({ timeout: 1000 });
    await expect(page.getByRole("dialog", { name: "Pago por el turno" })).toBeVisible({ timeout: 500 });
  }).toPass();
}
async function volverDelPago(page: Page) {
  await page.getByRole("dialog").getByRole("button", { name: "Listo" }).click();
  await page.getByRole("button", { name: "Volver al chequeo" }).click();
}
const estaTodoBien = (page: Page) => page.getByRole("switch", { name: "Está todo bien" });

test("turno: chequeo previo con lo que se supuso, y no se publica sin las dos confirmaciones", async ({ page }) => {
  await comercio(page);
  const pedidos: string[] = [];
  await page.route("**/api/v1/shifts", (r) => {
    if (r.request().method() !== "POST") return r.fulfill(json([]));
    pedidos.push("crear");
    return r.fulfill(json({ id: "s-1" }, 201));
  });
  await page.route("**/api/v1/shifts/s-1/publish", (r) => {
    pedidos.push("publicar");
    return r.fulfill(json({}));
  });
  await pedir(
    page,
    respuesta({
      intent: "crear_turno",
      position: "mozo",
      start_at: isoEnDias(3, "18:00"),
      end_at: isoEnDias(4, "00:00"),
      pay_amount: "45000",
      urgent: false,
      meal: true,
      tips: true,
      missing: [],
      assumptions: ['Entendí 18:00 (dijiste "a las 6")', "Calculé el fin: 00:00 del día siguiente (6 horas)"],
      remaining_today: 59,
    })
  );

  await expect(page).toHaveURL(/\/shifts\/new\?paso=1/);
  await expect(chequeo(page)).toBeVisible();
  await expect(chequeo(page)).toContainText("Mozo/a");
  await expect(chequeo(page)).toContainText("18:00");
  await expect(page.getByTestId("pre-chequeo").locator("dl")).toContainText("00:00 del día siguiente");
  await expect(chequeo(page)).toContainText("$45.000");
  await expect(chequeo(page)).toContainText("Comida del personal");
  await expect(chequeo(page)).toContainText("Gorriti 5000");
  const supuestos = page.getByTestId("pre-chequeo-supuestos");
  await expect(supuestos).toContainText("Lo que supuse");
  await expect(supuestos).toContainText('Entendí 18:00 (dijiste "a las 6")');
  await expect(page.getByTestId("pre-chequeo-faltan")).toHaveCount(0);

  // Primera confirmación: sin «Está todo bien», «Publicar turno» está apagado.
  const publicar = page.getByRole("button", { name: "Publicar turno" });
  await expect(publicar).toBeDisabled();
  await expect(page.getByTestId("motivo-publicar")).toHaveText("Marcá «Está todo bien» para publicar.");
  await estaTodoBien(page).click();
  await expect(estaTodoBien(page)).toHaveAttribute("aria-checked", "true");
  await expect(publicar).toBeEnabled();
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/turno-chequeo-light.png`, fullPage: true });

  // Segunda confirmación: el resumen en una línea. Todavía no salió ningún pedido.
  await publicar.click();
  const dialogo = page.getByRole("dialog", { name: "¿Publicamos este turno?" });
  await expect(dialogo).toBeVisible();
  await expect(dialogo.getByTestId("confirmar-resumen")).toContainText(/Mozo\/a · .*18:00 → 00:00 · \$45\.000/);
  expect(pedidos).toEqual([]);
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/turno-confirmar-light.png` });

  // «Volver a revisar» no publica.
  await dialogo.getByRole("button", { name: "Volver a revisar" }).click();
  await expect(dialogo).toHaveCount(0);
  expect(pedidos).toEqual([]);

  await publicar.click();
  await page.getByRole("dialog", { name: "¿Publicamos este turno?" }).getByRole("button", { name: "Sí, publicar" }).click();
  await expect.poll(() => pedidos).toEqual(["crear", "publicar"]);
});

test("turno con faltantes: no se puede confirmar hasta completarlos; «Editar» lleva al paso y vuelve al chequeo", async ({ page }) => {
  await comercio(page);
  await pedir(
    page,
    respuesta({
      intent: "crear_turno",
      position: "mozo",
      start_at: isoEnDias(3, "20:00"),
      end_at: isoEnDias(4, "02:00"),
      pay_amount: null,
      urgent: false,
      meal: false,
      tips: true,
      missing: ["cuánto se paga"],
      assumptions: [],
    })
  );
  await expect(chequeo(page)).toBeVisible();
  const faltan = page.getByTestId("pre-chequeo-faltan");
  await expect(faltan).toContainText("Falta completar");
  await expect(faltan).toContainText("El pago");
  await expect(estaTodoBien(page)).toBeDisabled();
  await expect(page.getByRole("button", { name: "Publicar turno" })).toBeDisabled();
  await expect(page.getByTestId("motivo-publicar")).toHaveText("Completá lo que falta para publicar.");

  await editarPago(page);
  await page.getByPlaceholder("48.000").fill("50000");
  await volverDelPago(page);

  await expect(chequeo(page)).toContainText("$50.000");
  await expect(page.getByTestId("pre-chequeo-faltan")).toHaveCount(0);
  await expect(estaTodoBien(page)).toBeEnabled();
  await estaTodoBien(page).click();
  await expect(page.getByRole("button", { name: "Publicar turno" })).toBeEnabled();

  // Cambiar un dato después de confirmar pide confirmarlo de nuevo.
  await editarPago(page);
  await page.getByPlaceholder("48.000").fill("52000");
  await volverDelPago(page);
  await expect(estaTodoBien(page)).toHaveAttribute("aria-checked", "false");
  await expect(page.getByRole("button", { name: "Publicar turno" })).toBeDisabled();

  // Una recarga no saltea el chequeo. La dirección cambia un instante después
  // que la pantalla: se la espera, o la recarga cae en el primer paso.
  await expect(page).toHaveURL(/\/shifts\/new\?paso=1$/);
  await page.reload();
  await expect(chequeo(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Publicar turno" })).toBeDisabled();

  // Y si la recarga cae en el primer paso (la dirección todavía sin `?paso=`),
  // «Seguir» lleva al chequeo: tampoco se saltea.
  await page.goto("/shifts/new");
  await page.getByRole("button", { name: "Seguir" }).click();
  await expect(chequeo(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Publicar turno" })).toBeDisabled();
});

test("repetir_turno: abre el mismo borrador, con el aviso de qué turno se repitió", async ({ page }) => {
  await comercio(page);
  await pedir(
    page,
    respuesta({
      intent: "repetir_turno",
      message: "Armé un borrador igual a tu turno de Mozo/a para mañana, de 20:00 a 02:00. Revisalo antes de publicar.",
      position: "mozo",
      start_at: isoEnDias(1, "20:00"),
      end_at: isoEnDias(2, "02:00"),
      pay_amount: "70000.00",
      urgent: false,
      meal: true,
      tips: true,
      dress_code: "Camisa negra",
      missing: [],
      assumptions: ["Copié tu turno de Mozo/a del sábado 12/12, de 20:00 a 02:00", "Mantuve el horario: de 20:00 a 02:00"],
      repeated_from_shift_id: "s-viejo",
    })
  );
  await expect(page).toHaveURL(/\/shifts\/new\?paso=1/);
  await expect(page.getByTestId("pre-chequeo-aviso")).toContainText("Armé un borrador igual a tu turno de Mozo/a");
  await expect(page.getByTestId("pre-chequeo-supuestos")).toContainText("Copié tu turno de Mozo/a del sábado 12/12");
  await expect(chequeo(page)).toContainText("$70.000");
  await expect(chequeo(page)).toContainText("Vestimenta: Camisa negra");
  await expect(page.getByRole("button", { name: "Publicar turno" })).toBeDisabled();
});

const EVENTO = () =>
  respuesta({
    intent: "crear_evento",
    start_at: isoEnDias(5, "20:00"),
    end_at: isoEnDias(6, "02:00"),
    pay_amount: "40000",
    urgent: false,
    meal: false,
    tips: true,
    missing: [],
    assumptions: ["No dijiste el día: lo tomé para el sábado"],
    event_positions: [
      {
        position: "mozo",
        quantity: 4,
        start_at: isoEnDias(5, "20:00"),
        end_at: isoEnDias(6, "02:00"),
        pay_amount: "40000",
        missing: [],
        assumptions: ["No dijiste el día: lo tomé para el sábado"],
      },
      {
        position: "bartender",
        quantity: 2,
        start_at: isoEnDias(5, "18:00"),
        end_at: isoEnDias(6, "02:00"),
        pay_amount: "50000",
        missing: [],
        assumptions: ['Entendí 18:00 (dijiste "a las 6")'],
      },
    ],
  });

test("evento: cada rol con su horario y su pago, chequeo previo y doble confirmación", async ({ page }) => {
  await comercio(page);
  let cuerpo: { roles: Record<string, unknown>[] } | null = null;
  await page.route("**/api/v1/shifts/events", (r) => {
    cuerpo = r.request().postDataJSON();
    return r.fulfill(json({ event_id: "e-1", requested: 6, shifts: new Array(6).fill({ id: "s" }) }, 201));
  });
  await pedir(page, EVENTO());

  await expect(page).toHaveURL(/\/shifts\/new-event/);
  await expect(chequeo(page)).toBeVisible();
  await expect(chequeo(page)).toContainText("4 × Mozo/a");
  await expect(chequeo(page)).toContainText("Horario del evento · $40.000 por persona");
  await expect(chequeo(page)).toContainText("2 × Bartender");
  await expect(chequeo(page)).toContainText(/Horario propio: \S+ \d+ · 18:00 → 02:00 · \$50\.000 por persona/);
  await expect(page.getByTestId("pre-chequeo-supuestos")).toContainText('Bartender: Entendí 18:00 (dijiste "a las 6")');
  // El asistente no pone nombre al evento: falta, y no se puede confirmar.
  await expect(page.getByTestId("pre-chequeo-faltan")).toContainText("El nombre del evento");
  await expect(estaTodoBien(page)).toBeDisabled();
  const publicar = page.getByRole("button", { name: "Publicar evento" });
  await expect(publicar).toBeDisabled();

  // El nombre está en el mismo paso: «Editar» lleva al campo.
  await page.getByRole("button", { name: "Editar nombre" }).click();
  await expect(page.getByLabel("Nombre del evento")).toBeFocused();
  await page.getByLabel("Nombre del evento").fill("Casamiento Pérez");

  // «Editar día» abre el paso del horario (ahí están los propios); el botón
  // vuelve al chequeo y no publica.
  await page.getByRole("button", { name: "Editar día" }).click();
  await expect(chequeo(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Publicar evento" })).toHaveCount(0);
  await expect(page.locator('li[id^="rol-"]').filter({ hasText: "Bartender" })).toContainText(/entra .*18:00/);
  // Sólo ése tiene horario propio.
  await expect(page.locator('li[id^="rol-"]').filter({ hasText: /entra / })).toHaveCount(1);
  await page.getByRole("button", { name: "Volver al chequeo" }).click();

  await expect(chequeo(page)).toContainText("Casamiento Pérez");
  await expect(page.getByTestId("pre-chequeo-faltan")).toHaveCount(0);
  await estaTodoBien(page).click();
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/evento-chequeo-light.png`, fullPage: true });
  await publicar.click();
  const dialogo = page.getByRole("dialog", { name: "¿Publicamos este evento?" });
  await expect(dialogo.getByTestId("confirmar-resumen")).toContainText(/Casamiento Pérez · 6 personas · .*20:00 → 02:00 · \$260\.000 en pagos/);
  expect(cuerpo).toBeNull();
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/evento-confirmar-light.png` });
  await dialogo.getByRole("button", { name: "Sí, publicar" }).click();

  await expect.poll(() => cuerpo).not.toBeNull();
  const [mozos, bartenders] = cuerpo!.roles;
  expect(mozos).toEqual({ position: "mozo", count: 4, pay_amount: "40000" });
  expect(bartenders).toMatchObject({
    position: "bartender",
    count: 2,
    pay_amount: "50000",
    start_at: isoEnDias(5, "18:00"),
    end_at: isoEnDias(6, "02:00"),
  });
  await expect(page.getByRole("heading", { name: "¡Evento publicado!" })).toBeVisible();
});

test("sin asistente, el evento se publica como siempre (sin chequeo ni confirmaciones de más)", async ({ page }) => {
  await comercio(page);
  let publicado = false;
  await page.route("**/api/v1/shifts/events", (r) => {
    publicado = true;
    return r.fulfill(json({ event_id: "e-1", requested: 1, shifts: [{ id: "s" }] }, 201));
  });
  await page.goto("/shifts/new-event");
  await expect(chequeo(page)).toHaveCount(0);
  await sumarPuesto(page, /^Mozo/, "30000");
  await ponerHorario(page, enDias(3, "20:00"), enDias(3, "23:00"));
  await seguir(page);
  await expect(chequeo(page)).toHaveCount(0);
  await page.getByLabel("Nombre del evento").fill("Cumple");
  await page.getByRole("button", { name: "Publicar evento" }).click();
  await expect.poll(() => publicado).toBe(true);
});

for (const tema of ["light", "dark"] as const) {
  test(`capturas del chequeo previo y de la confirmación (${tema})`, async ({ page }) => {
    test.skip(!CAPTURAS, "sólo cuando se piden capturas (ASIS_CAPTURAS)");
    await comercio(page, tema);
    await pedir(
      page,
      respuesta({
        intent: "crear_turno",
        position: "mozo",
        start_at: isoEnDias(3, "18:00"),
        end_at: isoEnDias(4, "00:00"),
        pay_amount: null,
        urgent: false,
        meal: true,
        tips: true,
        missing: ["cuánto se paga"],
        assumptions: [
          'Entendí 18:00 (dijiste "a las 6")',
          "No dijiste el día: lo tomé para el martes 22/12",
          "Calculé el fin: 00:00 del día siguiente (6 horas)",
        ],
      })
    );
    await expect(chequeo(page)).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${CAPTURAS}/turno-chequeo-faltan-${tema}.png`, fullPage: true });
    await editarPago(page);
    await page.getByPlaceholder("48.000").fill("45000");
    await volverDelPago(page);
    await estaTodoBien(page).click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${CAPTURAS}/turno-chequeo-listo-${tema}.png`, fullPage: true });
    await page.getByRole("button", { name: "Publicar turno" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${CAPTURAS}/turno-confirmar-${tema}.png` });

    await page.keyboard.press("Escape");
    await pedir(page, EVENTO());
    await expect(chequeo(page)).toBeVisible();
    await page.getByRole("button", { name: "Editar nombre" }).click();
    await page.getByLabel("Nombre del evento").fill("Casamiento Pérez");
    await page.getByRole("button", { name: "Editar día" }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${CAPTURAS}/evento-formulario-${tema}.png`, fullPage: true });
    await page.getByRole("button", { name: "Volver al chequeo" }).click();
    await estaTodoBien(page).click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${CAPTURAS}/evento-chequeo-${tema}.png`, fullPage: true });
    await page.getByRole("button", { name: "Publicar evento" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${CAPTURAS}/evento-confirmar-${tema}.png` });
  });
}

// --- Trabajador: el día pedido llega al Inicio -----------------------------

async function trabajador(page: Page, turnos: Record<string, unknown>[]) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(deContrato("auth_me_worker", { full_name: "Sofía Demo" }))));
  await page.route("**/api/v1/shifts/feed**", (r) => r.fulfill(json(deContrato("feed", turnos))));
  await page.route("**/api/v1/applications/mine**", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/workers/me/profile", (r) =>
    r.fulfill(json(deContrato("perfil_trabajador", { city: "Palermo, CABA", skills: ["mozo"] })))
  );
  await page.route("**/api/v1/assistant/worker-quota", (r) =>
    r.fulfill(json({ remaining_today: 3, daily_limit: 60 }))
  );
}

test("trabajador: «estoy libre el sábado» lleva al Inicio filtrado por ese día", async ({ page }) => {
  const dia = enDias(4).slice(0, 10);
  await trabajador(page, [
    { id: "ese-dia", start_at: isoEnDias(4, "20:00"), end_at: isoEnDias(4, "23:00"), company_name: "Local del día", position: "mozo" },
    { id: "otro-dia", start_at: isoEnDias(2, "20:00"), end_at: isoEnDias(2, "23:00"), company_name: "Local de otro día", position: "mozo" },
  ]);
  await page.route("**/api/v1/assistant/worker-query", (r) =>
    r.fulfill(
      json({
        intent: "buscar_turnos",
        message: null,
        positions: [],
        zone_name: null,
        radius_km: null,
        date_filter: "fecha",
        date: dia,
        remaining_today: 2,
      })
    )
  );
  await page.goto("/assistant");
  await expect(page.getByTestId("asistente-cupo")).toHaveText("Te quedan 3 consultas hoy.");
  await page
    .getByPlaceholder("Ej: buscame un turno de mozo en Palermo a menos de 2 km para hoy")
    .fill("estoy libre el sábado, qué hay");
  await page.getByRole("button", { name: "Enviar" }).click();
  await expect(page.getByText(/Buscando Turnos para el /)).toBeVisible();
  await expect(page.getByTestId("asistente-cupo")).toHaveText("Te quedan 2 consultas hoy.");

  await page.getByRole("button", { name: "Ver turnos" }).click();
  await expect(page).toHaveURL(new RegExp(`/feed\\?date=${dia}`));
  await expect(page.getByTestId("feed-dia-pedido")).toBeVisible();
  await expect(page.getByText("Local del día").first()).toBeVisible();
  await expect(page.getByText("Local de otro día")).toHaveCount(0);

  // Cerrar la búsqueda vuelve al Inicio de siempre.
  await page.getByRole("button", { name: "Ver todos los turnos" }).click();
  await expect(page.getByText("Local de otro día").first()).toBeVisible();
});

// --- «Te quedan N consultas hoy» -------------------------------------------

test("comercio: el contador se ve, baja con cada consulta y en cero apaga el campo", async ({ page }) => {
  await comercio(page);
  await page.route("**/api/v1/assistant/quota", (r) => r.fulfill(json({ remaining_today: 1, daily_limit: 60 })));
  let consultas = 0;
  await page.route("**/api/v1/assistant/query", (r) => {
    consultas += 1;
    return r.fulfill(json(respuesta({ intent: "desconocido", message: "No entendí.", remaining_today: 0 })));
  });
  await page.goto("/assistant");
  const cupo = page.getByTestId("asistente-cupo");
  await expect(cupo).toHaveText("Te queda 1 consulta hoy.");
  const campo = page.getByPlaceholder("Ej: necesito un mozo el sábado a la noche, se paga 45000");
  await campo.fill("hola");
  await page.getByRole("button", { name: "Enviar" }).click();

  await expect(cupo).toHaveText("Ya usaste las consultas de hoy. El asistente vuelve mañana.");
  await expect(campo).toBeDisabled();
  await expect(page.getByRole("button", { name: "Enviar" })).toBeDisabled();
  expect(consultas).toBe(1);
});

test("sin el dato del cupo, el asistente anda igual y no muestra contador", async ({ page }) => {
  await comercio(page);
  await page.route("**/api/v1/assistant/quota", (r) => r.fulfill(json({ detail: "x" }, 500)));
  await page.goto("/assistant");
  await expect(page.getByPlaceholder("Ej: necesito un mozo el sábado a la noche, se paga 45000")).toBeEnabled();
  await expect(page.getByTestId("asistente-cupo")).toHaveCount(0);
});

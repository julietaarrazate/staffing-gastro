import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash, enDias } from "./mocks";
import { alUltimoPaso, hastaElUltimoPaso, horarioDel, ponerHorario, seguir, sumarPuesto, tituloDePaso } from "./evento-pasos";

/**
 * «Publicar para un evento» en tres pasos (2026-12-26): qué necesitás, cuándo y
 * dónde, y publicar. Antes, una sola planilla.
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const EMPLOYER = { id: "user-1", email: "c@oido.test", full_name: "Bar La Esquina", role: "employer", status: "activo", is_active: true, is_verified: true };
const PERFIL = { id: "c1", user_id: "user-1", name: "Bar La Esquina", address: "Honduras 5200, Palermo", city: "Palermo", latitude: -34.5875, longitude: -58.43 };

type Cuerpo = Record<string, unknown>;

async function abrir(page: Page, respuesta: () => ReturnType<typeof json> = () => json({ event_id: "ev-1", requested: 3, shifts: [{ id: "s" }] }, 201)) {
  const pedidos: Cuerpo[] = [];
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (r) => r.fulfill(json(r.request().method() === "GET" ? [] : {})));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(EMPLOYER)));
  await page.route("**/api/v1/companies/me/profile", (r) => r.fulfill(json(PERFIL)));
  await page.route("**/api/v1/shifts/events", (r) => {
    pedidos.push(r.request().postDataJSON());
    return r.fulfill(respuesta());
  });
  await page.goto("/shifts/new-event");
  return pedidos;
}

const publicar = (page: Page) => page.getByRole("button", { name: "Publicar evento" });
const renglones = (page: Page) => page.getByTestId("renglon-puesto");

/** Cuánto hay que desplazar para ver el final, contra el alto a la vista. */
async function seVeEnDosPantallas(page: Page) {
  // La barra de abajo tapa unos 100 px de la pantalla.
  const { total, alto } = await page.evaluate(() => ({ total: document.documentElement.scrollHeight, alto: innerHeight }));
  expect(total - alto).toBeLessThanOrEqual(alto - 100);
}

test("aceptación: un evento de tres puestos a 390 × 844, sin desplazar ningún paso más de una vez", async ({ page }) => {
  const pedidos = await abrir(page);
  await expect(tituloDePaso(page)).toHaveText("¿Qué necesitás?");
  await sumarPuesto(page, /^Mozo/, "15000");
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Sumar un mozo" }).click();
  await sumarPuesto(page, /^Bartender/, "18000");
  await sumarPuesto(page, /^Bartender/); // otro toque: una persona más
  await sumarPuesto(page, /^Bachero/, "14000");
  await expect(renglones(page)).toHaveCount(3);
  await expect(page.getByTestId("total-evento")).toContainText("8 personas");
  await expect(page.getByTestId("total-evento")).toContainText("$125.000");
  await expect(page.locator("main select")).toHaveCount(0);
  await seVeEnDosPantallas(page);
  await seguir(page);

  await expect(tituloDePaso(page)).toHaveText("¿Cuándo y dónde?");
  await expect(tituloDePaso(page)).toBeFocused();
  await ponerHorario(page);
  await expect(page.getByText("Honduras 5200, Palermo").first()).toBeVisible();
  await seVeEnDosPantallas(page);
  await seguir(page);

  await expect(tituloDePaso(page)).toHaveText("¿Publicamos?");
  await expect(tituloDePaso(page)).toBeFocused();
  await expect(page.getByTestId("motivo-publicar")).toHaveText("Escribí el nombre del evento para publicar.");
  await page.getByLabel("Nombre del evento").fill("Boda Martínez");
  const comanda = page.getByRole("region", { name: "Lo que vas a publicar" });
  for (const linea of ["5 × Mozo/a", "$75.000", "2 × Bartender", "$36.000", "1 × Bachero/a", "8 personas", "$125.000"]) {
    await expect(comanda).toContainText(linea);
  }
  await seVeEnDosPantallas(page);
  await publicar(page).click();
  await expect(page.getByRole("heading", { name: /Evento publicado/ })).toBeVisible();
  expect(pedidos).toHaveLength(1);
});

test("el pedido al servidor tiene la misma forma que antes, con todo cargado", async ({ page }) => {
  const pedidos = await abrir(page);
  await sumarPuesto(page, /^Mozo/, "30000");
  await sumarPuesto(page, /^Sushiman/, "50000");
  // Dos grupos del mismo puesto con distinto pago y horario.
  await page.getByRole("button", { name: "Otro grupo de Mozo/a" }).click();
  await page.getByLabel("Pago por persona, Mozo/a, grupo 2").fill("32000");
  await seguir(page);
  await ponerHorario(page);
  await page.getByRole("button", { name: "Otro horario para Mozo/a, grupo 2" }).click();
  await page.getByLabel("Inicio de este puesto").fill(enDias(30, "18:00"));
  await page.getByLabel("Fin de este puesto").fill(enDias(31, "02:00"));
  await page.getByRole("button", { name: "Cambiar" }).click();
  await page.getByLabel("Barrio").selectOption("Almagro");
  await seguir(page);
  await page.getByLabel("Nombre del evento").fill("Boda Martínez");
  await page.getByLabel("Vestimenta (opcional)").fill("Camisa negra");
  for (const nombre of [/propinas/, /comida/, /Urgente/]) await page.getByRole("switch", { name: nombre }).click();
  await publicar(page).click();
  await expect(page.getByRole("heading", { name: /Evento publicado/ })).toBeVisible();

  const iso = (local: string) => new Date(`${local}:00-03:00`).getTime();
  const cuerpo = pedidos[0];
  expect(Object.keys(cuerpo)).toEqual(["name", "start_at", "end_at", "city", "latitude", "longitude", "dress_code", "urgent", "tips", "meal", "roles"]);
  expect(cuerpo).toMatchObject({ name: "Boda Martínez", city: "Almagro, CABA", latitude: -34.6106, longitude: -58.4214, dress_code: "Camisa negra", urgent: true, tips: true, meal: true });
  expect(Date.parse(cuerpo.start_at as string)).toBe(iso(enDias(30, "21:00")));
  expect(Date.parse(cuerpo.end_at as string)).toBe(iso(enDias(31, "04:00")));
  const roles = cuerpo.roles as Cuerpo[];
  expect(roles.slice(0, 2)).toEqual([
    { position: "mozo", count: 1, pay_amount: "30000" },
    { position: "sushiman", count: 1, pay_amount: "50000" },
  ]);
  expect(roles[2]).toMatchObject({ position: "mozo", count: 1, pay_amount: "32000" });
  expect(Date.parse(roles[2].start_at as string)).toBe(iso(enDias(30, "18:00")));
  expect(Date.parse(roles[2].end_at as string)).toBe(iso(enDias(31, "02:00")));
});

test("al llegar a 25 personas el + se apaga y lo dice", async ({ page }) => {
  await abrir(page);
  await sumarPuesto(page, /^Mozo/, "15000");
  const mas = page.getByRole("button", { name: "Sumar un mozo" });
  for (let i = 0; i < 23; i++) await mas.click();
  await expect(mas).toBeEnabled();
  await mas.click();
  await expect(renglones(page).getByTestId("cantidad")).toHaveText("25");
  await expect(mas).toBeDisabled();
  await expect(page.getByTestId("tope-evento")).toContainText("Llegaste a 25 personas, el máximo por evento.");
  // Ni tocando otro puesto se pasa.
  await page.getByRole("button", { name: /^Runner/ }).click({ force: true });
  await expect(renglones(page)).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Otro grupo de Mozo/a" })).toHaveCount(0);
  await page.getByRole("button", { name: "Sacar un mozo" }).click();
  await expect(mas).toBeEnabled();
});

test("«−» con una sola persona saca el renglón y el foco vuelve a su puesto; todo con teclado", async ({ page }) => {
  await abrir(page);
  await page.getByRole("button", { name: /^Mozo/ }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Sumar un mozo" }).focus();
  await page.keyboard.press("Space");
  await expect(renglones(page).getByTestId("cantidad")).toHaveText("2");
  await page.getByRole("button", { name: "Sacar un mozo" }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(renglones(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Mozo/ })).toBeFocused();
  await expect(page.getByRole("button", { name: "Seguir" })).toBeDisabled();
  await expect(page.getByTestId("motivo-continuar")).toHaveText("Tocá un puesto para seguir.");
});

test("recargar en el paso 2 conserva todo, y salir y volver también; al publicar se borra", async ({ page }) => {
  await abrir(page);
  await sumarPuesto(page, /^Mozo/, "15000");
  await page.getByRole("button", { name: "Sumar un mozo" }).click();
  await sumarPuesto(page, /^Bachero/, "14000");
  await seguir(page);
  await ponerHorario(page);
  await page.getByRole("button", { name: "Cambiar" }).click();
  await page.getByLabel("Barrio").selectOption("Almagro");

  await page.reload();
  await expect(tituloDePaso(page)).toHaveText("¿Cuándo y dónde?");
  await expect(horarioDel(page).nth(0)).toHaveValue(enDias(30, "21:00"));
  await expect(horarioDel(page).nth(1)).toHaveValue(enDias(31, "04:00"));
  await expect(page.getByLabel("Barrio")).toHaveValue("Almagro");
  await seguir(page);
  await page.getByLabel("Nombre del evento").fill("Boda Martínez");
  await page.getByLabel("Vestimenta (opcional)").fill("Camisa negra");
  await page.getByRole("switch", { name: /propinas/ }).click();

  // Salir y volver a entrar: arranca en el paso 1 con lo cargado.
  await page.goto("/shifts");
  await page.goto("/shifts/new-event");
  await expect(renglones(page)).toHaveCount(2);
  await expect(renglones(page).getByTestId("cantidad").first()).toHaveText("2");
  await expect(page.getByPlaceholder("15.000").nth(1)).toHaveValue("14.000");
  await seguir(page);
  await seguir(page);
  await expect(page.getByLabel("Nombre del evento")).toHaveValue("Boda Martínez");
  await expect(page.getByLabel("Vestimenta (opcional)")).toHaveValue("Camisa negra");
  await expect(page.getByRole("switch", { name: /propinas/ })).toHaveAttribute("aria-checked", "true");

  await publicar(page).click();
  await expect(page.getByRole("heading", { name: /Evento publicado/ })).toBeVisible();
  await page.goto("/shifts/new-event");
  await expect(tituloDePaso(page)).toHaveText("¿Qué necesitás?");
  await expect(renglones(page)).toHaveCount(0);
});

test("«Atrás», el de la pantalla y el del navegador, no pierden datos", async ({ page }) => {
  await abrir(page);
  await hastaElUltimoPaso(page);
  await page.getByRole("button", { name: "Atrás" }).click();
  await expect(tituloDePaso(page)).toHaveText("¿Cuándo y dónde?");
  await expect(horarioDel(page).nth(0)).toHaveValue(enDias(30, "21:00"));
  await expect(page).toHaveURL(/paso=1$/);
  await page.goBack();
  await expect(tituloDePaso(page)).toHaveText("¿Publicamos?");
  await expect(page.getByLabel("Nombre del evento")).toHaveValue("Boda Martínez");
  await page.getByRole("button", { name: "Atrás" }).click();
  await page.getByRole("button", { name: "Atrás" }).click();
  await expect(tituloDePaso(page)).toHaveText("¿Qué necesitás?");
  await expect(page.getByPlaceholder("15.000")).toHaveValue("30.000");
});

const RECHAZOS = [
  {
    caso: "el tope",
    respuesta: () => json({ detail: [{ type: "evento_demasiado_grande", loc: ["body"], msg: "Un evento puede tener hasta 25 puestos en total. Si necesitás más, publicalo en dos eventos." }] }, 422),
    paso: "¿Qué necesitás?",
    mensaje: "Un evento puede tener hasta 25 puestos en total.",
  },
  {
    caso: "el horario",
    respuesta: () => json({ detail: "El turno no puede empezar en el pasado. Elegí un inicio desde ahora en adelante." }, 400),
    paso: "¿Cuándo y dónde?",
    mensaje: "El turno no puede empezar en el pasado.",
  },
];

for (const r of RECHAZOS) {
  test(`si el servidor rechaza por ${r.caso}, el mensaje se ve en el paso donde se arregla`, async ({ page }) => {
    await abrir(page, r.respuesta);
    await hastaElUltimoPaso(page);
    await publicar(page).click();
    await expect(tituloDePaso(page)).toHaveText(r.paso);
    await expect(page.getByTestId("error-servidor")).toContainText(r.mensaje);
  });
}

/** «viernes 5», como lo dice la pantalla. */
const dia = (local: string) => {
  const fecha = new Date(`${local}:00-03:00`);
  const semana = fecha.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", weekday: "long" });
  return `${semana} ${Number(local.slice(8, 10))}`;
};

test("un puesto con horario propio que quedó en otro día se ve antes de publicar", async ({ page }) => {
  await abrir(page);
  await sumarPuesto(page, /^Mozo/, "30000");
  await sumarPuesto(page, /^Bartender/, "40000");
  await expect(renglones(page).getByRole("button", { name: /Otro horario/ })).toHaveCount(0);
  await seguir(page);
  await expect(page.getByTestId("horario-puesto")).toHaveCount(0);
  await ponerHorario(page, enDias(30, "18:00"), enDias(30, "23:00"));
  await expect(page.getByTestId("horario-puesto")).toContainText(["Mozo/a (1) · mismo horario", "Bartender (1) · mismo horario"]);
  await page.getByRole("button", { name: "Otro horario para Bartender" }).click();
  // Los dos campos arrancan con el horario del evento.
  await expect(page.getByLabel("Inicio de este puesto")).toHaveValue(enDias(30, "18:00"));
  await expect(page.getByLabel("Fin de este puesto")).toHaveValue(enDias(30, "23:00"));
  await expect(page.getByTestId("otro-dia")).toHaveCount(0);
  await page.getByLabel("Inicio de este puesto").fill(enDias(30, "19:00"));

  // El evento se corre una semana: el puesto se queda en el día viejo.
  await ponerHorario(page, enDias(37, "18:00"), enDias(37, "23:00"));
  const aviso = `Otro día que el evento: ${dia(enDias(30, "19:00"))}`;
  await expect(page.getByTestId("otro-dia")).toHaveText(aviso);
  await alUltimoPaso(page);
  const comanda = page.getByRole("region", { name: "Lo que vas a publicar" });
  await expect(comanda).toContainText(`${dia(enDias(30, "19:00"))} · 19:00 → 23:00`);
  await expect(comanda).toContainText(aviso);
  // No bloquea.
  await expect(publicar(page)).toBeEnabled();
});

const banner = (page: Page) => page.getByTestId("sin-respuesta");
const empezar = (page: Page) => page.getByRole("button", { name: "Empezar de nuevo" });

/** El pedido se corta sin respuesta. */
async function sinRed(page: Page) {
  await page.route("**/api/v1/shifts/events", (r) => r.abort("failed"));
}

test("si no llega respuesta dice que no se sabe si se publicó, con el enlace al Panel", async ({ page }) => {
  await abrir(page);
  await sinRed(page);
  await hastaElUltimoPaso(page);
  await expect(banner(page)).toHaveCount(0);
  await publicar(page).click();
  await expect(banner(page)).toContainText("No sabemos si se publicó. Mirá tu Panel antes de volver a intentar.");
  await expect(banner(page).getByRole("link", { name: "Ir a mi Panel" })).toHaveAttribute("href", "/shifts");
  await expect(page.getByText("No se pudo publicar el evento")).toHaveCount(0);
});

test("el borrador de un intento sin respuesta lo recuerda al volver", async ({ page }) => {
  await abrir(page);
  await sinRed(page);
  await hastaElUltimoPaso(page);
  await publicar(page).click();
  await expect(banner(page)).toBeVisible();
  await page.goto("/shifts");
  await page.goto("/shifts/new-event");
  await seguir(page);
  await seguir(page);
  await expect(banner(page)).toContainText("No sabemos si se publicó.");
});

test("si la pantalla se cierra con el pedido en viaje, al volver también lo dice", async ({ page }) => {
  await abrir(page);
  await page.route("**/api/v1/shifts/events", () => undefined);
  await hastaElUltimoPaso(page);
  await publicar(page).click();
  await page.reload();
  await expect(banner(page)).toContainText("No sabemos si se publicó.");
});

test("con respuesta de error del servidor no se habla de duda", async ({ page }) => {
  await abrir(page, () => json({ detail: "Tu plan no alcanza." }, 402));
  await hastaElUltimoPaso(page);
  await publicar(page).click();
  await expect(page.getByTestId("error-servidor")).toHaveText("Tu plan no alcanza.");
  await expect(banner(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Nombre del evento")).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
});

test("«Empezar de nuevo» descarta el borrador recuperado, con confirmación", async ({ page }) => {
  await abrir(page);
  await sumarPuesto(page, /^Mozo/, "30000");
  // Recién cargado no es un borrador recuperado.
  await expect(empezar(page)).toHaveCount(0);
  await page.reload();
  await expect(renglones(page)).toHaveCount(1);
  await empezar(page).click();
  const dialogo = page.getByRole("dialog", { name: "¿Empezar de nuevo?" });
  await dialogo.getByRole("button", { name: "Seguir como estaba" }).click();
  await expect(renglones(page)).toHaveCount(1);
  await empezar(page).click();
  await dialogo.getByRole("button", { name: "Sí, borrar todo" }).click();
  await expect(renglones(page)).toHaveCount(0);
  await expect(tituloDePaso(page)).toHaveText("¿Qué necesitás?");
  await expect(empezar(page)).toHaveCount(0);
  await page.reload();
  await expect(tituloDePaso(page)).toHaveText("¿Qué necesitás?");
  await expect(renglones(page)).toHaveCount(0);
});

/** Guarda la key de cada intento de publicar y contesta lo que se le diga. */
async function conKeys(page: Page, respuestas: ("perdida" | number)[]) {
  const keys: string[] = [];
  await page.route("**/api/v1/shifts/events", (r) => {
    keys.push(r.request().headers()["idempotency-key"]);
    const respuesta = respuestas.shift() ?? 201;
    if (respuesta === "perdida") return r.abort("failed");
    return r.fulfill(
      respuesta === 201
        ? json({ event_id: "ev-1", requested: 1, shifts: [{ id: "s" }] }, 201)
        : json({ detail: `Rechazado (${respuesta})` }, respuesta)
    );
  });
  return keys;
}
const diezMinutosDespues = (page: Page) => page.clock.setFixedTime(new Date(Date.now() + 10 * 60_000));
const publicado = (page: Page) => page.getByRole("heading", { name: /Evento publicado/ });

test("un 500 no es un «no»: el evento pudo quedar creado", async ({ page }) => {
  await abrir(page);
  await conKeys(page, [500]);
  await hastaElUltimoPaso(page);
  await publicar(page).click();
  await expect(banner(page)).toContainText("No sabemos si se publicó.");
  await expect(page.getByText("Rechazado (500)")).toHaveCount(0);
});

test("a los 10 minutos, el mismo pedido sale con la misma clave", async ({ page }) => {
  await abrir(page);
  const keys = await conKeys(page, ["perdida"]);
  await hastaElUltimoPaso(page);
  await publicar(page).click();
  await expect(banner(page)).toBeVisible();
  await diezMinutosDespues(page);
  await publicar(page).click();
  await expect(publicado(page)).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
});

test("si cambia el pago, sale con otra clave y el aviso sigue", async ({ page }) => {
  await abrir(page);
  const keys = await conKeys(page, ["perdida", 429]);
  await hastaElUltimoPaso(page);
  await publicar(page).click();
  await expect(banner(page)).toBeVisible();
  await page.getByRole("button", { name: "Atrás" }).click();
  await page.getByRole("button", { name: "Atrás" }).click();
  await page.getByPlaceholder("15.000").fill("31000");
  await seguir(page);
  await seguir(page);
  await publicar(page).click();
  await page.getByRole("button", { name: "Publicar igual" }).click();
  await expect(page.getByTestId("error-servidor")).toBeVisible();
  expect(keys[1]).not.toBe(keys[0]);
  await expect(banner(page)).toBeVisible();
});

test("«Empezar de nuevo» suelta la clave guardada", async ({ page }) => {
  await abrir(page);
  const keys = await conKeys(page, ["perdida", "perdida"]);
  await hastaElUltimoPaso(page);
  await publicar(page).click();
  await expect(banner(page)).toBeVisible();
  await diezMinutosDespues(page);
  await publicar(page).click();
  await expect.poll(() => keys.length).toBe(2);
  expect(keys[1]).toBe(keys[0]);
  await empezar(page).click();
  await page.getByRole("button", { name: "Sí, borrar todo" }).click();
  await expect(renglones(page)).toHaveCount(0);
  await hastaElUltimoPaso(page);
  await publicar(page).click();
  await expect(publicado(page)).toBeVisible();
  expect(keys[2]).not.toBe(keys[0]);
});

test("un pedido del asistente no borra un intento sin respuesta", async ({ page }) => {
  await abrir(page);
  await conKeys(page, ["perdida"]);
  await hastaElUltimoPaso(page);
  await publicar(page).click();
  await expect(banner(page)).toBeVisible();
  await page.evaluate(() =>
    sessionStorage.setItem(
      "staffya_ai_event_draft",
      JSON.stringify({ event_positions: [{ position: "runner", quantity: 1, pay_amount: "20000", missing: [], assumptions: [] }], start_at: null, end_at: null, pay_amount: null, urgent: false, tips: false, meal: false })
    )
  );
  await page.goto("/shifts/new-event?ai=1");
  await expect(page.getByTestId("pre-chequeo")).toContainText("Runner");
  await expect(banner(page)).toBeVisible();
});

test("desde el chequeo, un puesto con horario propio lleva a su horario", async ({ page }) => {
  await page.addInitScript(
    (draft) => sessionStorage.setItem("staffya_ai_event_draft", draft),
    JSON.stringify({
      event_positions: [
        { position: "mozo", quantity: 1, pay_amount: "30000", start_at: `${enDias(31, "18:00")}:00-03:00`, end_at: `${enDias(31, "23:00")}:00-03:00`, missing: [], assumptions: [] },
      ],
      start_at: `${enDias(30, "21:00")}:00-03:00`,
      end_at: `${enDias(30, "23:00")}:00-03:00`,
      pay_amount: null,
      urgent: false,
      tips: false,
      meal: false,
    })
  );
  await abrir(page);
  await page.goto("/shifts/new-event?ai=1");
  const chequeo = page.getByTestId("pre-chequeo");
  await expect(chequeo).toContainText("Otro día que el evento");
  await chequeo.getByRole("button", { name: "Editar horario de Mozo/a" }).click();
  await expect(tituloDePaso(page)).toHaveText("¿Cuándo y dónde?");
  await expect(page.getByLabel("Inicio de este puesto")).toHaveValue(enDias(31, "18:00"));
  await page.getByRole("button", { name: "Volver al chequeo" }).click();
  // «Editar puesto» sigue yendo al puesto.
  // (El freno al doble toque puede comerse el primero.)
  await expect(async () => {
    await chequeo.getByRole("button", { name: "Editar puesto" }).click({ timeout: 1000 });
    await expect(tituloDePaso(page)).toHaveText("¿Qué necesitás?", { timeout: 1000 });
  }).toPass();
});

test("evento que pasa la medianoche: un puesto corrido 24 horas lo dice", async ({ page }) => {
  await abrir(page);
  await sumarPuesto(page, /^Mozo/, "30000");
  await seguir(page);
  await ponerHorario(page, enDias(30, "21:00"), enDias(31, "04:00"));
  await page.getByRole("button", { name: "Otro horario para Mozo/a" }).click();
  await page.getByLabel("Inicio de este puesto").fill(enDias(31, "18:00"));
  await page.getByLabel("Fin de este puesto").fill(enDias(31, "23:00"));
  const aviso = `Fuera del horario del evento: ${dia(enDias(31, "18:00")).split(" ")[0]} 18:00`;
  await expect(page.getByTestId("otro-dia")).toHaveText(aviso);
  await alUltimoPaso(page);
  await expect(page.getByRole("region", { name: "Lo que vas a publicar" })).toContainText(aviso);
});

test("el horario propio que nadie cambió se mueve con el evento; el editado queda", async ({ page }) => {
  await abrir(page);
  await sumarPuesto(page, /^Mozo/, "30000");
  await sumarPuesto(page, /^Runner/, "20000");
  await seguir(page);
  await ponerHorario(page, enDias(30, "18:00"), enDias(30, "23:00"));
  await page.getByRole("button", { name: "Otro horario para Mozo/a" }).click();
  await page.getByRole("button", { name: "Otro horario para Runner" }).click();
  const inicios = page.getByLabel("Inicio de este puesto");
  await inicios.nth(1).fill(enDias(30, "17:00"));
  await page.reload();
  await ponerHorario(page, enDias(37, "18:00"), enDias(37, "23:00"));
  await expect(inicios.nth(0)).toHaveValue(enDias(37, "18:00"));
  await expect(page.getByLabel("Fin de este puesto").nth(0)).toHaveValue(enDias(37, "23:00"));
  await expect(inicios.nth(1)).toHaveValue(enDias(30, "17:00"));
  await expect(page.getByTestId("otro-dia")).toHaveCount(1);
});

test("cambiar algo tras una respuesta perdida pregunta antes de publicar; lo idéntico no", async ({ page }) => {
  await abrir(page);
  const keys = await conKeys(page, ["perdida", 429, 429]);
  await hastaElUltimoPaso(page);
  await publicar(page).click();
  await expect(banner(page)).toBeVisible();
  // Idéntico: sale con la misma clave, sin preguntar.
  await publicar(page).click();
  await expect(page.getByTestId("error-servidor")).toBeVisible();
  expect(keys).toHaveLength(2);

  await page.getByRole("switch", { name: /propinas/ }).click();
  await publicar(page).click();
  const pregunta = page.getByRole("dialog", { name: "¿Ya miraste tu Panel?" });
  await expect(pregunta).toContainText("Si ya salió, publicar de nuevo crea otro.");
  expect(keys).toHaveLength(2);
  await pregunta.getByRole("button", { name: "Publicar igual" }).click();
  await expect.poll(() => keys.length).toBe(3);
  // Contestó que no: lo cambiado sigue sin haber salido, vuelve a preguntar.
  await expect(page.getByTestId("error-servidor")).toBeVisible();
  await publicar(page).click();
  await pregunta.getByRole("button", { name: "Ver mi Panel" }).click();
  await expect(page).toHaveURL(/\/shifts$/);
  expect(keys).toHaveLength(3);
});

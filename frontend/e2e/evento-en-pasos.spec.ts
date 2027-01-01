import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash, enDias } from "./mocks";
import {
  alUltimoPaso,
  cerrarHoja,
  elegirBarrio,
  esperarHorario,
  esperarHorarioPropio,
  hastaElUltimoPaso,
  hoja,
  horarioPropio,
  otroHorario,
  ponerHorario,
  ponerHorarioPropio,
  renglonDe,
  renglones,
  seguir,
  sumarPuesto,
  tituloDePaso,
} from "./evento-pasos";

/**
 * «Publicar para un evento» en dos pasos (2026-12-27): armarlo y publicar.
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

for (const [ancho, alto] of [[360, 640], [1280, 600]] as const) {
  test(`a ${ancho}: sin nombre, tocar «Publicar evento» apagado lleva al campo que falta y no publica`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    const pedidos = await abrir(page);
    await hastaElUltimoPaso(page, { nombre: "" });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const nombre = page.getByLabel("Nombre del evento");
    // En el teléfono el campo quedó arriba, fuera de la vista.
    if (ancho < 1024) await expect(nombre).not.toBeInViewport();
    await expect(publicar(page)).toBeDisabled();
    await expect(publicar(page)).toHaveAttribute("aria-disabled", "true");
    // Se sigue viendo apagado, no en tomate.
    await expect(publicar(page)).toHaveCSS("background-color", "rgb(222, 218, 218)");
    await expect(publicar(page)).toHaveAccessibleDescription("Escribí el nombre del evento para publicar.");
    // `force`: para Playwright un `aria-disabled` tampoco se toca; el dedo sí.
    await publicar(page).click({ force: true });
    await expect(nombre).toBeFocused();
    await expect(nombre).toBeInViewport({ ratio: 1 });
    // El contorno del nombre va redondeado, no un recuadro de puntas rectas.
    await expect(nombre).toHaveCSS("outline-style", "solid");
    await expect(nombre).toHaveCSS("border-top-left-radius", "12px");
    expect(pedidos).toHaveLength(0);

    // Con el nombre puesto vuelve a ser el botón de siempre.
    await nombre.fill("Fin de año");
    await expect(publicar(page)).toBeEnabled();
    await expect(publicar(page)).not.toHaveAttribute("aria-disabled");
    await publicar(page).click();
    await expect(page.getByRole("heading", { name: /Evento publicado/ })).toBeVisible();
    expect(pedidos).toHaveLength(1);
  });
}

/** Cuánto hay que desplazar para ver el final, contra el alto a la vista. */
async function seVeEnDosPantallas(page: Page) {
  // La barra de abajo tapa unos 100 px de la pantalla.
  const { total, alto } = await page.evaluate(() => ({ total: document.documentElement.scrollHeight, alto: innerHeight }));
  expect(total - alto).toBeLessThanOrEqual(alto - 100);
}

test("aceptación: un evento de tres puestos a 390 × 844, sin desplazar ningún paso más de una vez", async ({ page }) => {
  const pedidos = await abrir(page);
  await expect(tituloDePaso(page)).toHaveText("¿Qué necesitás?");
  await sumarPuesto(page, /^Mozo/, "15000", 5);
  await sumarPuesto(page, /^Bartender/, "18000");
  await sumarPuesto(page, /^Bartender/, "18000"); // el mismo puesto y pago: una persona más
  await sumarPuesto(page, /^Bachero/, "14000");
  await expect(renglones(page)).toHaveCount(3);
  await expect(page.getByTestId("total-evento")).toContainText("8 personas");
  await expect(page.getByTestId("total-evento")).toContainText("$125.000");
  await expect(page.locator("main select")).toHaveCount(0);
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
  await sumarPuesto(page, /^Mozo/, "32000");
  await ponerHorario(page);
  await renglonDe(page, "Mozo/a").nth(1).click();
  await page.getByRole("button", { name: "Entra a otra hora" }).click();
  await ponerHorarioPropio(page, enDias(30, "18:00"), enDias(31, "02:00"));
  await cerrarHoja(page);
  await elegirBarrio(page, "Almagro");
  await seguir(page);
  await page.getByLabel("Nombre del evento").fill("Boda Martínez");
  await page.getByLabel("Vestimenta (opcional)").fill("Camisa negra");
  for (const nombre of [/propinas/, /comida/, /Urgente/]) await page.getByRole("switch", { name: nombre }).click();
  await publicar(page).click();
  await expect(page.getByRole("heading", { name: /Evento publicado/ })).toBeVisible();

  const iso = (local: string) => new Date(`${local}:00-03:00`).getTime();
  const cuerpo = pedidos[0];
  expect(Object.keys(cuerpo)).toEqual(["name", "start_at", "end_at", "address", "city", "latitude", "longitude", "dress_code", "urgent", "tips", "meal", "roles"]);
  // Con sólo el barrio no hay dirección escrita.
  expect(cuerpo).toMatchObject({ name: "Boda Martínez", address: null, city: "Almagro, CABA", latitude: -34.6106, longitude: -58.4214, dress_code: "Camisa negra", urgent: true, tips: true, meal: true });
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
  await sumarPuesto(page, /^Mozo/, "15000", 24);
  await renglonDe(page, "Mozo/a").click();
  const caja = hoja(page, "Mozo/a");
  const mas = caja.getByRole("button", { name: "Una persona más" });
  await expect(mas).toHaveAttribute("aria-disabled", "false");
  await mas.click();
  await expect(caja.getByTestId("cuantos")).toHaveText("25");
  await expect(mas).toHaveAttribute("aria-disabled", "true");
  // Ni tocándolo igual se pasa.
  await mas.click({ force: true });
  await expect(caja.getByTestId("cuantos")).toHaveText("25");
  await cerrarHoja(page);
  await expect(page.getByTestId("tope-evento")).toContainText("Llegaste a 25 personas, el máximo por evento.");
  await expect(renglones(page)).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Sumar otro puesto/ })).toHaveCount(0);
  await renglonDe(page, "Mozo/a").click();
  await caja.getByRole("button", { name: "Una persona menos" }).click();
  await expect(mas).toHaveAttribute("aria-disabled", "false");
});

test("un puesto a medio cargar muestra las personas que de verdad entran, y suma ésas", async ({ page }) => {
  await abrir(page);
  await sumarPuesto(page, /^Mozo/, "15000", 20);
  await page.locator("#evento-puestos button").click();
  const nuevo = hoja(page, "Sumar un puesto");
  await nuevo.getByRole("button", { name: /^Bartender/ }).click();
  for (let i = 1; i < 5; i++) await nuevo.getByRole("button", { name: "Una persona más" }).click();
  await nuevo.getByPlaceholder("25.000").fill("20000");
  await nuevo.getByRole("button", { name: "Cerrar" }).click();
  // Con tres mozos más, de los cinco bartenders entran dos.
  await renglonDe(page, "Mozo/a").click();
  for (let i = 0; i < 3; i++) await hoja(page, "Mozo/a").getByRole("button", { name: "Una persona más" }).click();
  await cerrarHoja(page);
  await page.locator("#evento-puestos button").last().click();
  await expect(nuevo.getByTestId("cuantos")).toHaveText("2");
  await expect(nuevo).toContainText("$40.000 entre 2 personas.");
  await nuevo.getByRole("button", { name: "Sumar al evento" }).click();
  await expect(renglones(page).filter({ hasText: "Bartender" })).toContainText("2 personas");
});

test("el puesto a medio cargar no se pierde al recargar, y «Empezar de nuevo» lo suelta", async ({ page }) => {
  await abrir(page);
  await page.locator("#evento-puestos button").click();
  const nuevo = hoja(page, "Sumar un puesto");
  await nuevo.getByRole("button", { name: /^Bartender/ }).click();
  await nuevo.getByRole("button", { name: "Una persona más" }).click();
  await nuevo.getByPlaceholder("25.000").fill("20000");
  await page.reload();
  await page.locator("#evento-puestos button").click();
  await expect(nuevo.getByRole("button", { name: /^Bartender/ })).toHaveAttribute("aria-pressed", "true");
  await expect(nuevo.getByTestId("cuantos")).toHaveText("2");
  await expect(nuevo.getByPlaceholder("25.000")).toHaveValue("20.000");
  await nuevo.getByRole("button", { name: "Cerrar" }).click();
  await page.getByRole("button", { name: "Empezar de nuevo" }).click();
  await page.getByRole("button", { name: "Sí, borrar todo" }).click();
  await page.locator("#evento-puestos button").click();
  await expect(nuevo.getByTestId("cuantos")).toHaveText("1");
  await expect(nuevo.getByPlaceholder("25.000")).toHaveValue("");
});

test("una hoja abierta no queda encima del otro paso si se cambia con el navegador", async ({ page }) => {
  await abrir(page);
  await hastaElUltimoPaso(page);
  await page.goBack();
  await renglonDe(page, "Mozo/a").click();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.goForward();
  await expect(page.getByLabel("Nombre del evento")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("sacar un puesto deja el foco en «Sumar un puesto»; todo con teclado", async ({ page }) => {
  await abrir(page);
  await page.locator("#evento-puestos button").focus();
  await page.keyboard.press("Enter");
  const nuevo = hoja(page, "Sumar un puesto");
  await nuevo.getByRole("button", { name: /^Mozo/ }).focus();
  await page.keyboard.press("Enter");
  await nuevo.getByPlaceholder("25.000").fill("15000");
  await page.keyboard.press("Enter");
  await expect(renglones(page)).toHaveCount(1);
  await renglonDe(page, "Mozo/a").focus();
  await page.keyboard.press("Enter");
  await hoja(page, "Mozo/a").getByRole("button", { name: "Una persona más" }).focus();
  await page.keyboard.press("Space");
  await expect(hoja(page, "Mozo/a").getByTestId("cuantos")).toHaveText("2");
  await hoja(page, "Mozo/a").getByRole("button", { name: "Sacar del evento" }).focus();
  await page.keyboard.press("Enter");
  await expect(renglones(page)).toHaveCount(0);
  await expect(page.locator("#evento-puestos button")).toBeFocused();
  await expect(page.getByRole("button", { name: "Seguir" })).toBeDisabled();
  await expect(page.getByTestId("motivo-continuar")).toHaveText("Elegí el día del evento para seguir.");
});

test("recargar conserva todo, y salir y volver también; al publicar se borra", async ({ page }) => {
  await abrir(page);
  await sumarPuesto(page, /^Mozo/, "15000", 2);
  await sumarPuesto(page, /^Bachero/, "14000");
  await ponerHorario(page);
  await elegirBarrio(page, "Almagro");

  await page.reload();
  await expect(renglones(page)).toHaveCount(2);
  await esperarHorario(page, enDias(30, "21:00"), enDias(31, "04:00"));
  await expect(page.locator("#evento-zona")).toContainText("Almagro, CABA");
  await seguir(page);
  await page.getByLabel("Nombre del evento").fill("Boda Martínez");
  await page.getByLabel("Vestimenta (opcional)").fill("Camisa negra");
  await page.getByRole("switch", { name: /propinas/ }).click();

  // Salir y volver a entrar: arranca en el paso 1 con lo cargado.
  await page.goto("/shifts");
  await page.goto("/shifts/new-event");
  await expect(renglones(page)).toHaveCount(2);
  await expect(renglones(page).first()).toContainText("2 personas");
  await expect(renglones(page).nth(1)).toContainText("$14.000");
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
  await expect(tituloDePaso(page)).toHaveText("¿Qué necesitás?");
  await esperarHorario(page, enDias(30, "21:00"), enDias(31, "04:00"));
  await expect(page).not.toHaveURL(/paso=1$/);
  await page.goBack();
  await expect(tituloDePaso(page)).toHaveText("¿Publicamos?");
  await expect(page.getByLabel("Nombre del evento")).toHaveValue("Boda Martínez");
  await page.getByRole("button", { name: "Atrás" }).click();
  await expect(tituloDePaso(page)).toHaveText("¿Qué necesitás?");
  await expect(renglones(page)).toContainText("$30.000");
});

const RECHAZOS = [
  {
    caso: "el tope",
    respuesta: () => json({ detail: [{ type: "evento_demasiado_grande", loc: ["body"], msg: "Un evento puede tener hasta 25 personas en total. Si necesitás más, publicalo en dos eventos." }] }, 422),
    mensaje: "Un evento puede tener hasta 25 personas en total.",
  },
  {
    caso: "el horario",
    respuesta: () => json({ detail: "El turno no puede empezar en el pasado. Elegí un inicio desde ahora en adelante." }, 400),
    mensaje: "El turno no puede empezar en el pasado.",
  },
];

for (const r of RECHAZOS) {
  test(`si el servidor rechaza por ${r.caso}, el mensaje se ve en el paso donde se arregla`, async ({ page }) => {
    await abrir(page, r.respuesta);
    await hastaElUltimoPaso(page);
    await publicar(page).click();
    await expect(tituloDePaso(page)).toHaveText("¿Qué necesitás?");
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
  await ponerHorario(page, enDias(30, "18:00"), enDias(30, "23:00"));
  await otroHorario(page, "Bartender");
  // Las horas arrancan con las del evento.
  await esperarHorarioPropio(page, enDias(30, "18:00"), enDias(30, "23:00"));
  await expect(page.getByTestId("otro-dia")).toHaveCount(0);
  await horarioPropio(page).entra.fill("19:00");
  await cerrarHoja(page);

  // El evento se corre una semana: el puesto se queda en el día viejo.
  await ponerHorario(page, enDias(37, "18:00"), enDias(37, "23:00"));
  const aviso = `Otro día que el evento: ${dia(enDias(30, "19:00"))}`;
  await expect(renglones(page).filter({ hasText: "Bartender" })).toContainText(aviso);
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
  await renglonDe(page, "Mozo/a").click();
  await hoja(page, "Mozo/a").getByPlaceholder("25.000").fill("31000");
  await cerrarHoja(page);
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
  await expect(tituloDePaso(page)).toHaveText("¿Qué necesitás?");
  await esperarHorarioPropio(page, enDias(31, "18:00"), enDias(31, "23:00"));
  await cerrarHoja(page);
  await page.getByRole("button", { name: "Volver al chequeo" }).click();
  // «Editar puesto» sigue yendo al puesto.
  // (El freno al doble toque puede comerse el primero.)
  await expect(async () => {
    await chequeo.getByRole("button", { name: "Editar puesto" }).click({ timeout: 1000 });
    await expect(hoja(page, "Mozo/a")).toBeVisible({ timeout: 1000 });
  }).toPass();
});

test("evento que pasa la medianoche: un puesto corrido 24 horas lo dice", async ({ page }) => {
  await abrir(page);
  await sumarPuesto(page, /^Mozo/, "30000");
  await ponerHorario(page, enDias(30, "21:00"), enDias(31, "04:00"));
  await otroHorario(page, "Mozo/a");
  await ponerHorarioPropio(page, enDias(31, "18:00"), enDias(31, "23:00"));
  const aviso = `Fuera del horario del evento: ${dia(enDias(31, "18:00")).split(" ")[0]} 18:00`;
  await expect(page.getByTestId("otro-dia")).toHaveText(aviso);
  await cerrarHoja(page);
  await alUltimoPaso(page);
  await expect(page.getByRole("region", { name: "Lo que vas a publicar" })).toContainText(aviso);
});

test("el horario propio que nadie cambió se mueve con el evento; el editado queda", async ({ page }) => {
  await abrir(page);
  await sumarPuesto(page, /^Mozo/, "30000");
  await sumarPuesto(page, /^Runner/, "20000");
  await ponerHorario(page, enDias(30, "18:00"), enDias(30, "23:00"));
  await otroHorario(page, "Mozo/a");
  await cerrarHoja(page);
  await otroHorario(page, "Runner");
  await horarioPropio(page).entra.fill("17:00");
  await cerrarHoja(page);
  await page.reload();
  await ponerHorario(page, enDias(37, "18:00"), enDias(37, "23:00"));
  await renglonDe(page, "Mozo/a").click();
  await esperarHorarioPropio(page, enDias(37, "18:00"), enDias(37, "23:00"));
  await expect(page.getByTestId("otro-dia")).toHaveCount(0);
  await cerrarHoja(page);
  await renglonDe(page, "Runner").click();
  await esperarHorarioPropio(page, enDias(30, "17:00"), enDias(30, "23:00"));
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

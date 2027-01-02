import { test, expect, type Page } from "@playwright/test";
import { deContrato } from "./contrato";
import { blockExternalHosts, injectSession, mockEmptyNotifications, mockWsTicket, skipSplash, enDias, isoEnDias, elegirPuesto } from "./mocks";
import { armarTurno, elegirDia, hastaPublicarTurno, hoja, LOCAL, mockLocales, ponerHoras, ponerPago, seguir, type LocalMock } from "./turno-pasos";

/**
 * «Publicar turno» en dos pantallas (dibujo 15), con el local elegido de la
 * lista (ADR-0063): lo que viene de la última vez, el lugar según la regla del
 * servidor y la pregunta antes de pisar un turno a medio cargar.
 */

const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

const turno = (extra: Record<string, unknown> = {}) => ({
  id: "ultimo",
  company_id: "c1",
  position: "cocinero",
  status: "finalizado",
  pay_amount: "70000.00",
  start_at: isoEnDias(-3, "20:00"),
  end_at: isoEnDias(-2, "02:00"),
  created_at: "2026-12-20T10:00:00Z",
  location_id: "local-1",
  tips: false,
  meal: false,
  urgent: false,
  dress_code: null,
  ...extra,
});

const OTRO_LOCAL: LocalMock = { ...LOCAL, id: "local-2", name: "Chacarita", address: "Av. Corrientes 6271", is_main: false };

async function preparar(
  page: Page,
  { turnos = [] as unknown[], locales = [LOCAL] as LocalMock[], obligatorio = false, rechazo = null as string | null } = {}
) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockWsTicket(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(deContrato("auth_me_employer"))));
  await page.route("**/api/v1/shifts/me", (r) => r.fulfill(json(turnos)));
  await mockLocales(page, { locales, obligatorio });
  const creados: Record<string, unknown>[] = [];
  await page.route("**/api/v1/shifts", (r) => {
    if (r.request().method() !== "POST") return r.fallback();
    if (rechazo) return r.fulfill(json({ detail: rechazo }, 400));
    creados.push(r.request().postDataJSON());
    return r.fulfill(json({ id: "nuevo" }, 201));
  });
  await page.route("**/api/v1/shifts/nuevo/publish", (r) => r.fulfill(json({})));
  return creados;
}

const renglon = (page: Page, id: string) => page.locator(`#turno-${id}`);
const motivo = (page: Page) => page.getByTestId("motivo-continuar");

test("viene como la última vez: puesto, pago y horario; sólo falta el día", async ({ page }) => {
  const creados = await preparar(page, { turnos: [turno(), turno({ id: "viejo", position: "mozo", pay_amount: "1.00", created_at: "2026-11-01T10:00:00Z" })] });
  await page.goto("/shifts/new");
  await expect(renglon(page, "puesto")).toContainText("Cocinero/a");
  await expect(renglon(page, "puesto")).toContainText("Como la última vez");
  await expect(renglon(page, "pago")).toContainText("$70.000");
  await expect(renglon(page, "horario")).toContainText("20:00 → 02:00");
  await expect(motivo(page)).toHaveText("Tocá el día para seguir.");

  await page.getByRole("button", { name: "Mañana", exact: true }).click();
  await expect(page.getByTestId("total-turno")).toContainText("$70.000");
  await expect(renglon(page, "horario")).toContainText("6 h");
  await seguir(page);
  await expect(page.getByTestId("tu-turno")).toContainText("Pago por el turno");
  await page.getByRole("button", { name: "Publicar turno" }).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();
  expect(creados).toHaveLength(1);
  expect(creados[0]).toMatchObject({
    position: "cocinero",
    pay_amount: "70000",
    start_at: `${enDias(1, "20:00")}:00-03:00`,
    end_at: `${enDias(2, "02:00")}:00-03:00`,
    location_id: "local-1",
    address: "Thames 1810",
  });
});

test("si nunca publicó no inventa nada, y «Seguir» apagado lleva a lo que falta", async ({ page }) => {
  await preparar(page);
  await page.goto("/shifts/new");
  await expect(renglon(page, "puesto")).toContainText("Elegí el puesto");
  await expect(renglon(page, "pago")).toContainText("Poné el pago");
  await expect(renglon(page, "horario")).toContainText("Elegí el horario");

  const boton = page.getByRole("button", { name: "Seguir", exact: true });
  // Apagado pero contesta (`aria-disabled`): Playwright pide forzar el toque.
  await boton.click({ force: true });
  await expect(page.locator("#turno-dia [data-fecha]").first()).toBeFocused();
  await page.getByRole("button", { name: "Hoy", exact: true }).click();
  await boton.click({ force: true });
  await expect(hoja(page, "¿Qué puesto?")).toBeVisible();
});

test("lo que trajo la última vez, sin tocar nada, no es un turno a medio cargar", async ({ page }) => {
  await preparar(page, { turnos: [turno()] });
  await page.goto("/shifts/new");
  await expect(renglon(page, "puesto")).toContainText("Cocinero/a");
  const guardado = () => page.evaluate(() => sessionStorage.getItem("staffya:borrador:publicar-turno"));
  expect(await guardado()).toBeNull();

  await page.getByRole("button", { name: "Mañana", exact: true }).click();
  await expect.poll(guardado).not.toBeNull();
  await page.reload();
  await expect(page.locator("#turno-dia button[aria-expanded]")).toContainText("Mañana");
  await expect(renglon(page, "pago")).toContainText("$70.000");
});

test("los días con un pedido van marcados con su sector, y se dice", async ({ page }) => {
  const dia = enDias(3).slice(0, 10);
  await preparar(page, { turnos: [turno({ status: "publicado", start_at: isoEnDias(3, "20:00"), position: "bartender" })] });
  await page.goto("/shifts/new");
  await expect(page.getByTestId("leyenda-del-almanaque")).toContainText("barra");
  await elegirDia(page, dia);
  await page.locator("#turno-dia button[aria-expanded]").click();
  await expect(page.locator(`#turno-dia button[data-fecha="${dia}"]`)).toHaveAccessibleName(/ya pediste: barra/);
});

test("con un solo local no hay nada para elegir; con varios se elige cuál", async ({ page }) => {
  await preparar(page);
  await page.goto("/shifts/new");
  await expect(renglon(page, "lugar")).toContainText("Tu local · Palermo");
  await expect(renglon(page, "lugar")).toContainText("Validado");
  await expect(renglon(page, "lugar").getByRole("button")).toHaveCount(0);

  const creados = await preparar(page, { locales: [LOCAL, OTRO_LOCAL] });
  await page.reload();
  await renglon(page, "lugar").getByRole("button").click();
  const caja = hoja(page, "¿En cuál local?");
  await expect(caja.getByRole("link", { name: /Sumar otro local/ })).toHaveAttribute("href", "/profile/locales");
  await caja.getByRole("radio", { name: /Chacarita/ }).check();
  await caja.getByRole("button", { name: "Listo" }).click();
  await hastaPublicarTurno(page);
  await page.getByRole("button", { name: "Publicar turno" }).click();
  await expect(page.getByText("¡Turno publicado!")).toBeVisible();
  expect(creados[0]).toMatchObject({ location_id: "local-2", address: "Av. Corrientes 6271" });
});

test("con la regla apagada, un local en revisión se puede usar y no se asusta", async ({ page }) => {
  await preparar(page, { locales: [{ ...LOCAL, status: "en_revision" }] });
  await page.goto("/shifts/new");
  await expect(renglon(page, "lugar")).toContainText("Tu local · Palermo");
  await expect(renglon(page, "lugar")).not.toContainText("En revisión");
  await hastaPublicarTurno(page);
});

test("con la regla prendida, un local en revisión no deja seguir y dice por qué", async ({ page }) => {
  await preparar(page, { locales: [{ ...LOCAL, status: "en_revision" }], obligatorio: true });
  await page.goto("/shifts/new");
  await armarTurno(page);
  await expect(renglon(page, "lugar")).toContainText("En revisión");
  await expect(motivo(page)).toHaveText("Estamos validando tu local. Te avisamos apenas esté.");
  await expect(page.getByRole("button", { name: "Seguir", exact: true })).toHaveAttribute("aria-disabled", "true");
});

test("con la regla prendida, el rechazado muestra el motivo y lleva a «Tus locales»", async ({ page }) => {
  await preparar(page, { locales: [{ ...LOCAL, status: "rechazado", rejection_reason: "La dirección está incompleta" }], obligatorio: true });
  await page.goto("/shifts/new");
  await expect(renglon(page, "lugar")).toContainText("Rechazado");
  await expect(renglon(page, "lugar")).toContainText("La dirección está incompleta");
  await expect(renglon(page, "lugar").getByRole("link", { name: "Corregirlo en Tus locales" })).toHaveAttribute("href", "/profile/locales");
});

test("sin local: se invita a cargarlo ahí mismo y queda elegido", async ({ page }) => {
  await preparar(page, { locales: [] });
  await page.route("**/api/v1/companies/me/locations", (r) =>
    r.request().method() === "POST" ? r.fulfill(json({ ...LOCAL, id: "l9", ...r.request().postDataJSON(), status: "en_revision" }, 201)) : r.fallback()
  );
  await page.route(/nominatim\.openstreetmap\.org\/search/, (r) =>
    r.fulfill({
      ...json([{ lat: "-34.59", lon: "-58.42", address: { road: "Thames", house_number: "2000", suburb: "Palermo", "ISO3166-2-lvl4": "AR-C" } }]),
      headers: { "Access-Control-Allow-Origin": "*" },
    })
  );
  await page.goto("/shifts/new");
  await armarTurno(page);
  await expect(motivo(page)).toHaveText("Cargá la dirección de tu local para seguir.");
  await page.getByRole("button", { name: /Cargá la dirección de tu local/ }).click();
  const caja = hoja(page, "Sumar un local");
  await caja.getByLabel("Buscar dirección").fill("Thames 2000");
  await caja.getByRole("button", { name: "Buscar", exact: true }).click();
  await caja.getByRole("button", { name: /Thames 2000/ }).click();
  await caja.getByRole("button", { name: "Guardar" }).click();
  await expect(caja).toHaveCount(0);
  await expect(renglon(page, "lugar")).toContainText("Thames 2000");
  await expect(page.getByRole("button", { name: "Seguir", exact: true })).toBeEnabled();
});

test("si el servidor rechaza el lugar, lo dice en el renglón y no se pierde nada", async ({ page }) => {
  const mensaje = "Tu local «Palermo» todavía está en revisión. Te avisamos apenas esté validado y ahí vas a poder publicar.";
  await preparar(page, { rechazo: mensaje });
  await page.goto("/shifts/new");
  await hastaPublicarTurno(page, { pago: "48000" });
  await page.getByRole("button", { name: "Publicar turno" }).click();
  await expect(renglon(page, "lugar").getByRole("alert")).toHaveText(mensaje);
  await expect(renglon(page, "puesto")).toContainText("Mozo/a");
  await expect(renglon(page, "pago")).toContainText("$48.000");
});

test("el pago se corre con − y + y dice cuánto es por hora y cuánto pagó la última vez", async ({ page }) => {
  await preparar(page, { turnos: [turno()] });
  await page.goto("/shifts/new");
  await expect(renglon(page, "pago")).toContainText("$70.000");
  await renglon(page, "pago").getByRole("button").click();
  const caja = hoja(page, "Pago por el turno");
  const campo = caja.getByLabel("Pago por la jornada, en pesos");
  await caja.getByRole("button", { name: "Subir el pago" }).click();
  await expect(campo).toHaveValue("75.000");
  await campo.fill("80000");
  await caja.getByRole("button", { name: "Bajar el pago" }).click();
  await expect(campo).toHaveValue("75.000");
  await expect(caja.getByTestId("pago-detalle")).toContainText("La última vez pagaste $70.000");
});

test("el número del pago se ve tan grande como el «$» y un importe de siete cifras entra, también con la letra grande", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await preparar(page);
  await page.goto("/shifts/new");
  await renglon(page, "pago").getByRole("button").click();
  const campo = hoja(page, "Pago por el turno").getByLabel("Pago por la jornada, en pesos");
  await campo.fill("1250000");
  await campo.blur();
  await expect(campo).toHaveValue("1.250.000");
  for (const raiz of ["", "200%"]) {
    await page.evaluate((r) => (document.documentElement.style.fontSize = r), raiz);
    const m = await campo.evaluate((i: HTMLInputElement) => ({
      numero: parseFloat(getComputedStyle(i).fontSize),
      pesos: parseFloat(getComputedStyle(i.previousElementSibling!).fontSize),
      cortado: i.scrollWidth - i.clientWidth,
    }));
    expect(m.numero, raiz).toBeGreaterThanOrEqual(m.pesos);
    expect(m.numero, raiz).toBeGreaterThanOrEqual(32);
    expect(m.cortado, raiz).toBeLessThanOrEqual(0);
  }
});

test.describe("«Duplicar» con un turno a medio cargar", () => {
  async function conBorrador(page: Page) {
    await preparar(page);
    await page.route("**/api/v1/shifts/original", (r) => r.fulfill(json(turno({ id: "original", position: "barista", status: "publicado" }))));
    await page.goto("/shifts/new");
    await elegirPuesto(page);
    await ponerPago(page, "33000");
    await page.goto("/shifts/new?duplicate=original");
    return hoja(page, "Tenés un turno a medio cargar");
  }

  test("seguir con el que estaba", async ({ page }) => {
    const pregunta = await conBorrador(page);
    await pregunta.getByRole("button", { name: "Seguir con el que estaba" }).click();
    await expect(page).toHaveURL("/shifts/new");
    await expect(renglon(page, "puesto")).toContainText("Mozo/a");
    await expect(renglon(page, "pago")).toContainText("$33.000");
  });

  test("reemplazarlo con el duplicado", async ({ page }) => {
    const pregunta = await conBorrador(page);
    await pregunta.getByRole("button", { name: "Reemplazarlo con el duplicado" }).click();
    await expect(renglon(page, "puesto")).toContainText("Barista");
    await expect(renglon(page, "pago")).toContainText("$70.000");
  });
});

const LO_QUE_DICE_EL_TEXTO = (dia: string) => ({
  position: "mozo",
  start_at: `${dia}T20:00:00-03:00`,
  end_at: `${enDias(13, "02:00").slice(0, 10)}T02:00:00-03:00`,
  pay_amount: "45000",
  urgent: false,
  meal: false,
  tips: false,
  dress_code: null,
  missing: [],
  assumptions: ["Supuse que es este sábado"],
});

test("lo tocado no se pisa ni se publica callado: si el texto dice otro día, se elige", async ({ page }) => {
  const creados = await preparar(page);
  const tocado = enDias(10, "20:00").slice(0, 10);
  const dicho = enDias(12, "20:00").slice(0, 10);
  await page.route("**/api/v1/shifts/parse-text", (r) => r.fulfill(json(LO_QUE_DICE_EL_TEXTO(dicho))));
  await page.goto("/shifts/new");
  await elegirDia(page, tocado);
  await page.locator("#turno-palabras button").click();
  await page.getByPlaceholder(/necesito un mozo/).fill("un mozo este sábado de 20 a 02, 45000");
  await page.getByRole("button", { name: "Completarlo por mí" }).click();

  await expect(page.getByText(/Tu texto dice otra cosa/)).toBeVisible();
  await expect(page.getByText(/Completamos todo/)).toHaveCount(0);
  const aResolver = page.getByRole("group", { name: "Día: a resolver" });
  await expect(aResolver).toContainText("Supuse que es este sábado");
  // El supuesto no queda suelto al lado de un día que no es ése.
  await expect(page.getByTestId("pre-chequeo-supuestos")).toHaveCount(0);
  const publicar = page.getByRole("button", { name: "Publicar turno" });
  await expect(page.getByTestId("motivo-publicar")).toContainText("A resolver");
  await expect(publicar).toBeDisabled();
  await expect(page.getByRole("switch", { name: "Está todo bien" })).toBeDisabled();

  // Sobrevive a una recarga (con la dirección ya en el paso: cambia un
  // instante después que la pantalla).
  await expect(page).toHaveURL(/\/shifts\/new\?paso=1$/);
  await page.reload();
  await expect(aResolver).toBeVisible();
  const numero = Number(dicho.slice(8));
  await aResolver.getByRole("button", { name: new RegExp(`^Cambiar a .+ ${numero}$`) }).click();
  await expect(aResolver).toHaveCount(0);
  await page.getByRole("switch", { name: "Está todo bien" }).click();
  await publicar.click();
  await page.getByRole("button", { name: "Sí, publicar" }).click();
  await expect.poll(() => creados.length).toBe(1);
  expect(String(creados[0].start_at).slice(0, 10)).toBe(dicho);
});

test("«Dejar» conserva lo que la persona había puesto", async ({ page }) => {
  const creados = await preparar(page);
  const tocado = enDias(10, "20:00").slice(0, 10);
  await page.route("**/api/v1/shifts/parse-text", (r) => r.fulfill(json(LO_QUE_DICE_EL_TEXTO(enDias(12, "20:00").slice(0, 10)))));
  await page.goto("/shifts/new");
  await elegirDia(page, tocado);
  await ponerPago(page, "30000");
  await page.locator("#turno-palabras button").click();
  await page.getByPlaceholder(/necesito un mozo/).fill("un mozo este sábado");
  await page.getByRole("button", { name: "Completarlo por mí" }).click();
  await page.getByRole("button", { name: new RegExp(`^Dejar .+ ${Number(tocado.slice(8))}$`) }).click();
  await page.getByRole("button", { name: "Dejar $30.000" }).click();
  await page.getByRole("switch", { name: "Está todo bien" }).click();
  await page.getByRole("button", { name: "Publicar turno" }).click();
  await page.getByRole("button", { name: "Sí, publicar" }).click();
  await expect.poll(() => creados.length).toBe(1);
  expect(String(creados[0].start_at).slice(0, 10)).toBe(tocado);
  expect(creados[0].pay_amount).toBe("30000");
});

test("reemplazar por un duplicado que no se puede traer no borra lo que estaba a medias", async ({ page }) => {
  await preparar(page);
  await page.route("**/api/v1/shifts/otro", (r) => r.fulfill(json({ detail: "Algo falló" }, 500)));
  await page.goto("/shifts/new");
  await ponerPago(page, "33000");
  await page.goto("/shifts/new?duplicate=otro");
  await page.getByRole("button", { name: "Reemplazarlo con el duplicado" }).click();
  await expect(page.getByText("Algo falló")).toBeVisible();
  await expect(renglon(page, "pago")).toContainText("$33.000");
  await expect(page).toHaveURL(/\/shifts\/new$/);
  await page.reload();
  await expect(renglon(page, "pago")).toContainText("$33.000");
});

test("el local por defecto no cambia solo cuando los turnos llegan después", async ({ page }) => {
  await preparar(page, { locales: [LOCAL, OTRO_LOCAL] });
  let soltar = () => {};
  const espera = new Promise<void>((ok) => (soltar = ok));
  await page.route("**/api/v1/shifts/me", async (r) => {
    await espera;
    await r.fulfill(json([turno({ location_id: "local-2" })]));
  });
  const locales = page.waitForResponse("**/api/v1/companies/me/locations");
  await page.goto("/shifts/new");
  await locales;
  const lugar = renglon(page, "lugar");
  await expect(lugar).toBeAttached();
  await page.waitForTimeout(300);
  await expect(lugar).not.toContainText("Tu local");
  const alto = (await lugar.boundingBox())!.height;
  soltar();
  await expect(lugar).toContainText("Tu local · Chacarita");
  expect(Math.abs((await lugar.boundingBox())!.height - alto)).toBeLessThanOrEqual(2);
});

for (const [caso, opciones, dice] of [
  ["el único local en revisión", { locales: [{ ...LOCAL, status: "en_revision" as const }], obligatorio: true }, "validando"],
  ["sin comercio cargado", {}, "Cargá tu comercio"],
] as const) {
  test(`«Seguir» apagado lleva al renglón que dice por qué: ${caso}`, async ({ page }) => {
    await preparar(page, { ...opciones, locales: "locales" in opciones ? [...opciones.locales] : [LOCAL] });
    if (caso === "sin comercio cargado") {
      await page.route("**/api/v1/companies/me/locations", (r) => r.fulfill(json({ detail: "no" }, 404)));
    }
    await page.goto("/shifts/new");
    await armarTurno(page);
    await page.getByRole("button", { name: "Seguir", exact: true }).click({ force: true });
    const enfocado = page.locator("#turno-lugar :focus");
    await expect(enfocado).toHaveAccessibleName(new RegExp(dice));
  });
}

const sinHora = (extra: Record<string, unknown>) => ({
  position: "mozo",
  start_at: null,
  end_at: null,
  pay_amount: "45000",
  urgent: false,
  meal: false,
  tips: false,
  dress_code: null,
  missing: ["a qué hora arranca"],
  assumptions: [],
  ...extra,
});

async function contarlo(page: Page, texto: string) {
  await page.locator("#turno-palabras button").click();
  await page.getByPlaceholder(/necesito un mozo/).fill(texto);
  await page.getByRole("button", { name: "Completarlo por mí" }).click();
}

test("un día dicho sin hora tampoco se pierde: queda «A resolver»", async ({ page }) => {
  await preparar(page);
  const dicho = enDias(12).slice(0, 10);
  await page.route("**/api/v1/shifts/parse-text", (r) => r.fulfill(json(sinHora({ dia_nombrado: dicho }))));
  await page.goto("/shifts/new");
  await elegirDia(page, enDias(10).slice(0, 10));
  await contarlo(page, "un mozo este sábado, 45000");
  await expect(page.getByRole("group", { name: "Día: a resolver" })).toBeVisible();
  await expect(page.getByText(/Completamos todo/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Publicar turno" })).toBeDisabled();
});

test("un día dicho sin hora se aplica si no había ninguno tocado", async ({ page }) => {
  await preparar(page);
  const dicho = enDias(12).slice(0, 10);
  await page.route("**/api/v1/shifts/parse-text", (r) => r.fulfill(json(sinHora({ dia_nombrado: dicho }))));
  await page.goto("/shifts/new");
  await contarlo(page, "un mozo este sábado, 45000");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(`#turno-dia button[data-fecha="${dicho}"][aria-pressed="true"]`)).toHaveCount(1);
});

for (const eleccion of ["Dejar", "Cambiar a"] as const) {
  test(`lo urgente va con el día dicho: «${eleccion}»`, async ({ page }) => {
    const creados = await preparar(page);
    const hoy = enDias(0).slice(0, 10);
    const nota = "Lo tomé como urgente porque es para hoy";
    await page.route("**/api/v1/shifts/parse-text", (r) =>
      r.fulfill(
        json(sinHora({ start_at: isoEnDias(0, "23:58"), end_at: isoEnDias(1, "04:00"), dia_nombrado: hoy, urgent: true, missing: [], assumptions: [nota] }))
      )
    );
    await page.goto("/shifts/new");
    await elegirDia(page, enDias(10).slice(0, 10));
    await contarlo(page, "un mozo hoy de 23.58 a 4");
    const aResolver = page.getByRole("group", { name: "Día: a resolver" });
    await expect(aResolver).toBeVisible();
    const urgente = page.getByRole("switch", { name: "Urgente" });
    await expect(urgente).not.toBeChecked();
    await expect(page.getByText(nota)).toHaveCount(0);
    await aResolver.getByRole("button", { name: new RegExp(`^${eleccion} `) }).click();
    if (eleccion === "Dejar") {
      await expect(urgente).not.toBeChecked();
      await expect(page.getByText(nota)).toHaveCount(0);
      await page.getByRole("switch", { name: "Está todo bien" }).click();
      await page.getByRole("button", { name: "Publicar turno" }).click();
      await page.getByRole("button", { name: "Sí, publicar" }).click();
      await expect.poll(() => creados.length).toBe(1);
      expect(creados[0].urgent).toBe(false);
    } else {
      await expect(urgente).toBeChecked();
      await expect(page.getByTestId("pre-chequeo-supuestos")).toContainText(nota);
    }
  });
}

test("una respuesta tardía con un conflicto no se publica desde la confirmación abierta", async ({ page }) => {
  const creados = await preparar(page);
  const base = { start_at: isoEnDias(10, "20:00"), end_at: isoEnDias(11, "02:00"), missing: [] };
  let soltar = () => {};
  const compuerta = new Promise<void>((ok) => (soltar = ok));
  let vez = 0;
  await page.route("**/api/v1/shifts/parse-text", async (r) => {
    vez += 1;
    if (vez === 1) return r.fulfill(json(sinHora(base)));
    await compuerta;
    return r.fulfill(json(sinHora({ ...base, pay_amount: "90000" })));
  });
  await page.goto("/shifts/new");
  await ponerPago(page, "45000");
  await contarlo(page, "un mozo, 45000");
  await expect(page.getByTestId("pre-chequeo")).toBeVisible();

  // Otro texto desde «El turno»; se cierra la hoja mientras la IA piensa.
  await page.getByRole("button", { name: "Atrás" }).click();
  const pedido = page.waitForRequest("**/api/v1/shifts/parse-text");
  await contarlo(page, "un mozo, 90000");
  await pedido;
  await page.keyboard.press("Escape");
  await seguir(page);
  await page.getByRole("switch", { name: "Está todo bien" }).click();
  await page.getByRole("button", { name: "Publicar turno" }).click();
  await expect(page.getByRole("button", { name: "Sí, publicar" })).toBeVisible();

  soltar();
  await expect(page.getByRole("group", { name: "Pago: a resolver" })).toBeAttached();
  await page.getByRole("button", { name: "Sí, publicar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(creados).toHaveLength(0);
  await expect(page.getByTestId("motivo-publicar")).toContainText("A resolver");
});

const NOTA_URGENTE = "Lo tomé como urgente porque es para hoy";
const deHoy = () => sinHora({ start_at: isoEnDias(0, "23:58"), end_at: isoEnDias(1, "04:00"), urgent: true, missing: [], assumptions: [NOTA_URGENTE] });

async function publicarConfirmando(page: Page, creados: Record<string, unknown>[]) {
  await page.getByRole("switch", { name: "Está todo bien" }).click();
  await page.getByRole("button", { name: "Publicar turno" }).click();
  await page.getByRole("button", { name: "Sí, publicar" }).click();
  await expect.poll(() => creados.length).toBe(1);
  return creados[0];
}

test("el servidor supuso hoy y marcó urgente, pero el día elegido es otro: no sale urgente", async ({ page }) => {
  const creados = await preparar(page);
  await page.route("**/api/v1/shifts/parse-text", (r) =>
    r.fulfill(json({ ...deHoy(), assumptions: ["No dijiste el día: lo tomé para hoy", NOTA_URGENTE] }))
  );
  await page.goto("/shifts/new");
  const dia = enDias(10).slice(0, 10);
  await elegirDia(page, dia);
  await contarlo(page, "un mozo de 21 a 2, 45000");
  await expect(page.getByTestId("pre-chequeo")).toBeVisible();
  await expect(page.getByText(NOTA_URGENTE)).toHaveCount(0);
  const cuerpo = await publicarConfirmando(page, creados);
  expect(String(cuerpo.start_at).slice(0, 10)).toBe(dia);
  expect(cuerpo.urgent).toBe(false);
});

test("lo urgente «para hoy» se cae si después se cambia el día a mano", async ({ page }) => {
  const creados = await preparar(page);
  await page.route("**/api/v1/shifts/parse-text", (r) => r.fulfill(json(deHoy())));
  await page.goto("/shifts/new");
  await contarlo(page, "un mozo hoy de 23.58 a 4, 45000");
  await expect(page.getByTestId("pre-chequeo")).toContainText("Urgente");
  await page.getByRole("button", { name: "Atrás" }).click();
  const dia = enDias(10).slice(0, 10);
  await elegirDia(page, dia);
  await seguir(page);
  await expect(page.getByRole("switch", { name: "Urgente" })).not.toBeChecked();
  await expect(page.getByText(NOTA_URGENTE)).toHaveCount(0);
  const cuerpo = await publicarConfirmando(page, creados);
  expect(cuerpo.urgent).toBe(false);
});

test("«Cambiar a» no vuelve a prender lo urgente si la persona lo apagó", async ({ page }) => {
  await preparar(page);
  await page.route("**/api/v1/shifts/parse-text", (r) => r.fulfill(json(deHoy())));
  await page.goto("/shifts/new");
  await elegirDia(page, enDias(10).slice(0, 10));
  await contarlo(page, "un mozo hoy de 23.58 a 4, 45000");
  const urgente = page.getByRole("switch", { name: "Urgente" });
  await urgente.click();
  await urgente.click();
  await expect(urgente).not.toBeChecked();
  await page.getByRole("button", { name: /^Cambiar a / }).click();
  await expect(urgente).not.toBeChecked();
});

test("un día puesto sin hora se dice en el chequeo, en el renglón del día", async ({ page }) => {
  await preparar(page);
  const dia = enDias(12).slice(0, 10);
  await page.route("**/api/v1/shifts/parse-text", (r) => r.fulfill(json(sinHora({ dia_nombrado: dia }))));
  await page.goto("/shifts/new");
  await contarlo(page, "el mozo del viernes faltó, necesito uno");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await ponerHoras(page, "20:00", "02:00");
  await seguir(page);
  const renglonDia = page.getByTestId("pre-chequeo").locator("dl > div").filter({ hasText: "Día" }).first();
  await expect(renglonDia).toContainText(new RegExp(`Entendí que es el \\S+ ${Number(dia.slice(8))}`));
  await expect(renglonDia.getByRole("button", { name: "Editar día" })).toBeVisible();
});

test("con la confirmación abierta y un horario que dejó de valer, «Sí, publicar» lleva a corregirlo", async ({ page }) => {
  const creados = await preparar(page);
  let soltar = () => {};
  const compuerta = new Promise<void>((ok) => (soltar = ok));
  let vez = 0;
  await page.route("**/api/v1/shifts/parse-text", async (r) => {
    vez += 1;
    if (vez === 1) return r.fulfill(json(sinHora({ start_at: isoEnDias(10, "20:00"), end_at: isoEnDias(11, "02:00"), missing: [] })));
    await compuerta;
    return r.fulfill(json(sinHora({ start_at: isoEnDias(-3, "20:00"), end_at: isoEnDias(-2, "02:00"), missing: [] })));
  });
  await page.goto("/shifts/new");
  await contarlo(page, "un mozo, 45000");
  await expect(page.getByTestId("pre-chequeo")).toBeVisible();
  await page.getByRole("button", { name: "Atrás" }).click();
  const pedido = page.waitForRequest("**/api/v1/shifts/parse-text");
  await contarlo(page, "otra vez");
  await pedido;
  await page.keyboard.press("Escape");
  await seguir(page);
  await page.getByRole("switch", { name: "Está todo bien" }).click();
  await page.getByRole("button", { name: "Publicar turno" }).click();
  await expect(page.getByRole("button", { name: "Sí, publicar" })).toBeVisible();
  soltar();
  await expect(page.getByTestId("pre-chequeo-faltan")).toBeAttached();
  await page.getByRole("button", { name: "Sí, publicar" }).click();
  await expect(hoja(page, "Horario")).toBeVisible();
  expect(creados).toHaveLength(0);
});

test("la nota del día sigue si el texto siguiente no habla del día, y se va al cambiarlo a mano", async ({ page }) => {
  await preparar(page);
  const dia = enDias(12).slice(0, 10);
  let vez = 0;
  await page.route("**/api/v1/shifts/parse-text", (r) => {
    vez += 1;
    return r.fulfill(json(vez === 1 ? sinHora({ dia_nombrado: dia, pay_amount: null }) : sinHora({ position: null, pay_amount: "50000" })));
  });
  const nota = page.getByText(new RegExp(`Entendí que es el \\S+ ${Number(dia.slice(8))}`));
  await page.goto("/shifts/new");
  await contarlo(page, "un mozo el viernes");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await contarlo(page, "pago 50000");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await ponerHoras(page, "20:00", "02:00");
  await seguir(page);
  await expect(page.getByTestId("pre-chequeo")).toContainText("$50.000");
  await expect(nota).toBeVisible();
  await page.getByRole("button", { name: "Atrás" }).click();
  await elegirDia(page, enDias(14).slice(0, 10));
  await seguir(page);
  await expect(page.getByTestId("pre-chequeo")).toBeVisible();
  await expect(page.getByText(/Entendí que es el/)).toHaveCount(0);
});

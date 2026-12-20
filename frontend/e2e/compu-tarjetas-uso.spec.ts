import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";
import { deContrato, opcionesDeContrato } from "./contrato";

/**
 * El uso diario en tarjetas (ADR-0033, 2026-12-08; maquetas
 * `docs/design-system/propuestas/compu-tarjetas/{chats,chats-comercio,editar-perfil,
 * editar-perfil-comercio,ajustes,asistente-*,soporte,soporte-ticket}.html`), a 1440 y
 * 1920 px: Chats, Editar perfil, Ajustes, Asistente y Soporte con el encabezado sin
 * cielo y alineado al logo, las tarjetas de una misma fila a la misma y y altura (±1),
 * los bordes de la grilla simétricos, un solo ámbar en el contenido y sin scroll de
 * costado. A 390 siguen como hoy (el botón de guardar al pie del formulario, «Cerrar
 * ticket» junto a «Enviar», sin «Qué podés pedirle»). Toda la API mockeada.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const haceMin = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const CHATS = [
  { shift_id: "s1", shift_title: "bartender", other_party_name: "Bar Mirasol", other_party_photo: null, last_message: "Dale, te esperamos 19:45 para el armado.", last_message_at: haceMin(0), unread_count: 2 },
  { shift_id: "s2", shift_title: "mozo", other_party_name: "La Vermutería del Pasaje", other_party_photo: null, last_message: "¿Hay que llevar delantal?", last_message_at: haceMin(60 * 24 * 3), unread_count: 0 },
];
const mensajes = (yo: string) => [
  { id: "m1", shift_id: "s1", sender_user_id: "otro", body: "Hola Camila, ¿venís?", created_at: haceMin(30), read: true },
  { id: "m2", shift_id: "s1", sender_user_id: yo, body: "Sí, llego 19:45.", created_at: haceMin(20), read: true },
];
const ticket = (id: string, subject: string, status: string, category = "cv_documentos") => ({
  id, user_id: "u", category, subject, status,
  created_at: "2026-11-10T12:00:00-03:00", updated_at: "2026-11-10T12:00:00-03:00",
});
const TICKETS = [
  ticket("t1", "No puedo subir mi CV", "abierto"), ticket("t2", "Me cobraron dos veces", "cerrado", "pagos"),
  ticket("t3", "No me llegan los avisos", "abierto", "cuenta"), ticket("t4", "El turno figura mal", "cerrado", "turno"),
];
const detalle = (yo: string, status = "abierto") => ({
  ...ticket("t1", "No puedo subir mi CV", status),
  references: { shift: { id: "s1", title: "Mozo/a", start_at: "2026-11-22T20:00:00-03:00", company_name: "Bar Mirasol" }, company: null },
  messages: [
    { id: "m1", ticket_id: "t1", sender_user_id: yo, body: "No me deja subir el PDF.", created_at: "2026-11-10T12:00:00-03:00" },
    { id: "m2", ticket_id: "t1", sender_user_id: "otro", body: "Probá con una foto.", created_at: "2026-11-10T12:20:00-03:00" },
  ],
});

type Rol = "worker" | "employer";
type Op = { chats?: unknown[]; tickets?: unknown[]; falla?: boolean; cerrado?: boolean };
async function abrir(page: Page, ancho: number, rol: Rol, ruta: string, o: Op = {}, alto = 900) {
  const yo = rol === "worker" ? "user-worker-1" : "user-employer-1";
  await page.setViewportSize({ width: ancho, height: alto });
  await setTheme(page, "light");
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  // Catch-all primero: Playwright resuelve la última ruta registrada.
  await page.route("**/api/v1/**", (r) => (r.request().method() === "GET" ? r.fulfill(json([])) : r.continue()));
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(opcionesDeContrato(rol === "worker" ? "auth_me_worker" : "auth_me_employer")));
  await page.route("**/api/v1/chats", (r) => r.fulfill(json(o.chats ?? CHATS)));
  await page.route("**/api/v1/chats/s1/messages", (r) => r.fulfill(json(mensajes(yo))));
  await page.route("**/api/v1/support/tickets/mine", (r) => r.fulfill(json(o.tickets ?? TICKETS)));
  await page.route("**/api/v1/support/tickets/t1", (r) => r.fulfill(json(detalle(yo, o.cerrado ? "cerrado" : "abierto"))));
  await page.route("**/api/v1/workers/me/profile", (r) => {
    if (o.falla && r.request().method() !== "GET") {
      return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ detail: "No se pudo guardar el perfil" }) });
    }
    return r.fulfill(json(deContrato("perfil_trabajador", { skills: ["bartender", "cajero"], city: "Retiro, CABA" })));
  });
  await page.route("**/api/v1/companies/me**", (r) => r.fulfill(opcionesDeContrato("perfil_comercio")));
  await page.route("**/api/v1/assistant/query", (r) => r.fulfill(json({ intent: "consultar_turnos", message: null, query_summary: "Tenés 2 turnos publicados esta semana.", query_tab: "todos" })));
  await page.goto(ruta);
}

const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;
const sinScrollLateral = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
/** Los botones y links con relleno ámbar visibles fuera de la barra de arriba (que tiene el suyo). */
const ambarEnElContenido = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("button, a")].filter((e) => {
      if (e.closest("header")) return false;
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).backgroundImage.includes("rgb(184, 50, 28)");
    }).length
  );
/** Dos cajas en la misma fila: la misma y y la misma altura (±1). */
const parejas = (a: { y: number; height: number }, b: { y: number; height: number }) => {
  expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(a.height - b.height)).toBeLessThanOrEqual(1);
};
/** El encabezado a la x del logo y los bordes de la grilla simétricos. */
async function encabezadoYBordes(page: Page, ancho: number, titulo: string, derecha: { x: number; width: number }) {
  const logo = await box(page, "header.barra-compu a");
  const h1 = page.getByRole("heading", { level: 1, name: titulo });
  const caja = (await h1.boundingBox())!;
  // Con la vuelta (44 px + 16 de aire) el título arranca después de ella: la vuelta es la que va al logo.
  const vuelta = page.locator(".vuelta-compu").first();
  const izq = (await vuelta.count()) ? (await vuelta.boundingBox())!.x : caja.x;
  expect(Math.abs(izq - logo.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(ancho - (derecha.x + derecha.width) - logo.x)).toBeLessThanOrEqual(1);
}

for (const ancho of [1024, 1440, 1920]) {
  test(`a ${ancho}: Chats con una conversación abierta, la lista (4) y la conversación (8) parejas, y «Enviar» el único tomate`, async ({ page }) => {
    await abrir(page, ancho, "worker", "/chats/s1");
    await expect(page.getByText("Sí, llego 19:45.")).toBeVisible();
    const logo = await box(page, "header.barra-compu a");
    const titulo = await box(page, "main h1, h1");
    expect(Math.abs(titulo.x - logo.x)).toBeLessThanOrEqual(1);
    expect(await page.locator(".cielo-compu").evaluate((e) => getComputedStyle(e).backgroundImage)).toBe("none");
    const lista = (await page.locator(".chats-lista-compu").boundingBox())!;
    const conv = (await page.locator(".chats-conversacion-compu").boundingBox())!;
    parejas(lista, conv);
    expect(Math.abs(lista.x - logo.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(ancho - (conv.x + conv.width) - logo.x)).toBeLessThanOrEqual(1);
    expect(Math.abs((conv.width + 20) / (lista.width + 20) - 2)).toBeLessThan(0.05);
    // Llena la ventana: no hay scroll de la página y las tarjetas llegan casi al pie.
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight)).toBe(true);
    expect(lista.y + lista.height).toBeGreaterThan(900 - 60);
    // «Enviar» apagado sin texto; con texto es el único ámbar.
    expect(await ambarEnElContenido(page)).toBe(0);
    await page.getByPlaceholder("Escribí un mensaje...").fill("Hola");
    expect(await ambarEnElContenido(page)).toBe(1);
    await sinScrollLateral(page);
  });

  test(`a ${ancho}: Chats sin conversaciones, la lista ocupa el ancho y no queda un panel vacío al lado`, async ({ page }) => {
    await abrir(page, ancho, "employer", "/chats", { chats: [] });
    await expect(page.getByText("Acá se arreglan los detalles")).toBeVisible();
    const logo = await box(page, "header.barra-compu a");
    const lista = (await page.locator(".chats-lista-compu").boundingBox())!;
    expect(Math.abs(lista.x - logo.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(ancho - (lista.x + lista.width) - logo.x)).toBeLessThanOrEqual(1);
    await expect(page.locator(".chats-conversacion-compu")).toBeHidden();
    await sinScrollLateral(page);
  });

  test(`a ${ancho}: Editar perfil (trabajador) con «Guardar cambios» en el encabezado, dos columnas (8 + 4) que terminan juntas y un solo tomate`, async ({ page }) => {
    await abrir(page, ancho, "worker", "/profile/edit");
    await expect(page.getByRole("heading", { level: 2, name: "Habilidades" }).or(page.getByText("Habilidades", { exact: true }))).toBeVisible();
    const guardar = page.getByRole("button", { name: "Guardar cambios" });
    await expect(guardar).toBeVisible();
    const cols = page.locator(".perfil-columna-compu");
    await expect(cols).toHaveCount(2);
    const izq = (await cols.first().boundingBox())!;
    const der = (await cols.last().boundingBox())!;
    parejas(izq, der);
    expect(Math.abs((izq.width + 20) / (der.width + 20) - 2)).toBeLessThan(0.05);
    const g = (await guardar.boundingBox())!;
    expect(g.y + g.height).toBeLessThan(izq.y);
    await encabezadoYBordes(page, ancho, "Editar perfil", { x: g.x, width: g.width });
    // El botón es de este formulario aunque esté fuera de él.
    expect(await guardar.evaluate((b) => (b as HTMLButtonElement).form?.id)).toBe("form-perfil-trabajador");
    // Las dos tarjetas de la izquierda y las dos de la derecha: bordes a la misma x.
    const tarjetas = page.locator(".perfil-columna-compu > .tarjeta-compu");
    await expect(tarjetas).toHaveCount(5);
    expect(await ambarEnElContenido(page)).toBe(1);
    await sinScrollLateral(page);
  });

  test(`a ${ancho}: Editar perfil con un error de guardado lo muestra junto a «Guardar cambios», en el encabezado`, async ({ page }) => {
    await abrir(page, ancho, "worker", "/profile/edit", { falla: true });
    const guardar = page.getByRole("button", { name: "Guardar cambios" });
    await guardar.click();
    const aviso = page.getByRole("alert").filter({ hasText: "No se pudo guardar el perfil" });
    await expect(aviso).toBeVisible();
    const a = (await aviso.boundingBox())!;
    const g = (await guardar.boundingBox())!;
    const cols = (await page.locator(".perfil-columna-compu").first().boundingBox())!;
    expect(a.y + a.height).toBeLessThan(cols.y);
    expect(a.x + a.width).toBeLessThanOrEqual(g.x);
    await sinScrollLateral(page);
  });

  test(`a ${ancho}: con la página desplazada, el aviso de error de guardado entra en pantalla`, async ({ page }) => {
    await abrir(page, ancho, "worker", "/profile/edit", { falla: true }, 500);
    const guardar = page.getByRole("button", { name: "Guardar cambios" });
    await page.getByRole("switch", { name: "Disponible para tomar turnos" }).scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(50);
    await guardar.evaluate((b) => (b as HTMLButtonElement).form?.requestSubmit());
    await expect(page.getByRole("alert").filter({ hasText: "No se pudo guardar el perfil" })).toBeInViewport();
  });

  test(`a ${ancho}: Datos del comercio con «Guardar cambios» en el encabezado, la izquierda (5) y la ubicación (7) que terminan juntas`, async ({ page }) => {
    await abrir(page, ancho, "employer", "/profile/edit");
    const guardar = page.getByRole("button", { name: "Guardar cambios" });
    await expect(guardar).toBeVisible();
    // El mapa se carga perezoso: se mide con la tarjeta de ubicación ya armada.
    await expect(page.getByPlaceholder("Buscá la dirección de tu local")).toBeVisible();
    const nombre = (await page.locator(".perfil-nombre-compu").boundingBox())!;
    const foto = (await page.locator(".tarjeta-compu", { hasText: "Foto del local" }).first().boundingBox())!;
    const ubic = (await page.locator(".perfil-ubicacion-compu").boundingBox())!;
    expect(Math.abs(nombre.y - ubic.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(foto.y + foto.height - (ubic.y + ubic.height))).toBeLessThanOrEqual(1);
    expect(Math.abs(foto.x - nombre.x)).toBeLessThanOrEqual(1);
    const g = (await guardar.boundingBox())!;
    expect(g.y + g.height).toBeLessThan(nombre.y);
    await encabezadoYBordes(page, ancho, "Datos del comercio", { x: g.x, width: g.width });
    expect(await ambarEnElContenido(page)).toBe(1);
    await sinScrollLateral(page);
  });

  test(`a ${ancho}: Ajustes con «Apariencia» (5) y «Cuenta» (7) parejas, sin tomate`, async ({ page }) => {
    await abrir(page, ancho, "worker", "/profile/settings");
    const ap = (await page.locator(".ajustes-apariencia-compu").boundingBox())!;
    const cu = (await page.locator(".ajustes-cuenta-compu").boundingBox())!;
    parejas(ap, cu);
    expect(Math.abs((cu.width + 20) / (ap.width + 20) - 7 / 5 - 0.0)).toBeLessThan(0.1);
    await encabezadoYBordes(page, ancho, "Ajustes", cu);
    await expect(page.getByRole("heading", { level: 2, name: "Apariencia" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Cuenta" })).toBeVisible();
    expect(await ambarEnElContenido(page)).toBe(0);
    await sinScrollLateral(page);
  });

  test(`a ${ancho}: Asistente del comercio con la conversación (8) y «Qué podés pedirle» (4); «Enviar» es el único tomate`, async ({ page }) => {
    await abrir(page, ancho, "employer", "/assistant");
    const conv = (await page.locator(".asistente-tarjeta-compu").boundingBox())!;
    const pedidos = (await page.locator(".asistente-pedidos-compu").boundingBox())!;
    expect(Math.abs(conv.y - pedidos.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(ancho - (pedidos.x + pedidos.width) - conv.x)).toBeLessThanOrEqual(1);
    expect(Math.abs((conv.width + 20) / (pedidos.width + 20) - 2)).toBeLessThan(0.05);
    await expect(page.getByRole("heading", { level: 2, name: "Qué podés pedirle" })).toBeVisible();
    await expect(page.locator(".asistente-pedidos-compu li")).toHaveText(
      ["Publicar un turno o evento", "Ver tus turnos", "Buscar candidatos", "Quién se postuló a algo", "Si un postulante está verificado"],
    );
    // Llena la ventana, con el campo de escribir al pie de la tarjeta.
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight)).toBe(true);
    const campo = (await page.locator("textarea").boundingBox())!;
    expect(campo.y + campo.height).toBeLessThan(conv.y + conv.height);
    expect(campo.y).toBeGreaterThan(conv.y + conv.height / 2);
    expect(await ambarEnElContenido(page)).toBe(0);
    await page.locator("textarea").fill("Necesito un mozo");
    expect(await ambarEnElContenido(page)).toBe(1);
    // Un intercambio: la pregunta en azul hondo (no ámbar) y la respuesta con su acción.
    await page.getByRole("button", { name: "Enviar" }).click();
    await expect(page.getByRole("button", { name: "Ver en el panel" })).toBeVisible();
    expect(await page.locator(".asistente-burbuja-usuario").evaluate((e) => getComputedStyle(e).backgroundImage)).not.toContain("rgb(184, 50, 28)");
    expect(await ambarEnElContenido(page)).toBe(0);
    await sinScrollLateral(page);
  });

  test(`a ${ancho}: Asistente de quien trabaja con «Qué podés pedirle» con la frase de su mensaje, entera`, async ({ page }) => {
    await abrir(page, ancho, "worker", "/assistant");
    await expect(page.getByText("Contame qué turno buscás — puesto, zona, a cuántos kilómetros y para cuándo.").first()).toBeVisible();
    await expect(page.locator(".asistente-pedidos-compu li")).toHaveText(["Contame qué turno buscás — puesto, zona, a cuántos kilómetros y para cuándo."]);
    await sinScrollLateral(page);
  });

  test(`a ${ancho}: Soporte con «Nuevo» en el encabezado y los tickets en grilla de 3, parejos`, async ({ page }) => {
    await abrir(page, ancho, "worker", "/support");
    await expect(page.getByText("No puedo subir mi CV")).toBeVisible();
    const nuevo = page.getByRole("button", { name: "Nuevo" });
    await expect(nuevo).toBeVisible();
    const n = (await nuevo.boundingBox())!;
    const tarjetas = page.locator(".soporte-ticket");
    await expect(tarjetas).toHaveCount(4);
    const cajas = await Promise.all([0, 1, 2, 3].map(async (i) => (await tarjetas.nth(i).boundingBox())!));
    for (const c of cajas.slice(0, 3)) parejas(c, cajas[0]);
    expect(cajas[3].y).toBeGreaterThan(cajas[0].y + cajas[0].height);
    expect(Math.abs(cajas[3].x - cajas[0].x)).toBeLessThanOrEqual(1);
    expect(n.y + n.height).toBeLessThan(cajas[0].y);
    await encabezadoYBordes(page, ancho, "Soporte", { x: cajas[2].x, width: cajas[2].width });
    expect(Math.abs(n.x + n.width - (cajas[2].x + cajas[2].width))).toBeLessThanOrEqual(1);
    expect(await ambarEnElContenido(page)).toBe(1);
    await sinScrollLateral(page);
  });

  test(`a ${ancho}: Soporte sin tickets conserva su único «Hacer una consulta» (no suma «Nuevo»)`, async ({ page }) => {
    await abrir(page, ancho, "worker", "/support", { tickets: [] });
    await expect(page.getByText("Todavía no hiciste ninguna consulta")).toBeVisible();
    await expect(page.getByRole("button", { name: "Nuevo" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Hacer una consulta" })).toBeVisible();
    expect(await ambarEnElContenido(page)).toBe(1);
    await sinScrollLateral(page);
  });

  test(`a ${ancho}: un ticket con la conversación (8) y «Datos de la consulta» (4) parejas, «Cerrar consulta» en la tarjeta de datos`, async ({ page }) => {
    await abrir(page, ancho, "worker", "/support/t1");
    await expect(page.getByText("Probá con una foto.")).toBeVisible();
    const conv = (await page.locator(".soporte-conversacion-compu").boundingBox())!;
    const datos = page.getByRole("complementary", { name: "Datos de la consulta" });
    const d = (await datos.boundingBox())!;
    parejas(conv, d);
    await encabezadoYBordes(page, ancho, "No puedo subir mi CV", d);
    expect(Math.abs((conv.width + 20) / (d.width + 20) - 2)).toBeLessThan(0.05);
    await expect(datos.getByRole("heading", { name: "Datos de la consulta" })).toBeVisible();
    // «Cerrar consulta» pasó a la tarjeta de datos, al pie, y no está junto a «Enviar».
    const cerrar = page.getByRole("button", { name: "Cerrar consulta" });
    await expect(cerrar).toHaveCount(1);
    const c = (await cerrar.boundingBox())!;
    expect(c.x).toBeGreaterThanOrEqual(d.x);
    expect(c.y + c.height).toBeLessThanOrEqual(d.y + d.height);
    expect(Math.abs(c.y + c.height - (d.y + d.height - 22))).toBeLessThanOrEqual(2);
    // Misma confirmación que hoy.
    await cerrar.click();
    await expect(page.getByRole("heading", { name: "¿Cerrar esta consulta?" })).toBeVisible();
    await page.getByRole("button", { name: "Volver" }).click();
    await expect(page.getByRole("heading", { name: "¿Cerrar esta consulta?" })).toBeHidden();
    // «Enviar» apagado; con texto, el único ámbar.
    expect(await ambarEnElContenido(page)).toBe(0);
    await page.getByPlaceholder("Escribí tu respuesta...").fill("Gracias");
    expect(await ambarEnElContenido(page)).toBe(1);
    await sinScrollLateral(page);
  });

  test(`a ${ancho}: un ticket cerrado no tiene «Cerrar consulta»`, async ({ page }) => {
    await abrir(page, ancho, "worker", "/support/t1", { cerrado: true });
    await expect(page.getByText("Esta consulta está cerrada. Si necesitás algo más, hacé una nueva.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Cerrar consulta" })).toHaveCount(0);
    await expect(page.getByRole("complementary", { name: "Datos de la consulta" })).toBeVisible();
    await sinScrollLateral(page);
  });
}

// El celular sigue como hoy.
test.describe("a 390 sigue como hoy", () => {
  test("Editar perfil: «Guardar cambios» al pie del formulario, sin tarjetas ni encabezado de una fila", async ({ page }) => {
    await abrir(page, 390, "worker", "/profile/edit", {}, 844);
    const guardar = page.getByRole("button", { name: "Guardar cambios" });
    await expect(guardar).toBeVisible();
    expect(await guardar.evaluate((b) => (b as HTMLButtonElement).closest("form")?.id)).toBe("form-perfil-trabajador");
    await expect(page.locator(".perfil-columna-compu")).toHaveCount(0);
    await expect(page.locator(".app-cielo").first()).toBeVisible();
    // El orden de siempre: Ubicación arriba y «Disponible» al final.
    const ubicacion = (await page.getByText("Ubicación", { exact: true }).boundingBox())!;
    const disponible = (await page.getByRole("switch", { name: "Disponible para tomar turnos" }).boundingBox())!;
    expect(ubicacion.y).toBeLessThan(disponible.y);
    expect(disponible.y).toBeLessThan((await guardar.boundingBox())!.y);
    await sinScrollLateral(page);
  });

  test("Soporte: «Nuevo» arriba de la lista y «Cerrar consulta» junto a «Enviar»", async ({ page }) => {
    await abrir(page, 390, "worker", "/support", {}, 844);
    await expect(page.getByRole("button", { name: "Nuevo" })).toBeVisible();
    await expect(page.locator(".cola-compu")).toBeHidden();
    await page.goto("/support/t1");
    await expect(page.getByText("Probá con una foto.")).toBeVisible();
    const cerrar = page.getByRole("button", { name: "Cerrar consulta" });
    const enviar = page.getByRole("button", { name: "Enviar" });
    expect(Math.abs((await cerrar.boundingBox())!.y - (await enviar.boundingBox())!.y)).toBeLessThanOrEqual(2);
    await expect(page.getByRole("heading", { name: "Datos de la consulta" })).toBeHidden();
    await sinScrollLateral(page);
  });

  test("Asistente: sin «Qué podés pedirle»", async ({ page }) => {
    await abrir(page, 390, "employer", "/assistant", {}, 844);
    await expect(page.getByRole("button", { name: "Enviar" })).toBeVisible();
    await expect(page.getByText("Qué podés pedirle")).toBeHidden();
    await sinScrollLateral(page);
  });

  test("Chats y Ajustes: la lista y las filas de siempre", async ({ page }) => {
    await abrir(page, 390, "worker", "/chats", {}, 844);
    await expect(page.getByRole("link", { name: /Bar Mirasol/ })).toBeVisible();
    await expect(page.locator(".app-cielo").first()).toBeVisible();
    await page.goto("/profile/settings");
    await expect(page.getByRole("heading", { level: 2, name: "Apariencia" })).toBeVisible();
    await sinScrollLateral(page);
  });
});

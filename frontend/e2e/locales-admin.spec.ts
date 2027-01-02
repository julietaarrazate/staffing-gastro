import { test, expect, type Page } from "@playwright/test";
import { deContrato } from "./contrato";
import { blockExternalHosts, injectSession, mockEmptyNotifications, mockWsTicket, skipSplash } from "./mocks";

/** «Para validar» (ADR-0063): la cola, validar, rechazar con motivo y el 409. */

const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

const pendiente = (id: string, name: string, address: string, extra: Record<string, unknown> = {}) => ({
  id,
  company_id: `c-${id}`,
  company_user_id: `u-${id}`,
  company_name: "La Esquina",
  business_verified: true,
  company_validated_locations: 0,
  name,
  address,
  city: `${name}, CABA`,
  latitude: -34.575,
  longitude: -58.449,
  is_main: true,
  status: "en_revision",
  updated_at: "2026-12-30T12:00:00Z",
  ...extra,
});

type Pendiente = ReturnType<typeof pendiente>;

/** Lo que el servidor de mentira tiene y lo que recibió. Cada prueba lo puede
 *  tocar entre un paso y otro (otro admin decide, el comercio muda un local). */
interface Servidor {
  cola: Pendiente[];
  mandado: { ruta: string; cuerpo: unknown }[];
  /** Lo que contesta la PRÓXIMA escritura, una sola vez (un 409, un 404). */
  proximaEscritura?: ReturnType<typeof json>;
  /** Cuánto tarda en contestar la cola (una recarga que llega tarde). */
  demoraDeLaCola: number;
  /** El comercio le cambia la dirección a un local: el servidor ordena la cola
   *  por último cambio, así que el mudado pasa al final. */
  mudar: (id: string, address: string) => void;
}

async function preparar(page: Page, colaInicial?: Pendiente[]): Promise<Servidor> {
  const servidor: Servidor = {
    cola: colaInicial ?? [
      pendiente("a", "Colegiales", "Conde 1002"),
      pendiente("b", "Palermo", "Thames 1810", { company_validated_locations: 2, is_main: false }),
    ],
    mandado: [],
    demoraDeLaCola: 0,
    mudar(id, address) {
      const local = servidor.cola.find((l) => l.id === id);
      if (!local) return;
      servidor.cola = [...servidor.cola.filter((l) => l.id !== id), { ...local, address }];
    },
  };
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await mockWsTicket(page);
  await page.route("**/api/v1/**", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(deContrato("auth_me_admin"))));
  await page.route("**/api/v1/auth/2fa", (r) => r.fulfill(json({ enabled: true, enabled_at: null, recovery_codes_left: 8 })));
  await page.route("**/api/v1/admin/locations/**", async (r) => {
    const req = r.request();
    const ruta = new URL(req.url()).pathname.replace(/^.*\/api\/v1/, "");
    // Como el servidor: primero los listos, y el número cuenta sólo esos. Se
    // mira la cola al contestar, no al llegar el pedido.
    const listos = () => servidor.cola.filter((l) => l.business_verified);
    const cuentas = () => ({ total: listos().length, waiting_verification: servidor.cola.length - listos().length });
    if (ruta === "/admin/locations/pending/summary") return r.fulfill(json(cuentas()));
    if (req.method() === "GET") {
      if (servidor.demoraDeLaCola) await new Promise((listo) => setTimeout(listo, servidor.demoraDeLaCola));
      const items = [...listos(), ...servidor.cola.filter((l) => !l.business_verified)];
      return r.fulfill(json({ ...cuentas(), items }));
    }
    servidor.mandado.push({ ruta, cuerpo: req.postDataJSON() });
    if (servidor.proximaEscritura) {
      const respuesta = servidor.proximaEscritura;
      servidor.proximaEscritura = undefined;
      return r.fulfill(respuesta);
    }
    const id = ruta.split("/")[3];
    const decidido = servidor.cola.find((l) => l.id === id);
    servidor.cola = servidor.cola.filter((l) => l.id !== id);
    return r.fulfill(json(decidido));
  });
  return servidor;
}

const CAMBIO = "El comercio cambió este local mientras lo mirabas. Miralo de nuevo antes de decidir.";
const YA_NO_ESPERA = "El local que estabas mirando ya no espera";
const tres = () => [
  pendiente("a", "Colegiales", "Conde 1002"),
  pendiente("b", "Palermo", "Thames 1810", { is_main: false }),
  pendiente("c", "Chacarita", "Av. Corrientes 6271", { is_main: false }),
];

const abierto = (page: Page) => page.getByTestId("local-abierto");

test("muestra lo que hay para decidir y valida sobre lo que se vio", async ({ page }) => {
  const { mandado } = await preparar(page);
  await page.goto("/admin/locales");

  await expect(page.getByText("2 locales esperan")).toBeVisible();
  await expect(abierto(page)).toContainText("La Esquina · Colegiales");
  await expect(abierto(page)).toContainText("Local principal");
  await expect(abierto(page)).toContainText("Negocio verificado");
  await expect(abierto(page)).toContainText("Es su primer local");
  await expect(abierto(page).getByRole("link", { name: "Ver la ficha del comercio" })).toHaveAttribute("href", "/admin/personas/u-a");
  const mapa = abierto(page).getByRole("link", { name: "Buscar en el mapa" });
  await expect(mapa).toHaveAttribute("target", "_blank");
  await expect(mapa).toHaveAttribute(
    "href",
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("La Esquina, Conde 1002, Colegiales, CABA")}`
  );
  await expect(page.getByRole("button", { name: "Validar", exact: true })).toHaveCount(1);

  await abierto(page).getByRole("button", { name: "Validar" }).click();
  await expect(abierto(page)).toContainText("La Esquina · Palermo");
  await expect(abierto(page)).toContainText("Sucursal");
  await expect(abierto(page)).toContainText("Negocio verificado");
  await expect(abierto(page)).toContainText("Ya tiene 2 locales validados");
  expect(mandado).toEqual([
    {
      ruta: "/admin/locations/a/validate",
      cuerpo: { address: "Conde 1002", city: "Colegiales, CABA", latitude: -34.575, longitude: -58.449 },
    },
  ]);

  await abierto(page).getByRole("button", { name: "Validar" }).click();
  await expect(page.getByText("No hay locales para validar")).toBeVisible();
});

test("un renglón cerrado se abre y el rechazo pide el motivo", async ({ page }) => {
  const { mandado } = await preparar(page);
  await page.goto("/admin/locales");

  await page.getByRole("button", { name: /Thames 1810/ }).click();
  await expect(abierto(page)).toContainText("La Esquina · Palermo");
  await abierto(page).getByRole("button", { name: "Rechazar" }).click();

  const hoja = page.getByRole("dialog", { name: "¿Por qué no se valida?" });
  const enviar = hoja.getByRole("button", { name: "Rechazar local" });
  await expect(enviar).toBeDisabled();
  await hoja.getByRole("button", { name: "No encontramos el local en esa dirección" }).click();
  await hoja.getByLabel("Otro motivo").fill("Ahí hay una casa");
  await enviar.click();

  await expect(hoja).toBeHidden();
  await expect(abierto(page)).toContainText("La Esquina · Colegiales");
  await expect(page.getByTestId("local-cerrado")).toHaveCount(0);
  expect(mandado).toEqual([
    {
      ruta: "/admin/locations/b/reject",
      cuerpo: { address: "Thames 1810", city: "Palermo, CABA", latitude: -34.575, longitude: -58.449, reason: "Ahí hay una casa" },
    },
  ]);
});

test("409 al validar: sigue abierto el MISMO local, con lo nuevo, aunque la cola lo mande al final", async ({ page }) => {
  const servidor = await preparar(page);
  await page.goto("/admin/locales");
  await expect(abierto(page)).toContainText("Conde 1002");

  // El comercio lo mudó mientras se miraba: la cola lo ordena último.
  servidor.mudar("a", "Conde 1500");
  servidor.proximaEscritura = json({ detail: "El comercio cambió el lugar mientras revisabas. Miralo de nuevo." }, 409);
  await abierto(page).getByRole("button", { name: "Validar" }).click();

  await expect(page.getByText(CAMBIO)).toBeVisible();
  await expect(abierto(page)).toContainText("La Esquina · Colegiales");
  await expect(abierto(page)).toContainText("Conde 1500");
  await expect(page.getByTestId("local-cerrado")).toContainText("Thames 1810");

  // El aviso es de ese local: al abrir otro renglón se va. (Los renglones
  // comparten la guarda de los toques: se espera a que la pantalla se asiente.)
  const validar = abierto(page).getByRole("button", { name: "Validar" });
  await expect(validar).toBeEnabled();
  await page.getByRole("button", { name: /Thames 1810/ }).click();
  await expect(abierto(page)).toContainText("La Esquina · Palermo");
  await expect(page.getByText(CAMBIO)).toHaveCount(0);
  await expect(validar).toBeEnabled();
  await page.getByRole("button", { name: /Conde 1500/ }).click();
  await expect(abierto(page)).toContainText("La Esquina · Colegiales");

  // Lo que se valida después es lo que quedó a la vista.
  await expect(abierto(page).getByRole("button", { name: "Validar" })).toBeEnabled();
  await abierto(page).getByRole("button", { name: "Validar" }).click();
  await expect(abierto(page)).toContainText("La Esquina · Palermo");
  expect(servidor.mandado.map((m) => [m.ruta, (m.cuerpo as { address: string }).address])).toEqual([
    ["/admin/locations/a/validate", "Conde 1002"],
    ["/admin/locations/a/validate", "Conde 1500"],
  ]);
});

test("una recarga que llega tarde no cambia la tarjeta por otra: avisa y frena los botones", async ({ page }) => {
  const servidor = await preparar(page, tres());
  await page.goto("/admin/locales");
  await expect(abierto(page)).toContainText("Conde 1002");

  // Valida el primero y queda abierto el segundo. Mientras la cola vuelve
  // (tarda más que la guarda de los toques), el comercio muda el segundo.
  servidor.demoraDeLaCola = 1600;
  await abierto(page).getByRole("button", { name: "Validar" }).click();
  await expect(abierto(page)).toContainText("Thames 1810");
  servidor.mudar("b", "Thames 1900");

  await expect(page.getByText(CAMBIO)).toBeVisible();
  await expect(abierto(page).getByRole("button", { name: "Validar" })).toBeDisabled();
  await expect(abierto(page)).toContainText("La Esquina · Palermo");
  await expect(abierto(page)).toContainText("Thames 1900");
  await expect(abierto(page).getByRole("button", { name: "Validar" })).toBeEnabled();
  expect(servidor.mandado).toHaveLength(1);
});

test("un cambio chico (el pin corrido unos metros) también avisa y frena", async ({ page }) => {
  const servidor = await preparar(page, tres());
  await page.goto("/admin/locales");

  servidor.demoraDeLaCola = 1600;
  await abierto(page).getByRole("button", { name: "Validar" }).click();
  await expect(abierto(page)).toContainText("Thames 1810");
  // Unos 10 metros: para el dominio es el mismo lugar, pero no es lo que se vio.
  servidor.cola = servidor.cola.map((l) => (l.id === "b" ? { ...l, latitude: l.latitude + 0.0001 } : l));

  await expect(page.getByText(CAMBIO)).toBeVisible();
  await expect(abierto(page).getByRole("button", { name: "Validar" })).toBeDisabled();
  await expect(abierto(page)).toContainText("La Esquina · Palermo");
});

test("si el local abierto ya no espera, se abre otro avisando y con los botones frenados", async ({ page }) => {
  const servidor = await preparar(page, tres());
  await page.goto("/admin/locales");

  servidor.demoraDeLaCola = 1600;
  await abierto(page).getByRole("button", { name: "Validar" }).click();
  await expect(abierto(page)).toContainText("Thames 1810");
  // Otra persona del equipo decide el segundo mientras tanto.
  servidor.cola = servidor.cola.filter((l) => l.id !== "b");

  await expect(page.getByText(YA_NO_ESPERA)).toBeVisible();
  await expect(abierto(page).getByRole("button", { name: "Validar" })).toBeDisabled();
  await expect(abierto(page)).toContainText("La Esquina · Chacarita");
  expect(servidor.mandado).toHaveLength(1);
});

test("dos toques seguidos en «Validar» validan un solo local", async ({ page }) => {
  const servidor = await preparar(page, tres());
  await page.goto("/admin/locales");
  await expect(abierto(page)).toContainText("Conde 1002");

  await abierto(page).getByRole("button", { name: "Validar" }).dblclick();
  await expect(abierto(page)).toContainText("La Esquina · Palermo");
  await expect(abierto(page).getByRole("button", { name: "Validar" })).toBeEnabled();
  expect(servidor.mandado.map((m) => m.ruta)).toEqual(["/admin/locations/a/validate"]);
});

for (const caso of [
  { status: 409, detail: "El comercio cambió el lugar mientras revisabas. Miralo de nuevo.", queda: "Conde 1500", aviso: CAMBIO },
  { status: 404, detail: "Ese local ya no existe.", queda: "La Esquina · Palermo", aviso: YA_NO_ESPERA },
]) {
  test(`${caso.status} al rechazar: la hoja se cierra, se avisa y no se decide nada más`, async ({ page }) => {
    const servidor = await preparar(page);
    await page.goto("/admin/locales");
    await abierto(page).getByRole("button", { name: "Rechazar" }).click();
    const hoja = page.getByRole("dialog", { name: "¿Por qué no se valida?" });
    await hoja.getByRole("button", { name: "No encontramos el local en esa dirección" }).click();

    if (caso.status === 409) servidor.mudar("a", "Conde 1500");
    else servidor.cola = servidor.cola.filter((l) => l.id !== "a");
    servidor.proximaEscritura = json({ detail: caso.detail }, caso.status);
    await hoja.getByRole("button", { name: "Rechazar local" }).dblclick();

    await expect(hoja).toBeHidden();
    await expect(page.getByText(caso.aviso)).toBeVisible();
    await expect(abierto(page)).toContainText(caso.queda);
    expect(servidor.mandado.map((m) => m.ruta)).toEqual(["/admin/locations/a/reject"]);
  });
}

test("el menú muestra cuántos esperan; con un servidor de antes no se rompe nada", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await preparar(page);
  await page.goto("/admin/locales");
  const menu = page.getByRole("navigation", { name: "Secciones del panel" });
  await expect(menu.getByRole("link", { name: "Locales 2" })).toBeVisible();

  await page.route("**/api/v1/admin/locations/pending/summary", (r) => r.fulfill(json({ detail: "Not Found" }, 404)));
  await page.reload();
  await expect(menu.getByRole("link", { name: "Locales", exact: true })).toBeVisible();
});

// --- Los que esperan la constancia ---

const unoYDos = () => [
  pendiente("a", "Colegiales", "Conde 1002"),
  pendiente("w1", "Palermo", "Thames 1810", { business_verified: false, company_name: "Bar Uno" }),
  pendiente("w2", "Chacarita", "Av. Corrientes 6271", { business_verified: false, company_name: "Bar Dos" }),
];
const filaDeEspera = (page: Page) => page.getByRole("button", { name: "Esperan la constancia · 2" });
const esperando = (page: Page) => page.getByTestId("local-esperando");

test("los que esperan la constancia van aparte, cerrados y sin «Validar»", async ({ page }) => {
  const { mandado } = await preparar(page, unoYDos());
  await page.goto("/admin/locales");

  await expect(page.getByText("1 local espera", { exact: true })).toBeVisible();
  await expect(page.getByText("2 esperan la constancia", { exact: true })).toBeVisible();
  await expect(abierto(page)).toContainText("La Esquina · Colegiales");
  await expect(page.getByTestId("local-cerrado")).toHaveCount(0);
  await expect(filaDeEspera(page)).toHaveAttribute("aria-expanded", "false");
  await expect(esperando(page)).toHaveCount(0);

  await filaDeEspera(page).click();
  await expect(filaDeEspera(page)).toHaveAttribute("aria-expanded", "true");
  await expect(esperando(page)).toHaveCount(2);
  const uno = esperando(page).first();
  await expect(uno).toContainText("Bar Uno · Palermo");
  await expect(uno).toContainText("Thames 1810, Palermo, CABA");
  await expect(uno).toContainText("Negocio sin verificar");
  await expect(uno).toContainText("Espera desde el 30/12");
  await expect(uno.getByRole("link", { name: "Ver la ficha del comercio" })).toHaveAttribute("href", "/admin/personas/u-w1");
  await expect(uno.getByRole("button")).toHaveText(["Rechazar"]);
  // El único «Validar» es el del listo.
  await expect(page.getByRole("button", { name: "Validar", exact: true })).toHaveCount(1);

  await uno.getByRole("button", { name: "Rechazar" }).click();
  const hoja = page.getByRole("dialog", { name: "¿Por qué no se valida?" });
  await hoja.getByRole("button", { name: "La dirección está incompleta" }).click();
  await hoja.getByRole("button", { name: "Rechazar local" }).click();
  await expect(hoja).toBeHidden();
  await expect(page.getByRole("button", { name: "Esperan la constancia · 1" })).toBeVisible();
  await expect(abierto(page)).toContainText("La Esquina · Colegiales");
  await expect(page.getByText("1 local espera", { exact: true })).toBeVisible();
  expect(mandado.map((m) => m.ruta)).toEqual(["/admin/locations/w1/reject"]);
});

test("sólo con esperando: «Nada para validar» y ningún «Validar»", async ({ page }) => {
  await preparar(page, unoYDos().slice(1));
  await page.goto("/admin/locales");

  await expect(page.getByText("Nada para validar")).toBeVisible();
  await expect(page.getByText("2 esperan la constancia", { exact: true })).toBeVisible();
  await expect(abierto(page)).toHaveCount(0);
  await expect(page.getByText("No hay locales para validar")).toHaveCount(0);
  await filaDeEspera(page).click();
  await expect(page.getByRole("button", { name: "Validar", exact: true })).toHaveCount(0);
});

test("409 porque el negocio no está verificado: el motivo se lee junto a su botón", async ({ page }) => {
  const servidor = await preparar(page, tres());
  await page.goto("/admin/locales");
  await expect(abierto(page)).toContainText("Conde 1002");

  // La pantalla quedó vieja: ese negocio ya no figura verificado.
  servidor.cola = servidor.cola.map((l) => (l.id === "a" ? { ...l, business_verified: false } : l));
  const motivo = "Este negocio todavía no está verificado. Falta su constancia.";
  servidor.proximaEscritura = json({ detail: motivo }, 409);
  await abierto(page).getByRole("button", { name: "Validar" }).click();

  await expect(esperando(page)).toHaveCount(1);
  await expect(esperando(page).getByRole("alert")).toHaveText(motivo);
  await expect(page.getByText(motivo)).toHaveCount(1);
  await expect(abierto(page)).toContainText("La Esquina · Palermo");
  await expect(page.getByText(YA_NO_ESPERA)).toHaveCount(0);
});

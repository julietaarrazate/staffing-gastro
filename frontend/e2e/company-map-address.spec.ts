import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * Alta de ubicación desde el mapa (ADR-0006): un employer sin perfil todavía
 * busca la dirección de su local con el geocoder (mockeado — nunca se pega a
 * Nominatim real en CI), elige un resultado, el mapa centra ahí con un pin
 * arrastrable, y el submit manda `address/city/latitude/longitude` con la
 * posición final del pin (fuente de verdad tras el drag).
 *
 * Desde el 2026-12-28 se busca al tocar «Buscar» (o la tecla del teclado),
 * nunca mientras se escribe; salen hasta tres direcciones cortas, la calle con
 * su altura arriba y el barrio abajo, y por ahora sólo de Capital.
 * Capturas sólo a pedido (CAPTURAS_DIR).
 */
const CABA = { state: "Ciudad Autónoma de Buenos Aires", "ISO3166-2-lvl4": "AR-C" };

const CORRIENTES = {
  display_name: "1234, Avenida Corrientes, San Nicolás, Comuna 1, Buenos Aires, C1043, Argentina",
  lat: "-34.6045",
  lon: "-58.3872",
  address: {
    road: "Avenida Corrientes",
    house_number: "1234",
    suburb: "San Nicolás",
    city_district: "Comuna 1",
    city: "Buenos Aires",
    ...CABA,
  },
};

// Sólo lo que se ve, con el buscador arriba: en una captura de la página
// entera la barra de abajo queda pegada justo encima de la lista.
const captura = async (page: Page, nombre: string) => {
  if (!process.env.CAPTURAS_DIR) return;
  await page.getByText("Ubicación del comercio").evaluate((el) => el.scrollIntoView({ block: "start" }));
  await page.mouse.wheel(0, -90);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${process.env.CAPTURAS_DIR}/${nombre}.png` });
};

/** Un comercio sin perfil todavía, en «Editar perfil», y el geocoder simulado.
 *  Devuelve los pedidos que le llegaron al geocoder. */
async function conBuscador(page: Page, respuesta: unknown[] | "caido" = [CORRIENTES]) {
  const pedidos: URL[] = [];
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);

  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "user-2",
        email: "demo.palermo@staffya.com",
        full_name: "Comercio Demo",
        role: "employer",
        status: "activo",
        is_active: true,
        is_verified: true,
      }),
    })
  );

  // Todavía no tiene perfil de comercio: el form arranca vacío ("Crear perfil").
  await page.route("**/api/v1/companies/me/profile", (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ detail: "Perfil de comercio no encontrado" }),
      });
    }
    return route.continue();
  });

  // Geocoder mockeado (Nominatim) — nunca se pega a la red real en CI. El
  // fetch es cross-origin (localhost:3100 -> nominatim.openstreetmap.org):
  // sin `Access-Control-Allow-Origin` el propio browser bloquea la respuesta
  // mockeada como si fuera un error de CORS, aunque Nominatim real sí lo manda.
  await page.route(/nominatim\.openstreetmap\.org\/search/, (route) => {
    pedidos.push(new URL(route.request().url()));
    if (respuesta === "caido") return route.abort();
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify(respuesta),
    });
  });

  await page.goto("/profile/edit");
  await expect(page.getByText("Nombre del comercio")).toBeVisible();
  return pedidos;
}

const campo = (page: Page) => page.getByPlaceholder("Buscá la dirección de tu local");
const botonBuscar = (page: Page) => page.getByRole("button", { name: "Buscar", exact: true });
const lista = (page: Page) => page.getByRole("list", { name: "Direcciones encontradas" });

test("un employer da de alta su local: escribe la dirección, toca «Buscar» y la elige", async ({ page }) => {
  await conBuscador(page);

  await campo(page).fill("Av. Corrientes 1234");
  await botonBuscar(page).click();

  // La calle con su altura arriba y el barrio abajo.
  const resultado = lista(page).getByRole("button", { name: /Avenida Corrientes 1234/ });
  await expect(resultado).toBeVisible();
  await expect(resultado).toContainText("San Nicolás, CABA");
  await captura(page, "buscador-resultados-light-390");

  await resultado.click();

  // Al elegir el resultado, el pin queda puesto y los campos de dirección se
  // completan con lo que devolvió el geocoder: la calle con su altura, y el
  // barrio como lo guarda el resto de la app.
  await expect(page.locator(".maplibregl-marker")).toBeVisible();
  await expect(page.getByPlaceholder("Calle y altura")).toHaveValue("Avenida Corrientes 1234");
  await expect(page.getByPlaceholder("Ej: Palermo, CABA")).toHaveValue("San Nicolás, CABA");

  // Arrastra el pin: la posición final queda como fuente de verdad de lat/lng.
  const marker = page.locator(".maplibregl-marker");
  const box = await marker.boundingBox();
  if (!box) throw new Error("No se encontró el pin en el mapa");
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 40, startY - 30, { steps: 8 });
  await page.mouse.up();

  // Completa el nombre (obligatorio) y confirma el alta.
  await page.getByRole("textbox").first().fill("Bar Demo Corrientes");

  let postedBody: Record<string, unknown> | null = null;
  await page.route("**/api/v1/companies/me/profile", (route) => {
    if (route.request().method() === "POST") {
      postedBody = route.request().postDataJSON();
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          id: "company-1",
          user_id: "user-2",
          name: "Bar Demo Corrientes",
          logo_url: null,
          category: null,
          description: null,
          address: "Avenida Corrientes 1234",
          city: "San Nicolás, CABA",
          latitude: -34.6042,
          longitude: -58.3867,
          capacity: null,
          opening_hours: null,
          rating: 0,
          events_published: 0,
          on_time_payment_rate: 0,
        }),
      });
    }
    return route.continue();
  });

  const saveResponse = page.waitForResponse(
    (res) => res.url().includes("/api/v1/companies/me/profile") && res.request().method() === "POST"
  );
  await page.getByRole("button", { name: "Crear perfil" }).click();
  await saveResponse;

  expect(postedBody).not.toBeNull();
  const body = postedBody as unknown as {
    address: string | null;
    city: string | null;
    latitude: number | null;
    longitude: number | null;
  };
  expect(body.address).toBe("Avenida Corrientes 1234");
  expect(body.city).toBe("San Nicolás, CABA");
  expect(typeof body.latitude).toBe("number");
  expect(typeof body.longitude).toBe("number");
  await expect(page.getByText("Perfil guardado")).toBeVisible();
});

/**
 * Fallback (ADR-0006): si el geocoder no responde, no se rompe el alta — se
 * ofrece volver al selector manual (`LocationPicker`, provincia/localidad).
 */
test("si el geocoder falla, el employer puede pasar al selector manual", async ({ page }) => {
  await conBuscador(page, "caido");

  await campo(page).fill("Av. Corrientes 1234");
  await botonBuscar(page).click();
  await expect(page.getByText("No pudimos conectarnos al buscador de direcciones.")).toBeVisible();

  await page.getByRole("button", { name: "Usar selector manual" }).click();

  // El selector manual (provincia/localidad) queda visible como alternativa.
  await expect(page.locator("select").first()).toBeVisible();
});

/**
 * La regla del servicio gratuito: no sugerir mientras se escribe. Antes salía
 * un pedido a cada pausa; si nos cortaban, nadie encontraba su dirección.
 */
test("escribir no busca: sale un pedido por búsqueda, con el botón o con la tecla del teclado", async ({ page }) => {
  const pedidos = await conBuscador(page);
  let guardados = 0;
  await page.route("**/api/v1/companies/me/profile", (route) => {
    if (route.request().method() === "GET") return route.fallback();
    guardados += 1;
    return route.fulfill({ status: 201, contentType: "application/json", body: "{}" });
  });

  // Con dos letras no hay qué buscar.
  await campo(page).pressSequentially("Av");
  await expect(botonBuscar(page)).toBeDisabled();

  // Escribe la dirección entera y espera: no sale nada ni aparece una lista.
  await campo(page).pressSequentially(". Corrientes 12", { delay: 30 });
  await page.waitForTimeout(1500);
  expect(pedidos).toHaveLength(0);
  await expect(lista(page)).toHaveCount(0);
  // El teclado del teléfono ofrece «Buscar».
  await expect(campo(page)).toHaveAttribute("enterkeyhint", "search");

  await botonBuscar(page).click();
  await expect(lista(page).getByRole("button")).toHaveCount(1);
  expect(pedidos).toHaveLength(1);
  // Sólo Capital: el pedido va acotado al rectángulo de la ciudad.
  expect(pedidos[0].searchParams.get("q")).toBe("Av. Corrientes 12");
  expect(pedidos[0].searchParams.get("bounded")).toBe("1");
  expect(pedidos[0].searchParams.get("viewbox")).toBeTruthy();

  // Seguir escribiendo saca la lista (era de otro texto) y no busca solo.
  await campo(page).press("End");
  await campo(page).pressSequentially("34");
  await expect(lista(page)).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect(pedidos).toHaveLength(1);

  // La tecla del teclado busca… y no guarda el perfil, que es el formulario
  // donde vive el buscador.
  await campo(page).press("Enter");
  await expect(lista(page).getByRole("button")).toHaveCount(1);
  expect(pedidos).toHaveLength(2);
  expect(pedidos[1].searchParams.get("q")).toBe("Av. Corrientes 1234");
  expect(guardados).toBe(0);
});

test("elegir un resultado cierra la lista y no busca de nuevo", async ({ page }) => {
  const pedidos = await conBuscador(page);

  await campo(page).fill("Av. Corrientes 1234");
  await botonBuscar(page).click();
  const resultado = lista(page).getByRole("button", { name: /Avenida Corrientes 1234/ });
  await resultado.click();
  await expect(lista(page)).toHaveCount(0);
  await expect(campo(page)).toHaveValue("Avenida Corrientes 1234");

  // Más que la espera entre pedidos del buscador (1100 ms): si el texto que
  // completa la selección disparara una búsqueda, ya habría salido.
  await page.waitForTimeout(2000);
  await expect(lista(page)).toHaveCount(0);
  expect(pedidos).toHaveLength(1);
});

test("ofrece sólo direcciones de Capital, sin repetir, y como mucho tres", async ({ page }) => {
  const tramo = (lat: string, suburb: string, over: Record<string, unknown> = {}) => ({
    display_name: `Thames, ${suburb}, Buenos Aires, Argentina`,
    lat,
    lon: "-58.43",
    address: { road: "Thames", suburb, city: "Buenos Aires", ...CABA, ...over },
  });
  await conBuscador(page, [
    tramo("-34.58", "Palermo"),
    // El mismo tramo partido en dos: una sola vez.
    tramo("-34.59", "Palermo"),
    // Entra en el rectángulo del pedido, pero es provincia.
    tramo("-34.52", "Olivos", { state: "Buenos Aires", "ISO3166-2-lvl4": "AR-B" }),
    tramo("-34.60", "Villa Crespo"),
    // Sin barrio reconocible: la comuna.
    tramo("-34.61", "Barrio sin nombre", { city_district: "Comuna 15" }),
    tramo("-34.62", "Almagro"),
  ]);

  await campo(page).fill("Thames");
  await botonBuscar(page).click();

  const opciones = lista(page).getByRole("button");
  await expect(opciones).toHaveCount(3);
  await expect(opciones.nth(0)).toContainText("Palermo, CABA");
  await expect(opciones.nth(1)).toContainText("Villa Crespo, CABA");
  await expect(opciones.nth(2)).toContainText("Comuna 15, CABA");
  await expect(lista(page)).not.toContainText("Olivos");
});

for (const tema of ["light", "dark"] as const) {
  test(`si no la encuentra, lo dice y ofrece otra salida (${tema})`, async ({ page }) => {
    await setTheme(page, tema);
    await conBuscador(page, []);

    // Antes de buscar: cómo se usa, y que por ahora es Capital.
    await expect(page.getByText("Por ahora busca direcciones de Capital.")).toBeVisible();
    await captura(page, `buscador-vacio-${tema}-390`);

    await campo(page).fill("Calle que no existe 9999");
    await botonBuscar(page).click();

    await expect(page.getByRole("status").filter({ hasText: "No la encontramos." })).toBeVisible();
    await expect(page.getByText("usá tu ubicación actual o cargala a mano")).toBeVisible();
    await expect(page.getByRole("button", { name: "Usar mi ubicación actual" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Cargala a mano/ })).toBeVisible();
    await captura(page, `buscador-no-encontrada-${tema}-390`);
  });
}

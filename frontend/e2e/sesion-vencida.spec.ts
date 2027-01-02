import { test, expect, type Page } from "@playwright/test";
import { deContrato, opcionesDeContrato } from "./contrato";
import { blockExternalHosts, enDias, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";
import { alUltimoPaso, armar, elegirBarrio, renglones } from "./evento-pasos";
import { hastaPublicarTurno, mockLocales } from "./turno-pasos";

/**
 * G7 de la salida a beta (U112, U096, U114): la app siempre sabe si hay
 * sesión.
 *
 * - Con la sesión vencida, una pantalla protegida mostraba «No autorizado» y
 *   se quedaba ahí. Ahora lleva al ingreso, que dice por qué, y al ingresar
 *   vuelve a donde estaba la persona.
 * - Con el servidor dormido al abrir la app, la cabecera caía a la de
 *   visitante («Ingresar», «Crear cuenta») con la sesión intacta. Ahora dice
 *   «Reconectando…» y se recupera sola.
 */

// Sesión y respuestas de ingreso reales del backend (e2e/contrato).
const EMPLOYER = deContrato("auth_me_employer");

const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});
const NO_AUTORIZADO = opcionesDeContrato("error_401_token_invalido");

async function base(page: Page) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  // Lo que no se mockea abajo responde vacío: ningún pedido sale a internet.
  await page.route("**/api/v1/**", (route) => route.fulfill(json([])));
}

test("sesión vencida: lleva al ingreso con el motivo y, al ingresar, vuelve a la pantalla", async ({
  page,
}) => {
  await base(page);
  let sessionAlive = false;
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill(sessionAlive ? json(EMPLOYER) : NO_AUTORIZADO)
  );
  await page.route("**/api/v1/auth/refresh", (route) => route.fulfill(NO_AUTORIZADO));
  await page.route("**/api/v1/shifts/me**", (route) =>
    route.fulfill(sessionAlive ? json([]) : NO_AUTORIZADO)
  );
  await page.route("**/api/v1/auth/login", (route) => {
    sessionAlive = true;
    return route.fulfill(opcionesDeContrato("login"));
  });

  await page.goto("/shifts?familia=buscando");

  await expect(page).toHaveURL(/\/login\?motivo=vencida&next=%2Fshifts%3Ffamilia%3Dbuscando$/);
  await expect(page.getByRole("status").filter({ hasText: "Tu sesión venció" })).toBeVisible();
  await expect(page.getByText("No autorizado")).toHaveCount(0);
  // Lo dice una sola vez: el ingreso, no además un aviso flotante.
  await expect(page.getByText(/Tu sesión venció/)).toHaveCount(1);

  await page.getByLabel("Email").fill(EMPLOYER.email);
  await page.getByRole("textbox", { name: "Contraseña" }).fill("una-clave-cualquiera");
  // Se espera la llegada desde antes del toque: el Panel usa `?familia=` y
  // enseguida lo saca de la dirección (#722).
  const vuelta = page.waitForURL(/\/shifts\?familia=buscando$/);
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await vuelta;
});

test("sesión vencida con «Publicar» a medio hacer: al volver a entrar con la misma cuenta el borrador sigue", async ({
  page,
}) => {
  const CLAVE = "staffya:borrador:publicar-turno";
  await base(page);
  // Se deja el borrador una sola vez (una recarga no lo vuelve a poner).
  await page.addInitScript(
    ([clave, owner]) => {
      if (sessionStorage.getItem("_sembrado")) return;
      sessionStorage.setItem("_sembrado", "1");
      sessionStorage.setItem(clave, JSON.stringify({ owner, titulo: "a medias" }));
    },
    [CLAVE, EMPLOYER.id]
  );
  let sessionAlive = false;
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill(sessionAlive ? json(EMPLOYER) : NO_AUTORIZADO)
  );
  await page.route("**/api/v1/auth/refresh", (route) => route.fulfill(NO_AUTORIZADO));
  await page.route("**/api/v1/shifts/me**", (route) =>
    route.fulfill(sessionAlive ? json([]) : NO_AUTORIZADO)
  );
  await page.route("**/api/v1/auth/login", (route) => {
    sessionAlive = true;
    return route.fulfill(opcionesDeContrato("login"));
  });

  await page.goto("/shifts?familia=buscando");
  await expect(page).toHaveURL(/\/login\?motivo=vencida/);
  // Vencida la sesión, el borrador de la cuenta sigue en la pestaña.
  expect(await page.evaluate((k) => sessionStorage.getItem(k), CLAVE)).not.toBeNull();

  await page.getByLabel("Email").fill(EMPLOYER.email);
  await page.getByRole("textbox", { name: "Contraseña" }).fill("una-clave-cualquiera");
  // Se espera la llegada a la pantalla con su `next` desde antes del toque: el
  // Panel usa `?familia=` para llevar al grupo y enseguida lo saca de la
  // dirección (#722), así que mirar la URL después llegaba tarde a veces.
  const vuelta = page.waitForURL(/\/shifts\?familia=buscando$/);
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await vuelta;

  expect(await page.evaluate((k) => sessionStorage.getItem(k), CLAVE)).not.toBeNull();
});

test("un `next` que no es una ruta de la app se ignora", async ({ page }) => {
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/**", (route) => route.fulfill(json([])));
  await page.route("**/api/v1/auth/login", (route) =>
    route.fulfill(opcionesDeContrato("login"))
  );
  await page.route("**/api/v1/auth/me", (route) => route.fulfill(json(EMPLOYER)));

  await page.goto("/login?motivo=vencida&next=%2F%2Fexample.com%2Frobo");
  await page.getByLabel("Email").fill(EMPLOYER.email);
  await page.getByRole("textbox", { name: "Contraseña" }).fill("una-clave-cualquiera");
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();

  // Sigue a la home del rol, adentro de la app.
  await expect(page).toHaveURL(/localhost:\d+\/shifts$/);
});

test("el ingreso sólo muestra avisos de su lista, no el texto que venga en la dirección", async ({
  page,
}) => {
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (route) => route.fulfill(json([])));

  await page.goto("/login?message=Tu%20cuenta%20fue%20bloqueada%2C%20llam%C3%A1%20al%200800");
  await expect(page.getByRole("heading", { name: "Ingresar" })).toBeVisible();
  await expect(page.getByText(/fue bloqueada/)).toHaveCount(0);

  await page.goto("/login?aviso=cualquier-cosa");
  await expect(page.getByRole("heading", { name: "Ingresar" })).toBeVisible();
  await expect(page.getByText(/cualquier-cosa/)).toHaveCount(0);

  await page.goto("/login?aviso=clave-actualizada");
  await expect(page.getByText("Contraseña actualizada. Ingresá con tu nueva contraseña.")).toBeVisible();
});

test("servidor dormido al abrir: «Reconectando…», sin cabecera de visitante, y se recupera sola", async ({
  page,
}) => {
  await base(page);
  let awake = false;
  await page.route("**/api/v1/auth/me", (route) =>
    awake ? route.fulfill(json(EMPLOYER)) : route.abort("connectionrefused")
  );
  await page.route("**/api/v1/shifts/me**", (route) =>
    awake ? route.fulfill(json([])) : route.abort("connectionrefused")
  );

  await page.goto("/shifts");

  const header = page.getByRole("banner");
  await expect(header.getByRole("status")).toHaveText("Reconectando…");
  await expect(header.getByRole("link", { name: "Ingresar" })).toHaveCount(0);
  await expect(header.getByRole("link", { name: "Crear cuenta" })).toHaveCount(0);
  // Nadie la mandó al ingreso: la sesión sigue guardada.
  await expect(page).toHaveURL(/\/shifts$/);
  await expect(page.getByText("Error al cargar tus turnos")).toBeVisible();

  awake = true;

  // El primer reintento es a los 2 segundos.
  await expect(header.getByRole("status")).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByRole("navigation").getByRole("link", { name: "Panel" })).toBeVisible();
  // Y el panel se vuelve a pedir solo, sin tocar «Reintentar».
  await expect(page.getByText("Error al cargar tus turnos")).toHaveCount(0, { timeout: 10_000 });
  await expect(page).toHaveURL(/\/shifts$/);
});

/** La sesión vence al tocar «Publicar» (el servidor contesta 401) y después
 *  entra `quien`. */
async function venceAlPublicar(page: Page, quien: () => unknown) {
  await base(page);
  let viva = true;
  let ingreso = false;
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(viva ? json(ingreso ? quien() : EMPLOYER) : NO_AUTORIZADO));
  await page.route("**/api/v1/auth/refresh", (r) => r.fulfill(NO_AUTORIZADO));
  await page.route(/\/api\/v1\/shifts(\/events)?$/, (r) => {
    if (r.request().method() !== "POST") return r.fallback();
    viva = false;
    return r.fulfill(NO_AUTORIZADO);
  });
  await page.route("**/api/v1/auth/login", (r) => {
    viva = true;
    ingreso = true;
    return r.fulfill(opcionesDeContrato("login"));
  });
}

async function volverAEntrar(page: Page) {
  await expect(page).toHaveURL(/\/login\?motivo=vencida/);
  await page.getByLabel("Email").fill(EMPLOYER.email);
  await page.getByRole("textbox", { name: "Contraseña" }).fill("una-clave-cualquiera");
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await expect(page).toHaveURL(/localhost:\d+\/shifts/);
  // Con otra cuenta la app va a su inicio: se espera a que termine de llegar.
  await page.waitForLoadState("networkidle");
}

for (const [quien, otra] of [["la misma cuenta lo encuentra", false], ["otra cuenta no lo ve", true]] as const) {
  const cuenta = () => (otra ? { ...EMPLOYER, id: "otra-cuenta", email: "otro@oido.test" } : EMPLOYER);

  test(`sesión vencida publicando un evento: ${quien}`, async ({ page }) => {
    await venceAlPublicar(page, cuenta);
    await page.goto("/shifts/new-event");
    await armar(page);
    await elegirBarrio(page, "Palermo");
    await alUltimoPaso(page);
    await page.getByRole("button", { name: "Publicar evento" }).click();
    await volverAEntrar(page);
    if (otra) {
      // La app se vuelve a cargar al entrar otra cuenta: se reintenta hasta que
      // la pantalla quede quieta. Lo que no debe verse se mira en cada intento,
      // y verlo una sola vez alcanza para fallar: eso no se reintenta.
      let visto = 0;
      const delBorrador = renglones(page).or(page.getByLabel("Nombre del evento"));
      await expect(async () => {
        await page.goto("/shifts/new-event?paso=2");
        await page.evaluate(() => {
          (window as unknown as { marca?: boolean }).marca = true;
        });
        // Un segundo mirando: si aparece algo del borrador, quedó visto.
        await delBorrador
          .first()
          .waitFor({ state: "visible", timeout: 1000 })
          .then(
            () => {
              visto += 1;
            },
            () => {},
          );
        if (visto > 0) return;
        await expect(page.getByRole("button", { name: "Seguir" })).toBeVisible({ timeout: 2000 });
        // La pantalla saca el `?paso=` recién cuando ya buscó el borrador de esta
        // cuenta y no encontró nada: hasta ahí no se da por mirado.
        await expect(page).toHaveURL(/\/shifts\/new-event$/, { timeout: 2000 });
        if (await delBorrador.count()) visto += 1;
        // Si la app se recargó en el medio, lo mirado no fue esta pantalla: otra vuelta.
        expect(await page.evaluate(() => (window as unknown as { marca?: boolean }).marca)).toBe(true);
      }).toPass();
      expect(visto, "otra cuenta vio el borrador del evento").toBe(0);
    } else {
      await page.goto("/shifts/new-event?paso=2");
    }
    if (!otra) {
      await expect(page.getByLabel("Nombre del evento")).toHaveValue("Boda Martínez");
      // Fue un «no» del servidor: no queda en duda.
      await expect(page.getByTestId("sin-respuesta")).toHaveCount(0);
    }
  });

  test(`sesión vencida publicando un turno: ${quien}`, async ({ page }) => {
    await venceAlPublicar(page, cuenta);
    await mockLocales(page);
    await page.goto("/shifts/new");
    await hastaPublicarTurno(page, { inicio: enDias(3, "20:00"), fin: enDias(3, "23:30"), pago: "48000" });
    await page.getByRole("button", { name: "Publicar turno" }).click();
    await volverAEntrar(page);
    // Lo del turno que quedó cargado (pago, día, horario y «Publicar turno»),
    // sólo dentro de la pantalla de publicar: si la app está yendo al inicio, la
    // portada tiene sus propios importes de ejemplo.
    const delBorrador = page
      .getByTestId("tu-turno")
      .getByText("$48.000")
      .or(page.locator("#turno-pago").getByText("$48.000"))
      .or(page.locator("#turno-dia button[aria-expanded]"))
      .or(page.locator("#turno-horario").getByText("23:30"))
      .or(page.locator("[data-pie]").getByRole("button", { name: "Publicar turno" }));
    if (otra) {
      // Como en el evento: la app se vuelve a cargar al entrar otra cuenta.
      // Se reintenta hasta que la pantalla quede quieta; lo que no debe verse
      // se mira en cada intento y verlo una vez alcanza para fallar.
      let visto = 0;
      await expect(async () => {
        await page.goto("/shifts/new?paso=1");
        await page.evaluate(() => {
          (window as unknown as { marca?: boolean }).marca = true;
        });
        await delBorrador
          .first()
          .waitFor({ state: "visible", timeout: 1000 })
          .then(
            () => {
              visto += 1;
            },
            () => {},
          );
        if (visto > 0) return;
        await expect(page.locator("#turno-puesto")).toContainText("Elegí el puesto", { timeout: 2000 });
        // El `?paso=` se va recién cuando ya buscó el borrador de esta cuenta.
        await expect(page).toHaveURL(/\/shifts\/new$/, { timeout: 2000 });
        if (await delBorrador.count()) visto += 1;
        expect(await page.evaluate(() => (window as unknown as { marca?: boolean }).marca)).toBe(true);
      }).toPass();
      expect(visto, "otra cuenta vio el borrador del turno").toBe(0);
    } else {
      await page.goto("/shifts/new?paso=1");
      await expect(page.getByRole("button", { name: "Publicar turno" })).toBeVisible();
      await expect(page.locator("main, body").getByText("$48.000").first()).toBeAttached();
      // Lo que a la otra cuenta no se le puede mostrar, acá sí está.
      await expect(delBorrador.first()).toBeVisible();
    }
  });
}

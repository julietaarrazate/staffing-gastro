import { test, expect, type Page } from "@playwright/test";
import { opcionesDeContrato } from "./contrato";
import { blockExternalHosts, mockEmptyNotifications, skipSplash } from "./mocks";

/**
 * G16 de la salida a beta (U062): quien llega por un link y tiene que
 * ingresar o registrarse vuelve a donde iba. `next` viaja por `/login`,
 * `/register`, `/bienvenida` y los links entre ellos, y se valida con
 * `lib/safe-next.ts` en cada lugar donde se usa para navegar.
 *
 * `/turno/[id]` lo arma el servidor (no se puede mockear con `page.route`),
 * así que acá se prueba el recorrido hasta llegar a esa dirección; el link de
 * «Postulate en Oído» con su `next` lo cubre `ShiftDetail.test.tsx`.
 */

const TURNO = "/turno/6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f";

const WORKER = {
  id: "user-7",
  email: "nueva@staffya.com",
  full_name: "Trabajadora Nueva",
  role: "worker",
  status: "activo",
  is_active: true,
  is_verified: true,
};

const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

/** Pedidos a /auth/login desde que se armó la pantalla (el alta ya trae la sesión). */
let logins = 0;

async function sinSesion(page: Page) {
  logins = 0;
  await skipSplash(page);
  await blockExternalHosts(page);
  // Catch-all primero: Playwright resuelve las rutas al revés (gana la última).
  await page.route("**/api/v1/**", (route) => route.fulfill(json([])));
  await mockEmptyNotifications(page);
  // El alta ABRE la sesión: la respuesta real de `/auth/register` (201).
  await page.route("**/api/v1/auth/register", (route) =>
    route.fulfill(
      opcionesDeContrato("registro", {
        user: { id: WORKER.id, email: WORKER.email, full_name: WORKER.full_name, role: "worker" },
      })
    )
  );
  await page.route("**/api/v1/auth/login", (route) => {
    logins += 1;
    return route.fulfill(
      opcionesDeContrato("login", {
        user: { id: WORKER.id, email: WORKER.email, full_name: WORKER.full_name, role: "worker" },
      })
    );
  });
  await page.route("**/api/v1/auth/me", (route) => route.fulfill(json(WORKER)));
  await page.route("**/api/v1/workers/me/profile", (route) =>
    route.request().method() === "POST"
      ? route.fulfill(json({ id: "p1" }, 201))
      : route.fulfill(json({ latitude: -34.6, longitude: -58.4, skills: ["mozo"], is_available: true }))
  );
  await page.route("**/api/v1/shifts/feed", (route) => route.fulfill(json([])));
  await page.route("**/api/v1/applications/mine*", (route) => route.fulfill(json([])));
}

async function completarAlta(page: Page) {
  await page.getByLabel("Nombre completo", { exact: true }).fill("Trabajadora Nueva");
  await page.getByLabel("Fecha de nacimiento").fill("1995-05-20");
  await page.getByLabel("Email", { exact: true }).fill("nueva@staffya.com");
  await page.getByLabel("Contraseña", { exact: true }).fill("unaClaveLarga1");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Crear cuenta" }).click();
}

test("registrarse desde un link de turno: alta, bienvenida y termina en el turno", async ({ page }) => {
  await sinSesion(page);

  await page.goto(`/register?rol=trabajador&next=${encodeURIComponent(TURNO)}`);
  await completarAlta(page);

  // La bienvenida lleva la vuelta en la dirección.
  await page.waitForURL(/\/bienvenida\?next=%2Fturno%2F6f1c2d3e/);
  await page.getByRole("button", { name: "Dejar para después" }).click();

  await page.waitForURL(`**${TURNO}`);
  // El alta ya trajo la sesión: no salió ningún pedido a /auth/login.
  expect(logins).toBe(0);
});

test("ingresar desde un link de turno vuelve al turno, y los links del ingreso llevan la vuelta", async ({
  page,
}) => {
  await sinSesion(page);

  await page.goto(`/login?next=${encodeURIComponent(TURNO)}`);
  const alta = page.getByRole("link", { name: "Creá una" });
  await expect(alta).toHaveAttribute("href", `/register?next=${encodeURIComponent(TURNO)}`);
  // Desde el 2026-11-21 el ingreso no lleva cabecera (el cielo trae el «oído»):
  // la vuelta viaja por los links del cuerpo.

  await page.getByLabel("Email").fill("nueva@staffya.com");
  await page.getByRole("textbox", { name: "Contraseña" }).fill("unaClaveLarga1");
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await page.waitForURL(`**${TURNO}`);
});

test("el alta devuelve al ingreso con la misma vuelta", async ({ page }) => {
  await sinSesion(page);

  await page.goto(`/register?next=${encodeURIComponent(TURNO)}`);
  await expect(page.getByRole("link", { name: "Ingresá", exact: true }).first()).toHaveAttribute(
    "href",
    `/login?next=${encodeURIComponent(TURNO)}`
  );
});

test("un `next` externo se ignora en el alta, en el ingreso y en la bienvenida", async ({ page }) => {
  await sinSesion(page);

  for (const malo of ["https://otro.sitio/robo", "//otro.sitio", "/\\otro.sitio", "javascript:alert(1)"]) {
    // Alta: ni el link al ingreso ni la bienvenida lo llevan.
    await page.goto(`/register?rol=trabajador&next=${encodeURIComponent(malo)}`);
    await expect(page.getByRole("link", { name: "Ingresá", exact: true }).first()).toHaveAttribute(
      "href",
      "/login"
    );
    await completarAlta(page);
    await page.waitForURL(/\/bienvenida$/);
    await page.getByRole("button", { name: "Dejar para después" }).click();
    await page.waitForURL("**/feed");
    expect(new URL(page.url()).hostname).toBe("localhost");
    expect(logins).toBe(0);
  }

  // Bienvenida con un `next` externo puesto a mano: va al feed igual.
  await page.goto(`/bienvenida?next=${encodeURIComponent("https://otro.sitio/robo")}`);
  await page.getByRole("button", { name: "Dejar para después" }).click();
  await page.waitForURL("**/feed");
  expect(new URL(page.url()).hostname).toBe("localhost");

  // Ingreso con un `next` externo: la home, no el otro sitio.
  await page.goto(`/login?next=${encodeURIComponent("//otro.sitio")}`);
  await expect(page.getByRole("link", { name: "Creá una" })).toHaveAttribute("href", "/register");
});

test("la cabecera sólo lleva la vuelta en /turno: en otras pantallas va sin `next`", async ({ page }) => {
  await sinSesion(page);

  for (const ruta of ["/terminos", "/privacidad", "/una-pagina-que-no-existe"]) {
    await page.goto(ruta);
    await expect(page.getByRole("link", { name: "Crear cuenta" }).first()).toHaveAttribute("href", "/register");
    await expect(page.getByRole("link", { name: "Ingresar", exact: true }).first()).toHaveAttribute("href", "/login");
  }
});

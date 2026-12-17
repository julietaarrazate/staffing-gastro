import { test, expect, type Page } from "@playwright/test";
import { opcionesDeContrato, respuesta } from "./contrato";
import { blockExternalHosts, mockEmptyNotifications, skipSplash } from "./mocks";

/**
 * El servidor saturado de altas o ingresos rechaza lo que excede su capacidad
 * con un 503 `server_busy` y `Retry-After: 5`. La pantalla dice qué pasó, deja
 * el botón deshabilitado durante esa espera y lo habilita sola; la app NO
 * reintenta: la persona vuelve a tocar el botón. Toda la API mockeada.
 */

const TEXTO = respuesta("servidor_ocupado").detail.message;

/** 503 real del contrato (`servidor_ocupado`) con el `Retry-After` que se agrega a mano. */
const ocupado = (retryAfter = "5") => ({
  ...opcionesDeContrato("servidor_ocupado"),
  headers: { "Retry-After": retryAfter },
});

const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

/** Alta real del contrato (`registro`, 201) con los datos de la persona. */
const ALTA = (rol: "worker" | "employer") =>
  opcionesDeContrato("registro", {
    user: { id: "user-5", email: "nueva@staffya.com", full_name: "Persona Nueva", role: rol },
  });

async function base(page: Page) {
  await skipSplash(page);
  await blockExternalHosts(page);
  // Catch-all primero: Playwright resuelve las rutas al revés (gana la última).
  await page.route("**/api/v1/**", (route) => route.fulfill(json({}, 404)));
  await mockEmptyNotifications(page);
}

test("alta: el 503 server_busy muestra el aviso, espera 5 s sin reintentar y se vuelve a habilitar", async ({
  page,
}) => {
  await base(page);
  let altas = 0;
  let logins = 0;
  await page.route("**/api/v1/auth/login", (route) => {
    logins += 1;
    return route.fulfill(json({}, 500));
  });
  await page.route("**/api/v1/auth/register", (route) => {
    altas += 1;
    // El primer intento rechaza; el que hace la persona después, entra.
    return altas === 1 ? route.fulfill(ocupado()) : route.fulfill(ALTA("worker"));
  });

  await page.goto("/register?rol=trabajador");
  await page.getByLabel("Nombre completo", { exact: true }).fill("Persona Nueva");
  await page.getByLabel("Fecha de nacimiento").fill("1995-05-20");
  await page.getByLabel("Email", { exact: true }).fill("nueva@staffya.com");
  await page.getByLabel("Contraseña", { exact: true }).fill("unaClaveLarga1");
  await page.getByRole("checkbox").check();
  const boton = page.getByRole("button", { name: "Crear cuenta" });
  await boton.click();

  // El texto exacto, anunciado como los demás errores de la pantalla (role=alert).
  await expect(page.getByRole("alert").filter({ hasText: TEXTO })).toHaveText(TEXTO);
  await expect(page.getByText(/Demasiados intentos|Esperá \d/)).toHaveCount(0);
  await expect(boton).toBeDisabled();

  // La app no reintenta sola.
  await page.waitForTimeout(2500);
  await expect(boton).toBeDisabled();
  expect(altas).toBe(1);

  // Pasada la espera, el botón vuelve solo (y el pedido sigue sin salir solo).
  await expect(boton).toBeEnabled({ timeout: 6000 });
  expect(altas).toBe(1);

  // La persona toca de nuevo: entra, sin pedir /auth/login.
  await boton.click();
  await page.waitForURL("**/bienvenida");
  expect(altas).toBe(2);
  expect(logins).toBe(0);
});

test("ingreso: el 503 server_busy muestra el aviso y deja el botón esperando", async ({ page }) => {
  await base(page);
  let logins = 0;
  await page.route("**/api/v1/auth/login", (route) => {
    logins += 1;
    return route.fulfill(ocupado("3"));
  });

  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("nueva@staffya.com");
  await page.getByLabel("Contraseña", { exact: true }).fill("unaClaveLarga1");
  const boton = page.getByRole("button", { name: "Ingresar", exact: true });
  await boton.click();

  await expect(page.locator("p[role=alert]")).toHaveText(TEXTO);
  await expect(boton).toBeDisabled();
  await page.waitForTimeout(1500);
  expect(logins).toBe(1);
  // Enter en un campo durante la espera tampoco manda otro pedido.
  await page.getByLabel("Email", { exact: true }).press("Enter");
  await page.waitForTimeout(500);
  expect(logins).toBe(1);
  await expect(boton).toBeEnabled({ timeout: 5000 });
  expect(logins).toBe(1);
});

test("restablecer contraseña: el 503 server_busy muestra el aviso y deja el botón esperando", async ({ page }) => {
  await base(page);
  let pedidos = 0;
  await page.route("**/api/v1/auth/reset-password", (route) => {
    pedidos += 1;
    return route.fulfill(ocupado("3"));
  });

  await page.goto("/restablecer?token=un-token");
  await page.getByLabel("Nueva contraseña", { exact: true }).fill("unaClaveLarga1");
  await page.getByLabel("Confirmá la nueva contraseña").fill("unaClaveLarga1");
  const boton = page.getByRole("button", { name: "Restablecer contraseña" });
  await boton.click();

  await expect(page.locator("p[role=alert]")).toHaveText(TEXTO);
  await expect(boton).toBeDisabled();
  await page.waitForTimeout(1500);
  expect(pedidos).toBe(1);
  await expect(boton).toBeEnabled({ timeout: 5000 });
  expect(pedidos).toBe(1);
});

test("un 503 sin código (Render arrancando) conserva su texto y no espera", async ({ page }) => {
  await base(page);
  await page.route("**/api/v1/auth/register", (route) =>
    route.fulfill({ status: 503, contentType: "text/html", headers: { "Retry-After": "5" }, body: "<html>" })
  );
  await page.goto("/register?rol=trabajador");
  await page.getByLabel("Nombre completo", { exact: true }).fill("Persona Nueva");
  await page.getByLabel("Fecha de nacimiento").fill("1995-05-20");
  await page.getByLabel("Email", { exact: true }).fill("nueva@staffya.com");
  await page.getByLabel("Contraseña", { exact: true }).fill("unaClaveLarga1");
  await page.getByRole("checkbox").check();
  const boton = page.getByRole("button", { name: "Crear cuenta" });
  await boton.click();
  await expect(page.locator("p[role=alert]")).toContainText("El servidor no está disponible en este momento");
  await expect(page.getByText(TEXTO)).toHaveCount(0);
  await expect(boton).toBeEnabled();
});

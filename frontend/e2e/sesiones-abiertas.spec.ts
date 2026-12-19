import { test, expect, type Page } from "@playwright/test";
import { deContrato } from "./contrato";
import {
  blockExternalHosts,
  conSesionEnCookie,
  injectSession,
  mockEmptyNotifications,
  skipSplash,
} from "./mocks";

/**
 * «Sesiones abiertas» en Ajustes (2026-12-19): la lista de dispositivos
 * donde la cuenta está abierta y «Cerrar las demás sesiones».
 *
 * - La lista dice cuál es este dispositivo y cuándo se usaron los demás.
 * - Cerrar las demás pide confirmación; al confirmar se le pide al servidor
 *   y la lista queda con lo que contesta.
 * - Con una sola sesión no hay nada que cerrar: el botón no aparece.
 */

const ADMIN = deContrato("auth_me_admin");

const haceHoras = (horas: number) => new Date(Date.now() - horas * 3_600_000).toISOString();

const ESTA = {
  id: "5a3c0c0e-0000-4000-8000-000000000001",
  device: "Chrome en Android",
  started_at: haceHoras(2),
  last_used_at: haceHoras(0),
  current: true,
};
const COMPU = {
  id: "5a3c0c0e-0000-4000-8000-000000000002",
  device: "Firefox en Windows",
  started_at: haceHoras(30),
  last_used_at: haceHoras(3),
  current: false,
};
const TABLET = {
  id: "5a3c0c0e-0000-4000-8000-000000000003",
  device: "Safari en iPad",
  started_at: haceHoras(200),
  last_used_at: haceHoras(49),
  current: false,
};

const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

async function abrirAjustes(page: Page, sesiones: unknown[]) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  // Lo que no se mockea abajo responde vacío: ningún pedido sale a internet.
  await page.route("**/api/v1/**", (route) => route.fulfill(json([])));
  await page.route("**/api/v1/auth/me", (route) => route.fulfill(json(ADMIN)));
  await page.route("**/api/v1/auth/sessions", (route) => route.fulfill(json({ sessions: sesiones })));
  await page.goto("/profile/settings");
  await expect(page.getByRole("heading", { level: 2, name: "Sesiones abiertas" })).toBeVisible();
}

const filas = (page: Page) => page.getByTestId("sesion-abierta");
const dialogo = (page: Page) => page.getByRole("dialog", { name: "Cerrar las demás sesiones" });

test("la lista dice cuál es este dispositivo y cuándo se usaron los demás", async ({ page }) => {
  await abrirAjustes(page, [ESTA, COMPU, TABLET]);

  await expect(filas(page)).toHaveCount(3);
  await expect(filas(page).nth(0)).toContainText("Chrome en Android");
  await expect(filas(page).nth(0)).toContainText("Este dispositivo");
  await expect(filas(page).nth(1)).toContainText("Firefox en Windows");
  await expect(filas(page).nth(1)).toContainText("Última actividad: hace 3 h");
  await expect(filas(page).nth(2)).toContainText("Última actividad: hace 2 días");
  await expect(page.getByText("Este dispositivo")).toHaveCount(1);
});

test("cerrar las demás: pregunta, le pide al servidor y deja sólo este dispositivo", async ({
  page,
}) => {
  await abrirAjustes(page, [ESTA, COMPU, TABLET]);
  const pedidos: { metodo: string; conSesion: boolean }[] = [];
  await page.route("**/api/v1/auth/sessions/revoke-others", (route) => {
    pedidos.push({
      metodo: route.request().method(),
      conSesion: conSesionEnCookie(route.request().headers()),
    });
    return route.fulfill(json({ closed: 2, sessions: [ESTA] }));
  });

  await page.getByRole("button", { name: "Cerrar las demás sesiones" }).click();
  const d = dialogo(page);
  await expect(d.getByText(/se va a cerrar en los otros 2 dispositivos/)).toBeVisible();
  await expect(d.getByText(/En este dispositivo seguís adentro/)).toBeVisible();

  // Volver no cierra nada.
  await d.getByRole("button", { name: "Volver" }).click();
  await expect(d).toBeHidden();
  expect(pedidos).toEqual([]);

  await page.getByRole("button", { name: "Cerrar las demás sesiones" }).click();
  await d.getByRole("button", { name: "Cerrar las demás" }).click();

  await expect(d).toBeHidden();
  await expect(page.getByText("Listo: se cerraron 2 sesiones.")).toBeVisible();
  await expect(filas(page)).toHaveCount(1);
  await expect(filas(page).first()).toContainText("Este dispositivo");
  await expect(page.getByRole("button", { name: "Cerrar las demás sesiones" })).toHaveCount(0);
  expect(pedidos).toEqual([{ metodo: "POST", conSesion: true }]);
  // Sigue en Ajustes, con la sesión de este dispositivo.
  await expect(page).toHaveURL(/\/profile\/settings$/);
});

test("con una sola sesión no hay nada que cerrar", async ({ page }) => {
  await abrirAjustes(page, [ESTA]);
  await expect(filas(page)).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Cerrar las demás sesiones" })).toHaveCount(0);
});

test("si el servidor no deja cerrar, el diálogo muestra lo que contesta", async ({ page }) => {
  await abrirAjustes(page, [ESTA, COMPU]);
  await page.route("**/api/v1/auth/sessions/revoke-others", (route) =>
    route.fulfill(json({ detail: "Demasiados intentos. Probá de nuevo más tarde." }, 429))
  );

  await page.getByRole("button", { name: "Cerrar las demás sesiones" }).click();
  const d = dialogo(page);
  await expect(d.getByText(/en el otro dispositivo/)).toBeVisible();
  await d.getByRole("button", { name: "Cerrar las demás" }).click();

  await expect(d.getByRole("alert")).toContainText("Demasiados intentos");
  await expect(filas(page)).toHaveCount(2);
});

test("si la lista no carga, lo dice y deja reintentar", async ({ page }) => {
  await abrirAjustes(page, [ESTA]);
  let caido = true;
  await page.route("**/api/v1/auth/sessions", (route) =>
    caido
      ? route.fulfill(json({ detail: "No pudimos traer tus sesiones." }, 500))
      : route.fulfill(json({ sessions: [ESTA, COMPU] }))
  );
  await page.reload();

  const reintentar = page.getByRole("button", { name: "Reintentar" });
  await expect(reintentar).toBeVisible();
  await expect(filas(page)).toHaveCount(0);
  caido = false;
  await reintentar.click();
  await expect(filas(page)).toHaveCount(2);
});

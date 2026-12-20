import { test, expect, type Page } from "@playwright/test";
import { deContrato, opcionesDeContrato, respuesta } from "./contrato";
import {
  blockExternalHosts,
  conSesionEnCookie,
  injectSession,
  mockEmptyNotifications,
  setTheme,
  skipSplash,
} from "./mocks";

/**
 * «Tus datos» en Ajustes (2026-12-19): descargar una copia de lo que la
 * cuenta cargó y eliminar la cuenta.
 *
 * - La descarga baja un archivo `.json` con lo que contesta el servidor.
 * - Eliminar abre un diálogo que explica qué se borra, qué queda sin el
 *   nombre y que no se deshace; pide la contraseña (o escribir ELIMINAR si
 *   la cuenta no tiene una). Lo que el servidor rechaza se muestra tal cual.
 * - Al terminar, la sesión se cierra y la app vuelve a la portada con un aviso.
 */

const WORKER = deContrato("auth_me_worker");
const EMPLOYER = deContrato("auth_me_employer");
const CON_TURNO = respuesta("baja_chequeo_con_turno").impedimento;

const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

async function abrirAjustes(page: Page, cuenta: typeof WORKER | typeof EMPLOYER = WORKER) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  // Lo que no se mockea abajo responde vacío: ningún pedido sale a internet.
  await page.route("**/api/v1/**", (route) => route.fulfill(json([])));
  await page.route("**/api/v1/auth/me", (route) => route.fulfill(json(cuenta)));
  await page.goto("/profile/settings");
  await expect(page.getByRole("heading", { level: 2, name: "Tus datos" })).toBeVisible();
}

const dialogo = (page: Page) => page.getByRole("dialog", { name: "¿Seguro que querés eliminar tu cuenta?" });

test("«Descargar mis datos» baja un archivo con lo que contesta el servidor", async ({ page }) => {
  await abrirAjustes(page);
  let conSesion = false;
  await page.route("**/api/v1/auth/me/export", (route) => {
    conSesion = conSesionEnCookie(route.request().headers());
    return route.fulfill(json({ version: 1, generado_el: "2026-12-19T12:00:00", cuenta: { email: WORKER.email } }));
  });

  const descarga = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar mis datos" }).click();
  const archivo = await descarga;

  expect(archivo.suggestedFilename()).toMatch(/^oido-mis-datos-\d{4}-\d{2}-\d{2}\.json$/);
  expect(conSesion).toBe(true);
  await expect(page.getByText("Listo: se descargó el archivo con tus datos.")).toBeVisible();
});

test("si ya se descargó tres veces hoy, dice lo que contesta el servidor", async ({ page }) => {
  await abrirAjustes(page);
  await page.route("**/api/v1/auth/me/export", (route) =>
    route.fulfill(json({ detail: "Demasiados intentos. Probá de nuevo más tarde." }, 429))
  );
  await page.getByRole("button", { name: "Descargar mis datos" }).click();
  await expect(page.getByText(/Demasiados intentos/)).toBeVisible();
});

test("eliminar la cuenta: explica, pide la contraseña y vuelve a la portada con el aviso", async ({
  page,
}) => {
  await abrirAjustes(page);
  await page.route("**/api/v1/auth/me/delete", (route) => {
    if (route.request().method() === "GET") return route.fulfill(opcionesDeContrato("baja_chequeo"));
    const cuerpo = route.request().postDataJSON() as { password?: string };
    cuerpos.push(cuerpo);
    return cuerpo.password === "la-clave-de-verdad"
      ? route.fulfill({ status: 204 })
      : route.fulfill(opcionesDeContrato("baja_clave_incorrecta"));
  });
  const cuerpos: unknown[] = [];

  await page.getByRole("button", { name: "Eliminar mi cuenta" }).click();
  const d = dialogo(page);
  await expect(d.getByText("Se borra.")).toBeVisible();
  await expect(d.getByText(/tu foto y tu CV/)).toBeVisible();
  await expect(d.getByText(/a nombre de «Cuenta eliminada»/)).toBeVisible();
  await expect(d.getByText("No se puede deshacer.")).toBeVisible();
  await expect(d.getByRole("link", { name: "«Olvidé mi contraseña»" })).toHaveAttribute(
    "href",
    "/recuperar",
  );

  const confirmar = d.getByRole("button", { name: "Eliminar mi cuenta" });
  await expect(confirmar).toBeDisabled();
  // «Cancelar» (no «Volver») cierra la ventana sin borrar nada.
  await expect(d.getByRole("button", { name: "Volver" })).toHaveCount(0);
  await d.getByRole("button", { name: "Cancelar" }).click();
  await expect(d).toHaveCount(0);
  await page.getByRole("button", { name: "Eliminar mi cuenta" }).click();
  const clave = d.getByRole("textbox", { name: "Para confirmar, escribí tu contraseña" });
  await clave.fill("otra-cosa");
  await confirmar.click();
  await expect(d.getByRole("alert")).toHaveText(respuesta("baja_clave_incorrecta").detail);
  await expect(page).toHaveURL(/\/profile\/settings$/);

  await clave.fill("la-clave-de-verdad");
  await confirmar.click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("Tu cuenta fue eliminada.")).toBeVisible();
  expect(cuerpos).toEqual([{ password: "otra-cosa" }, { password: "la-clave-de-verdad" }]);
});

test("con un turno asignado no pide nada: dice qué resolver primero", async ({ page }) => {
  await abrirAjustes(page);
  let pedidosDeBaja = 0;
  await page.route("**/api/v1/auth/me/delete", (route) => {
    if (route.request().method() === "POST") pedidosDeBaja++;
    return route.fulfill(opcionesDeContrato("baja_chequeo_con_turno"));
  });

  await page.getByRole("button", { name: "Eliminar mi cuenta" }).click();
  const d = dialogo(page);
  await expect(d.getByRole("alert")).toHaveText(CON_TURNO!);
  await expect(d.getByRole("textbox")).toHaveCount(0);
  await d.getByRole("button", { name: "Entendido" }).click();
  await expect(d).toBeHidden();
  expect(pedidosDeBaja).toBe(0);
});

test("si el servidor lo rechaza al confirmar (409), muestra su mensaje tal cual", async ({ page }) => {
  await abrirAjustes(page);
  await page.route("**/api/v1/auth/me/delete", (route) =>
    route.fulfill(
      route.request().method() === "GET"
        ? opcionesDeContrato("baja_chequeo")
        : opcionesDeContrato("baja_con_turno_asignado")
    )
  );

  await page.getByRole("button", { name: "Eliminar mi cuenta" }).click();
  const d = dialogo(page);
  await d.getByRole("textbox", { name: "Para confirmar, escribí tu contraseña" }).fill("la-clave");
  await d.getByRole("button", { name: "Eliminar mi cuenta" }).click();

  await expect(d.getByRole("alert")).toHaveText(respuesta("baja_con_turno_asignado").detail);
  await expect(page).toHaveURL(/\/profile\/settings$/);
});

test("una cuenta sin contraseña (alta con Google) confirma escribiendo ELIMINAR; al comercio le habla de su comercio", async ({
  page,
}) => {
  await abrirAjustes(page, EMPLOYER);
  let cuerpo: unknown = null;
  await page.route("**/api/v1/auth/me/delete", (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill(json(deContrato("baja_chequeo", { confirmacion: "palabra" })));
    }
    cuerpo = route.request().postDataJSON();
    return route.fulfill({ status: 204 });
  });

  await page.getByRole("button", { name: "Eliminar mi cuenta" }).click();
  const d = dialogo(page);
  await expect(d.getByText(/las fotos de tu comercio/)).toBeVisible();
  const palabra = d.getByRole("textbox", { name: "Para confirmar, escribí ELIMINAR" });
  const confirmar = d.getByRole("button", { name: "Eliminar mi cuenta" });
  await palabra.fill("ELIMINA");
  await expect(confirmar).toBeDisabled();
  await palabra.fill("ELIMINAR");
  await confirmar.click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("Tu cuenta fue eliminada.")).toBeVisible();
  expect(cuerpo).toEqual({ confirmacion: "ELIMINAR" });
});

for (const tema of ["light", "dark"] as const) {
  test(`en ${tema}: «Eliminar mi cuenta» es una fila con letra de peligro, sin relleno, y la página no desborda`, async ({
    page,
  }) => {
    await setTheme(page, tema);
    await abrirAjustes(page);
    const fila = page.getByRole("button", { name: "Eliminar mi cuenta" });
    const estilo = await fila.evaluate((el) => {
      const s = getComputedStyle(el);
      const otra = getComputedStyle(
        [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Descargar mis datos"))!
      );
      return { fondo: s.backgroundColor, color: s.color, fondoOtra: otra.backgroundColor, colorOtra: otra.color };
    });
    // Mismo fondo que la fila de al lado (no es un botón relleno) y otra letra.
    expect(estilo.fondo).toBe(estilo.fondoOtra);
    expect(estilo.color).not.toBe(estilo.colorOtra);
    const desborde = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(desborde).toBeLessThanOrEqual(0);
  });
}

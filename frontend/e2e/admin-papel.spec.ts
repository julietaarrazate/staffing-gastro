import { test, expect, type Locator, type Page } from "@playwright/test";
import { prepararGuardian } from "./guardian-mocks";

/**
 * Soporte, Registro, Herramientas, Seguridad y Problemas en el celular, con el
 * bloque y las tarjetas de papel (Julieta, 2026-12-27): un solo bloque negro,
 * sin desborde, y lo principal de cada pantalla a la vista y al alcance del dedo.
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

const PANTALLAS: { ruta: string; principal: (p: Page) => Locator }[] = [
  { ruta: "/admin/support", principal: (p) => p.getByRole("link", { name: /No puedo subir mi CV/ }) },
  { ruta: "/admin/registro", principal: (p) => p.getByText("Todavía no hay acciones") },
  { ruta: "/admin/herramientas", principal: (p) => p.getByRole("link", { name: "Ir a Personas" }) },
  { ruta: "/admin/seguridad", principal: (p) => p.getByRole("button", { name: "Generar códigos nuevos" }) },
  { ruta: "/admin/problemas", principal: (p) => p.getByRole("button", { name: "Se trabajó", exact: true }) },
];

async function sinDesborde(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

for (const tema of ["light", "dark"] as const) {
  for (const ancho of [390, 320]) {
    for (const { ruta, principal } of PANTALLAS) {
      test(`${ruta} · ${tema} ${ancho}: un solo bloque, sin desborde y lo principal se toca`, async ({ page }) => {
        await page.setViewportSize({ width: ancho, height: 844 });
        await prepararGuardian(page, "admin", tema);
        await page.goto(ruta);
        const que = principal(page);
        await expect(que).toBeVisible();
        await expect(page.getByTestId("bloque-admin")).toHaveCount(1);
        await sinDesborde(page);
        if (ruta !== "/admin/registro") {
          await que.click({ trial: true });
          expect((await que.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        }
        if (process.env.CAPTURAS) {
          const nombre = ruta.split("/").pop();
          await page.screenshot({ path: `${process.env.CAPTURAS}/papel-${nombre}_${ancho}_${tema}.png`, fullPage: true });
        }
      });
    }
  }
}

test("soporte: las cifras que no cargaron son «—», nunca cero", async ({ page }) => {
  await prepararGuardian(page, "admin", "light");
  await page.route("**/api/v1/support/tickets**", (r) => r.fulfill(json({ detail: "boom" }, 500)));
  await page.goto("/admin/support");
  const bloque = page.getByTestId("bloque-admin");
  await expect(page.getByRole("button", { name: "Reintentar" })).toBeVisible();
  await expect(bloque.getByText("—")).toHaveCount(2);
  await expect(bloque.getByText("0", { exact: true })).toHaveCount(0);
});

test("registro con acciones: cuenta las traídas y avisa que hay más", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await prepararGuardian(page, "admin", "light");
  const acciones = Array.from({ length: 50 }, (_, i) => ({
    id: `a${i}`,
    created_at: "2026-12-26T15:00:00Z",
    admin_user_id: "u9",
    admin_name: "Julieta",
    action: "suspender",
    target_type: "usuario",
    target_id: `u${i}`,
    target_name: "María de los Ángeles Fernández de la Vega",
    reason: null,
  }));
  await page.route("**/api/v1/admin/actions**", (r) => r.fulfill(json(acciones)));
  await page.goto("/admin/registro");
  await expect(page.getByTestId("bloque-admin")).toContainText("50+");
  await expect(page.getByRole("button", { name: "Ver más" })).toBeVisible();
  await sinDesborde(page);
});

test("seguridad: el código se pide pegado a la acción elegida", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await prepararGuardian(page, "admin", "dark");
  await page.goto("/admin/seguridad");
  await page.getByRole("button", { name: "Cambiar de celular" }).click();
  await expect(page.getByTestId("bloque-admin").getByLabel("Código actual")).toBeVisible();
  await sinDesborde(page);
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/papel-seguridad-codigo.png`, fullPage: true });
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByLabel("Código actual")).toHaveCount(0);
});

test("seguridad sin activar: el alta va debajo del bloque, paso a paso", async ({ page }) => {
  await prepararGuardian(page, "admin", "light");
  await page.route("**/api/v1/auth/2fa", (r) => r.fulfill(json({ enabled: false, enabled_at: null, recovery_codes_left: 0 })));
  await page.route("**/api/v1/auth/2fa/setup", (r) =>
    r.fulfill(json({ secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP", otpauth_uri: "otpauth://totp/Oido:a@b.com?secret=JBSWY3DP" })),
  );
  await page.goto("/admin/seguridad");
  await expect(page.getByTestId("bloque-admin")).toHaveCount(1);
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/papel-seguridad-alta.png`, fullPage: true });
  await page.getByRole("button", { name: "Activar la verificación" }).click();
  await expect(page.getByLabel("Código de la app")).toBeVisible();
  await expect(page.getByTestId("bloque-admin")).toHaveCount(1);
  await sinDesborde(page);
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/papel-seguridad-qr.png`, fullPage: true });
});

test("problemas: las salidas se tocan desde los renglones y se confirman", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const resueltos: unknown[] = [];
  await prepararGuardian(page, "admin", "light");
  await page.route("**/api/v1/admin/shift-problems", (r) => (resueltos.length ? r.fulfill(json([])) : r.fallback()));
  // Acá no hay llegadas avisadas sin confirmar (ADR-0061): con alguna, la pantalla no dice «no hay nada».
  await page.route("**/api/v1/admin/arrival-reviews", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/admin/shift-problems/c7/resolve", (r) => {
    resueltos.push(r.request().postDataJSON());
    return r.fulfill({ status: 204 });
  });
  await page.goto("/admin/problemas");
  const salida = page.getByRole("button", { name: "Se trabajó una parte" });
  await salida.click();
  const confirmar = page.getByRole("dialog", { name: "¿Cerrarlo como «Se trabajó una parte»?" });
  await confirmar.getByRole("button", { name: "Volver" }).click();
  await expect(confirmar).toBeHidden();
  await expect(salida).toBeFocused();
  expect(resueltos).toHaveLength(0);
  await salida.click();
  await confirmar.getByRole("button", { name: "Sí, cerrarlo así" }).click();
  await expect(page.getByText("No hay turnos en pausa")).toBeVisible();
  await expect(page.getByTestId("bloque-admin")).toContainText("0");
  expect(resueltos).toEqual([{ resolution: "parcial" }]);
});

/**
 * La lista y los filtros, del mismo gris sobre la página blanca (Julieta,
 * 2026-12-27: con la lista blanca y los botones grises «quedaría raro»).
 * Sólo en la Administración, y sólo en el celular y la tablet.
 */
for (const tema of ["light", "dark"] as const) {
  test(`personas · ${tema}: la lista es de la familia de los filtros y la página, aparte`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await prepararGuardian(page, "admin", tema);
    await page.goto("/admin/personas");
    const filtro = page.getByRole("button", { name: "Suspendidos" });
    await expect(filtro).toBeVisible();
    const c = await filtro.evaluate((f) => {
      const fondo = (e: Element) => getComputedStyle(e).backgroundColor;
      const fila = [...document.querySelectorAll('a[href^="/admin/personas/"]')].find((a) => a.getClientRects().length)!;
      let carta: Element = fila;
      while (fondo(carta) === "rgba(0, 0, 0, 0)") carta = carta.parentElement!;
      const main = document.querySelector("main:has(.admin-suave)")!;
      return { body: fondo(document.body), filtro: fondo(f), carta: fondo(carta), hoja: fondo(document.querySelector(".admin-hoja")!), main: fondo(main), esHoja: carta.classList.contains("admin-hoja") };
    });
    expect(c.esHoja).toBe(false);
    if (tema === "light") expect(c.carta).toBe(c.filtro);
    expect(c.hoja).toBe(tema === "light" ? "rgb(255, 255, 255)" : "rgb(15, 15, 15)");
    expect(c.main).toBe(c.hoja);
    // Sin franja al pie: lo que asoma debajo de `main` es del mismo color.
    expect(c.body).toBe(c.hoja);
    expect(c.carta).not.toBe(c.hoja);
  });
}

test("la página blanca no sale de la Administración", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepararGuardian(page, "trabajador", "light");
  await page.goto("/profile");
  const hoja = page.locator(".hoja").locator("visible=true").first();
  await expect(hoja).toBeVisible();
  expect(await hoja.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgb(240, 237, 237)");
});

const CASOS_LETRA = [
  [320, 100],
  [320, 130],
  [390, 200],
] as const;

/** Las palabras que quedaron partidas al medio dentro de `caja`. */
const palabrasPartidas = (caja: Locator) =>
  caja.evaluate((raiz) => {
    const partidas: string[] = [];
    const textos = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
    for (let n = textos.nextNode(); n; n = textos.nextNode()) {
      for (const m of (n.textContent ?? "").matchAll(/\p{L}+/gu)) {
        const r = document.createRange();
        r.setStart(n, m.index);
        r.setEnd(n, m.index + m[0].length);
        if (new Set([...r.getClientRects()].filter((c) => c.width > 0).map((c) => Math.round(c.top))).size > 1) partidas.push(m[0]);
      }
    }
    return partidas;
  });

for (const [ancho, letra] of CASOS_LETRA) {
  test(`verificación a ${ancho} px y letra al ${letra} %: ninguna palabra se parte`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await prepararGuardian(page, "admin", "light");
    await page.route("**/api/v1/identity/claims/pending", (r) =>
      r.fulfill(
        json([
          {
            claim_id: "c1", user_id: "w1", full_name: "Maximiliano Fernández", company_name: null, provider: "manual",
            created_at: "2026-12-20T12:00:00Z", waiting_application: true, overdue: true, evidences: [],
          },
        ])
      )
    );
    await page.goto("/admin/verificacion");
    const tarjeta = page.getByTestId("revision");
    await expect(tarjeta.getByText("Maximiliano Fernández")).toBeVisible();
    await page.evaluate((l) => (document.documentElement.style.fontSize = `${l}%`), letra);
    await expect.poll(() => palabrasPartidas(tarjeta)).toEqual([]);
    await sinDesborde(page);
  });

  test(`crecimiento a ${ancho} px y letra al ${letra} %: el botón de agregar contiene su texto`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await prepararGuardian(page, "admin", "light");
    await page.goto("/admin/leads");
    const boton = page.getByRole("button", { name: "Agregar comercio a mano" });
    await expect(boton).toBeVisible();
    await page.evaluate((l) => (document.documentElement.style.fontSize = `${l}%`), letra);
    await expect.poll(() => boton.evaluate((b) => b.scrollWidth - b.clientWidth)).toBeLessThanOrEqual(0);
    expect(await palabrasPartidas(boton)).toEqual([]);
    await sinDesborde(page);
  });
}

for (const [ancho, letra] of [...CASOS_LETRA, [360, 100]] as const) {
  test(`personas a ${ancho} px y letra al ${letra} %: el nombre y las etiquetas no se parten`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await prepararGuardian(page, "admin", "light");
    await page.goto("/admin/personas");
    const pendiente = page.getByRole("link", { name: /Email sin confirmar/ }).first();
    await expect(pendiente).toBeVisible();
    await page.evaluate((l) => (document.documentElement.style.fontSize = `${l}%`), letra);
    for (const que of [pendiente.locator("p").first(), pendiente.getByText("Email sin confirmar"), pendiente.getByText(/^(Trabajador|Comercio)$/)]) {
      await expect.poll(() => palabrasPartidas(que)).toEqual([]);
    }
    await sinDesborde(page);
  });
}

for (const [ancho, letra] of [[320, 100], [360, 130]] as const) {
  test(`en vivo a ${ancho} px y letra al ${letra} %: el filtro del enlace queda a la vista`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 844 });
    await prepararGuardian(page, "admin", "light");
    await page.addInitScript((l) => addEventListener("DOMContentLoaded", () => (document.documentElement.style.fontSize = `${l}%`)), letra);
    await page.goto("/admin/en-vivo?filtro=ausencias");
    const elegido = page.locator('[data-pestanas] [aria-pressed="true"]').locator("visible=true");
    await expect(elegido).toContainText("Ausencias");
    await expect
      .poll(() =>
        elegido.evaluate((b) => {
          const c = b.parentElement!.getBoundingClientRect();
          const e = b.getBoundingClientRect();
          return Math.max(c.left - e.left, e.right - c.right);
        })
      )
      .toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });
}

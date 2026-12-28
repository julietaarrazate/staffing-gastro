import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, mockWsTicket, setTheme, skipSplash } from "./mocks";

/**
 * Chats con la dirección suave (2026-11-20, ADR-0028,
 * docs/historial/2026-11-20-chats-direccion-suave.md): un cielo corto y liso
 * con el título en letra normal, la hoja con la lista (cada chat cuelga de su
 * turno) y la conversación con la misma piel: burbujas sin borde, el campo con
 * relleno y «Enviar» como el único ámbar.
 */
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const WORKER = { id: "user-1", email: "w@oido.test", full_name: "Camila", role: "worker", status: "activo", is_active: true, is_verified: true };
const haceMin = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const CHATS = [
  { shift_id: "s1", shift_title: "bartender", other_party_name: "Bar Mirasol", other_party_photo: null, last_message: "Dale, te esperamos 19:45 para el armado.", last_message_at: haceMin(0), unread_count: 2 },
  { shift_id: "s2", shift_title: "Moza/o para el evento de fin de año de la empresa de al lado", other_party_name: "La Vermutería del Pasaje", other_party_photo: null, last_message: "¿Hay que llevar delantal?", last_message_at: haceMin(60 * 24 * 20), unread_count: 0 },
];
const MENSAJES = [
  { id: "m1", shift_id: "s1", sender_user_id: "user-2", body: "Hola Camila, ¿venís?", created_at: haceMin(30), read: true },
  { id: "m2", shift_id: "s1", sender_user_id: "user-1", body: "Sí, llego 19:45.", created_at: haceMin(20), read: true },
];
const LARGO = "Te cuento cómo es el armado: se entra por la puerta de servicio de la calle lateral y se avisa en la barra, ahí te dan el delantal y te muestran dónde dejar las cosas. ".repeat(6).trim();
const AMBAR = /rgb\(184, 50, 28\)|rgb\(229, 142, 15\)|rgb\(245, 158, 11\)|rgb\(217, 119, 6\)|rgb\(255, 171, 37\)/;

async function chats(page: Page, lista: unknown[] = CHATS) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(WORKER)));
  await page.route("**/api/v1/chats", (r) => r.fulfill(json(lista)));
  await page.route("**/api/v1/chats/s1/messages", (r) => r.fulfill(json(MENSAJES)));
  // Abierta, salvo que la prueba diga otra cosa.
  await page.route("**/api/v1/chats/s1/estado", (r) => r.fulfill(json({ closed: false })));
}

test("la lista: cielo corto con «Chats», y cada chat con su turno colgando", async ({ page }) => {
  await chats(page);
  await page.goto("/chats");
  const titulo = page.getByRole("heading", { level: 1, name: "Chats" });
  await expect(titulo).toBeVisible();
  await expect(titulo).toHaveClass(/titulo-pantalla/);
  // El cielo es corto: no llega a un quinto de la pantalla del celular.
  const cielo = await page.locator(".app-cielo").first().boundingBox();
  expect(cielo!.height).toBeLessThan(844 / 5);

  const mirasol = page.getByRole("link", { name: /Bar Mirasol/ });
  await expect(mirasol).toHaveAttribute("href", "/chats/s1");
  await expect(mirasol.locator(".chip-suave")).toHaveText("Bartender");
  await expect(mirasol).toContainText("Dale, te esperamos 19:45 para el armado.");
  // Sin leer: el contador, en azul hondo (no en ámbar).
  const sinLeer = mirasol.locator(".chat-sin-leer");
  await expect(sinLeer).toHaveText("2");
  expect(await sinLeer.evaluate((el) => getComputedStyle(el).backgroundImage)).not.toMatch(AMBAR);
  expect(await sinLeer.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toMatch(AMBAR);
  // El de hoy muestra la hora; el viejo, el día y el mes.
  await expect(mirasol).toContainText(/\d{2}:\d{2}/);
  const vermu = page.getByRole("link", { name: /La Vermutería/ });
  await expect(vermu.locator(".chat-sin-leer")).toHaveCount(0);
  await expect(vermu).toContainText(/\d{1,2} [a-z]{3}/);

  // Un título de turno largo no ensancha la pantalla: el chip se corta.
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(ancho).toBeLessThanOrEqual(0);
  const chip = await vermu.locator(".chip-suave").boundingBox();
  expect(chip!.x + chip!.width).toBeLessThanOrEqual(390);
});

test("el chat de un turno con alguien elegido figura antes del primer mensaje", async ({ page }) => {
  await chats(page, [
    { shift_id: "s3", shift_title: "mozo", other_party_name: "Bodegón Don Pepe", other_party_photo: null, last_message: "", last_message_at: haceMin(90), unread_count: 0, has_messages: false },
    ...CHATS,
  ]);
  await page.goto("/chats");
  const pepe = page.getByRole("link", { name: /Bodegón Don Pepe/ });
  await expect(pepe).toHaveAttribute("href", "/chats/s3");
  await expect(pepe).toContainText("Escribile para coordinar el turno");
  await expect(pepe.locator(".chip-suave")).toHaveText("Mozo/a");
  // Sin mensajes no hay hora que mostrar.
  await expect(pepe).not.toContainText(/\d{2}:\d{2}/);
});

test("la conversación en el celular: su cielo con la vuelta, burbujas sin borde y «Enviar» como único tomate", async ({ page }) => {
  await chats(page);
  await page.goto("/chats/s1");
  await expect(page.getByText("Sí, llego 19:45.")).toBeVisible();
  // El cielo de la lista se guarda y queda el de la conversación.
  await expect(page.getByRole("heading", { level: 1, name: "Chats" })).toBeHidden();
  const volver = page.getByRole("link", { name: "Volver a mensajes" });
  await expect(volver).toBeVisible();
  await expect(volver).toHaveAttribute("href", "/chats");
  const toque = await volver.boundingBox();
  expect(Math.min(toque!.width, toque!.height)).toBeGreaterThanOrEqual(44);
  await expect(page.locator(".cielo-celular")).toContainText("Bar Mirasol");
  await expect(page.locator(".cielo-celular")).toContainText("Bartender");

  // Las burbujas: sin borde y sin ámbar, y la propia distinta de la ajena.
  const mia = page.locator(".burbuja-mia");
  const ajena = page.locator(".burbuja-ajena");
  await expect(mia).toHaveCount(1);
  await expect(ajena).toHaveCount(1);
  const fondo = (el: Element) => getComputedStyle(el).backgroundColor;
  expect(await mia.evaluate(fondo)).not.toMatch(AMBAR);
  expect(await mia.evaluate(fondo)).not.toBe(await ajena.evaluate(fondo));
  expect(await ajena.evaluate((el) => getComputedStyle(el).boxShadow)).toBe("none");

  // El campo de escribir es un `.campo` y «Enviar», el único ámbar.
  const campo = page.getByPlaceholder("Escribí un mensaje...");
  await expect(campo).toHaveClass(/campo/);
  const enviar = page.getByRole("button", { name: "Enviar" });
  await expect(enviar).toBeDisabled();
  await campo.fill("Hola");
  await expect(enviar).toBeEnabled();
  expect(await enviar.evaluate((el) => getComputedStyle(el).backgroundImage)).toMatch(AMBAR);
  const ambares = await page.evaluate((patron) => {
    const re = new RegExp(patron);
    return [...document.querySelectorAll<HTMLElement>("main *, body *")].filter((el) => {
      if (!el.offsetParent) return false;
      const s = getComputedStyle(el);
      return re.test(s.backgroundImage) || re.test(s.backgroundColor);
    }).length;
  }, AMBAR.source);
  expect(ambares).toBe(1);
});

test("mandar un mensaje: sale el pedido y el campo se vacía", async ({ page }) => {
  await chats(page);
  const enviados: string[] = [];
  await page.route("**/api/v1/chats/s1/messages", (r) => {
    if (r.request().method() === "POST") {
      enviados.push(r.request().postDataJSON().body);
      return r.fulfill({ ...json({ id: "m3", shift_id: "s1", sender_user_id: "user-1", body: "Voy", created_at: haceMin(0), read: false }), status: 201 });
    }
    return r.fulfill(json(MENSAJES));
  });
  await page.goto("/chats/s1");
  const campo = page.getByPlaceholder("Escribí un mensaje...");
  await campo.fill("Voy");
  await page.getByRole("button", { name: "Enviar" }).click();
  await expect(campo).toHaveValue("");
  expect(enviados).toEqual(["Voy"]);
});

test("en la compu la lista y la conversación van lado a lado, sobre la misma hoja", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await chats(page);
  await page.goto("/chats/s1");
  await expect(page.getByText("Sí, llego 19:45.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Chats" })).toBeVisible();
  const abierta = page.getByRole("link", { name: /Bar Mirasol/ });
  await expect(abierta).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "Volver a mensajes" })).toBeHidden();

  const lista = await abierta.boundingBox();
  const campo = await page.getByPlaceholder("Escribí un mensaje...").boundingBox();
  expect(campo!.x).toBeGreaterThan(lista!.x + lista!.width - 1);
  // El encabezado de la conversación va sobre la hoja, no sobre un cielo.
  expect(await page.locator(".cielo-celular").evaluate((el) => getComputedStyle(el).backgroundImage)).toBe("none");
  // Nada se sale de la ventana: se desplazan la lista y los mensajes, no la página.
  const alto = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  expect(alto).toBeLessThanOrEqual(0);
});

test("de noche lo propio va en tomate y lo ajeno en blanco", async ({ page }) => {
  await setTheme(page, "dark");
  await chats(page);
  await page.goto("/chats/s1");
  await expect(page.getByText("Sí, llego 19:45.")).toBeVisible();
  const estilo = (el: Element) => {
    const s = getComputedStyle(el);
    return { fondo: s.backgroundColor, texto: s.color };
  };
  expect(await page.locator(".burbuja-mia").evaluate(estilo)).toEqual({ fondo: "rgb(184, 50, 28)", texto: "rgb(255, 255, 255)" });
  expect(await page.locator(".burbuja-ajena").evaluate(estilo)).toEqual({ fondo: "rgb(255, 255, 255)", texto: "rgb(10, 10, 10)" });
  await page.screenshot({ path: test.info().outputPath("chat-oscuro-390.png") });
});

for (const tema of ["light", "dark"] as const) {
  test(`se lee en ${tema}: la hora de la burbuja propia`, async ({ page }) => {
    await setTheme(page, tema);
    await chats(page);
    await page.goto("/chats/s1");
    await expect(page.getByText("Sí, llego 19:45.")).toBeVisible();
    const contraste = await page.locator(".burbuja-mia .burbuja-meta").evaluate((el) => {
      const lum = (c: string) => {
        const [r, g, b] = c.match(/[\d.]+/g)!.slice(0, 3).map((n) => {
          const v = Number(n) / 255;
          return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const a = lum(getComputedStyle(el).color);
      const b = lum(getComputedStyle(el.closest(".burbuja")!).backgroundColor);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    expect(contraste).toBeGreaterThanOrEqual(4.5);
  });
}

// Escritorio, renglón 14 (2026-11-24): ya estaba bien en la compu (lista al
// costado y conversación al lado). Se mide que siga así: las burbujas no pasan
// de ~560 px y el campo de escribir queda en el panel, sin estirarse al marco.
// ADR-0032 (2026-11-30): las burbujas pasan a 68ch como mucho (antes 560 px) y
// el campo ocupa el ancho del panel de la conversación, no el del marco de 1024.
test("en la compu (1440) las burbujas no pasan de 68ch y el campo queda en el panel", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await chats(page);
  // Un mensaje de más de 800 caracteres, para que el tope se mida de verdad.
  expect(LARGO.length).toBeGreaterThan(800);
  await page.route("**/api/v1/chats/s1/messages", (r) =>
    r.fulfill(json([...MENSAJES, { id: "m3", shift_id: "s1", sender_user_id: "user-2", body: LARGO, created_at: haceMin(10), read: true }])),
  );
  await page.goto("/chats/s1");
  await expect(page.getByText("Sí, llego 19:45.")).toBeVisible();
  for (const burbuja of await page.locator(".burbuja").all()) {
    const { ancho, ch } = await burbuja.evaluate((el) => {
      const probe = document.createElement("span");
      probe.style.cssText = "position:absolute;visibility:hidden;width:68ch";
      el.appendChild(probe);
      const ch = probe.getBoundingClientRect().width;
      probe.remove();
      return { ancho: el.getBoundingClientRect().width, ch };
    });
    expect(ancho).toBeLessThanOrEqual(ch + 1);
  }
  const lista = (await page.getByRole("link", { name: /Bar Mirasol/ }).boundingBox())!;
  const form = (await page.getByPlaceholder("Escribí un mensaje...").boundingBox())!;
  const hoja = (await page.locator(".chats-hoja").boundingBox())!;
  expect(form.x).toBeGreaterThan(lista.x + lista.width);
  expect(form.x + form.width).toBeLessThanOrEqual(hoja.x + hoja.width);
});

// ADR-0032: el cielo de franja, la hoja de la grilla y el alto de la ventana.
test("en la compu (1440) la hoja alinea con la barra y la lista es la tarjeta de 4 columnas", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await chats(page);
  await page.goto("/chats/s1");
  await expect(page.getByText("Sí, llego 19:45.")).toBeVisible();
  // ADR-0033 (2026-12-08): el cielo de franja de borde a borde se fue: el encabezado de Chats
  // es el de las tarjetas, sin fondo propio y en el marco de la grilla (48 → 1344 px), no de 0 → 1440.
  const cielo = (await page.locator(".app-cielo.cielo-franja").boundingBox())!;
  expect(cielo.x).toBe(48);
  expect(cielo.width).toBe(1344);
  expect(await page.locator(".app-cielo.cielo-franja").evaluate((e) => getComputedStyle(e).backgroundImage)).toBe("none");
  const hoja = (await page.locator(".chats-hoja").boundingBox())!;
  expect(hoja.x).toBe(48);
  expect(hoja.width).toBe(1344);
  // El logo de la barra arranca donde la hoja.
  const logo = (await page.locator("header a[href]").first().boundingBox())!;
  expect(Math.abs(logo.x - hoja.x)).toBeLessThanOrEqual(2);
  const aside = (await page.locator(".chats-hoja > aside").boundingBox())!;
  // ADR-0033: 4 de 12 columnas de la grilla (a 1440: (1344 - 11 × 20) / 12 × 4 + 3 × 20 = 435 px), ya no 380.
  expect(Math.abs(aside.width - 435)).toBeLessThanOrEqual(1);
  // La página no se desplaza: se desplazan la lista y los mensajes.
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

// Con una ventana baja (1024 × 700) el campo de escribir queda visible sin
// desplazar la página: la hoja es del alto de la ventana.
test("en la compu a 1024 × 700 el campo de escribir se ve sin desplazar la página", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await chats(page);
  await page.goto("/chats/s1");
  await expect(page.getByText("Sí, llego 19:45.")).toBeVisible();
  const campo = page.getByPlaceholder("Escribí un mensaje...");
  await expect(campo).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(1);
});

// Revisión previa a la beta (tanda 7): desde el chat se llega a Soporte con
// el turno ya atado, y un chat cerrado (turno cancelado, sin cubrir o de hace
// más de un mes) se lee pero no admite mensajes.
for (const tema of ["light", "dark"] as const) {
  test(`«Reportar» lleva a Soporte con el turno, y un chat cerrado lo dice (${tema})`, async ({ page }) => {
    await setTheme(page, tema);
    await chats(page);
    await page.route("**/api/v1/chats/s1/messages", (r) =>
      r.request().method() === "POST"
        ? r.fulfill({
            status: 409,
            contentType: "application/json",
            body: JSON.stringify({ detail: { code: "chat_cerrado", message: "Esta conversación está cerrada. Si necesitás algo de este turno, escribinos por Soporte." } }),
          })
        : r.fulfill(json(MENSAJES))
    );
    await page.goto("/chats/s1");
    await expect(page.getByText("Sí, llego 19:45.")).toBeVisible();

    const reportar = page.getByRole("link", { name: "Reportar", exact: true });
    await expect(reportar).toHaveAttribute("href", "/support?categoria=turno&turno=s1");
    const toque = await reportar.boundingBox();
    expect(toque!.height).toBeGreaterThanOrEqual(44);
    expect(toque!.x + toque!.width).toBeLessThanOrEqual(390);
    // Sin acento: el único tomate sigue siendo «Enviar».
    expect(await reportar.evaluate((el) => getComputedStyle(el).color)).not.toMatch(AMBAR);
    if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/chat-reportar_390_${tema}.png` });

    const campo = page.getByPlaceholder("Escribí un mensaje...");
    await campo.fill("¿Seguís ahí?");
    await page.getByRole("button", { name: "Enviar" }).click();
    const aviso = page.getByRole("status").filter({ hasText: "Esta conversación está cerrada." });
    await expect(aviso).toBeVisible();
    await expect(aviso.getByRole("link", { name: "Escribinos por Soporte" })).toHaveAttribute(
      "href",
      "/support?categoria=turno&turno=s1"
    );
    // Lo escrito antes se sigue leyendo; el campo ya no está.
    await expect(page.getByText("Hola Camila, ¿venís?")).toBeVisible();
    await expect(campo).toHaveCount(0);
    // Lo que no salió no se pierde: queda a la vista y se puede copiar.
    await expect(page.getByTestId("chat-sin-enviar")).toHaveText("¿Seguís ahí?");
    const copiar = page.getByRole("button", { name: "Copiar" });
    expect((await copiar.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await copiar.evaluate((el) => getComputedStyle(el).color)).not.toMatch(AMBAR);
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(ancho).toBeLessThanOrEqual(0);
    if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/chat-cerrado_390_${tema}.png` });
  });
}

// Auditoría antes de la beta (A3): que la conversación está cerrada se sabe
// al abrirla, no después de escribir y tocar «Enviar».
test("un chat que ya cerró lo dice al abrirlo, sin dejar escribir", async ({ page }) => {
  await chats(page);
  await page.route("**/api/v1/chats/s1/estado", (r) => r.fulfill(json({ closed: true })));
  await page.goto("/chats/s1");
  await expect(page.getByText("Sí, llego 19:45.")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Esta conversación está cerrada." })).toBeVisible();
  await expect(page.getByPlaceholder("Escribí un mensaje...")).toHaveCount(0);
  await expect(page.getByTestId("chat-sin-enviar")).toHaveCount(0);
});

test("si no se puede saber si el chat cerró, se puede escribir igual", async ({ page }) => {
  await chats(page);
  await page.route("**/api/v1/chats/s1/estado", (r) => r.fulfill({ status: 404, contentType: "application/json", body: "{}" }));
  await page.goto("/chats/s1");
  await expect(page.getByText("Sí, llego 19:45.")).toBeVisible();
  await expect(page.getByPlaceholder("Escribí un mensaje...")).toBeVisible();
  await expect(page.getByText("Esta conversación está cerrada.")).toHaveCount(0);
});

test("un 409 que no es de chat cerrado (un reintento en curso) no saca el campo", async ({ page }) => {
  await chats(page);
  await page.route("**/api/v1/chats/s1/messages", (r) =>
    r.request().method() === "POST"
      ? r.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({ detail: "Esta operación ya está en curso, reintentá en unos segundos" }),
        })
      : r.fulfill(json(MENSAJES))
  );
  await page.goto("/chats/s1");
  const campo = page.getByPlaceholder("Escribí un mensaje...");
  await campo.fill("Voy");
  await page.getByRole("button", { name: "Enviar" }).click();
  await expect(page.getByText("Esta operación ya está en curso")).toBeVisible();
  await expect(campo).toHaveValue("Voy");
  await expect(page.getByText("Esta conversación está cerrada.")).toHaveCount(0);
});

test("en la compu «Reportar» va sobre la hoja y sin acento", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await chats(page);
  await page.goto("/chats/s1");
  const reportar = page.getByRole("link", { name: "Reportar", exact: true });
  await expect(reportar).toBeVisible();
  expect(await reportar.evaluate((el) => getComputedStyle(el).color)).not.toMatch(AMBAR);
  expect(await reportar.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/chat-reportar_1280_light.png` });
});

// Chat acotado al turno: aviso fijo arriba, y un mensaje que el servidor no deja
// salir (422) muestra el motivo junto al campo SIN borrar lo escrito.
for (const tema of ["light", "dark"] as const) {
  test(`el aviso fijo se ve y un mensaje bloqueado se explica sin borrar el texto (${tema})`, async ({ page }) => {
    await setTheme(page, tema);
    await chats(page);
    await page.route("**/api/v1/chats/s1/messages", (r) =>
      r.request().method() === "POST"
        ? r.fulfill({
            status: 422,
            contentType: "application/json",
            body: JSON.stringify({ detail: { code: "chat_link", message: "En este chat no se pueden mandar links." } }),
          })
        : r.fulfill(json(MENSAJES))
    );
    await page.goto("/chats/s1");
    await expect(page.getByText("Sí, llego 19:45.")).toBeVisible();
    const aviso = page.getByTestId("chat-aviso");
    await expect(aviso).toHaveText(
      "Este chat es para coordinar el turno. No compartas datos personales ni pidas nada por fuera de Oído."
    );
    if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/chat-aviso_390_${tema}.png` });

    const campo = page.getByPlaceholder("Escribí un mensaje...");
    await campo.fill("mirá bit.ly/x");
    await page.getByRole("button", { name: "Enviar" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "En este chat no se pueden mandar links." })).toBeVisible();
    await expect(campo).toHaveValue("mirá bit.ly/x");
    await expect(page.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
    if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/chat-bloqueado_390_${tema}.png` });
  });
}

test("lo que se escribe mientras sale el mensaje anterior queda en el campo", async ({ page }) => {
  await chats(page);
  const enviados: string[] = [];
  let soltar!: () => void;
  const enViaje = new Promise<void>((listo) => (soltar = listo));
  await page.route("**/api/v1/chats/s1/messages", async (r) => {
    if (r.request().method() !== "POST") return r.fulfill(json(MENSAJES));
    enviados.push(r.request().postDataJSON().body);
    await enViaje;
    return r.fulfill({ ...json({ id: "m3", shift_id: "s1", sender_user_id: "user-1", body: "Voy", created_at: haceMin(0), read: false }), status: 201 });
  });
  await page.goto("/chats/s1");
  const campo = page.getByPlaceholder("Escribí un mensaje...");
  await campo.fill("Voy");
  await page.getByRole("button", { name: "Enviar" }).click();
  await expect.poll(() => enviados.length).toBe(1);
  // El primero todavía viaja y la persona sigue escribiendo.
  // (Al volver al campo el cursor queda al principio: se lleva al final.)
  await campo.press("End");
  await campo.pressSequentially(" ¿por dónde entro?");
  await expect(campo).toHaveValue("Voy ¿por dónde entro?");
  soltar();
  await expect(campo).toHaveValue("¿por dónde entro?");
  expect(enviados).toEqual(["Voy"]);
});

/** El chat con su canal en vivo: cuántas veces se pidieron los mensajes (ese
 *  pedido es el que marca leído) y los sockets que abrió la conversación. */
async function chatEnVivo(page: Page) {
  await chats(page);
  await mockWsTicket(page);
  const en = { lecturas: 0, sockets: [] as WebSocketRoute[] };
  await page.routeWebSocket(/\/notifications\/ws/, () => {});
  await page.routeWebSocket(/\/chats\/s1\/ws/, (ws) => {
    en.sockets.push(ws);
  });
  await page.route("**/api/v1/chats/s1/messages", (r) => {
    en.lecturas += 1;
    return r.fulfill(json(MENSAJES));
  });
  await page.goto("/chats/s1");
  await expect(page.getByText("Hola Camila, ¿venís?")).toBeVisible();
  await expect.poll(() => en.sockets.length).toBe(1);
  // La carga inicial y la que sale al abrirse el canal.
  await expect.poll(() => en.lecturas).toBe(2);
  return en;
}

const llega = (id: string, de: string, body: string) =>
  JSON.stringify({ id, shift_id: "s1", sender_user_id: de, body, created_at: new Date().toISOString(), read: false });

/** La pestaña pasa a segundo plano o vuelve, como cuando se cambia de app. */
const pestania = (page: Page, estado: "hidden" | "visible") =>
  page.evaluate((valor) => {
    Object.defineProperty(document, "visibilityState", { value: valor, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, estado);

test("un mensaje que llega con el chat abierto se marca leído; uno propio no pide nada", async ({ page }) => {
  const en = await chatEnVivo(page);
  en.sockets[0].send(llega("m8", "user-1", "Ya salí."));
  await expect(page.getByText("Ya salí.")).toBeVisible();
  await page.waitForTimeout(300);
  expect(en.lecturas).toBe(2);
  en.sockets[0].send(llega("m9", "user-2", "¿Estás cerca?"));
  await expect(page.getByText("¿Estás cerca?")).toBeVisible();
  await expect.poll(() => en.lecturas).toBe(3);
});

test("un mensaje que llega entre la carga y la apertura del canal igual se ve", async ({ page }) => {
  await chats(page);
  await page.routeWebSocket(/\/notifications\/ws/, () => {});
  await page.routeWebSocket(/\/chats\/s1\/ws/, () => {});
  // El pase del canal tarda: mientras tanto la otra parte manda un mensaje,
  // que ya no entra en la primera carga ni llega por un canal que no existe.
  let darElPase!: () => void;
  const espera = new Promise<void>((ok) => (darElPase = ok));
  await page.route("**/api/v1/auth/ws-ticket", async (r) => {
    await espera;
    return r.fulfill(json({ ticket: "e2e-pase-de-socket", expires_in: 30 }));
  });
  await page.goto("/chats/s1");
  await expect(page.getByText("Hola Camila, ¿venís?")).toBeVisible();
  await page.route("**/api/v1/chats/s1/messages", (r) =>
    r.fulfill(json([...MENSAJES, JSON.parse(llega("m9", "user-2", "Cambió la puerta: entrá por el costado."))]))
  );
  darElPase();
  await expect(page.getByText("Cambió la puerta: entrá por el costado.")).toBeVisible();
});

test("entrar a una conversación por un aviso o un enlace la saca de «sin leer» en la lista", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  // La lista llega diciendo que hay dos sin leer (se pidió antes de que el
  // servidor los marcara).
  await chats(page);
  await page.goto("/chats/s1");
  await expect(page.getByText("Hola Camila, ¿venís?")).toBeVisible();
  const fila = page.getByRole("link", { name: /Bar Mirasol/ });
  await expect(fila).toHaveAttribute("aria-current", "page");
  await expect(fila.locator(".chat-sin-leer")).toHaveCount(0);
  // Y al pasar a otra conversación sigue sin figurar.
  await page.getByRole("link", { name: /La Vermutería del Pasaje/ }).click();
  await expect(page).toHaveURL(/\/chats\/s2$/);
  await expect(fila.locator(".chat-sin-leer")).toHaveCount(0);
});

test("dos mensajes seguidos: los dos quedan a la vista y el segundo también se marca leído", async ({ page }) => {
  const en = await chatEnVivo(page);
  const m9 = JSON.parse(llega("m9", "user-2", "¿Estás cerca?"));
  const m10 = JSON.parse(llega("m10", "user-2", "Te espero en la puerta."));
  // El pedido que sale por el primer mensaje tarda, y contesta lo que el
  // servidor tenía en ese momento: todavía sin el segundo.
  let soltar!: () => void;
  const espera = new Promise<void>((ok) => (soltar = ok));
  let pedidos = 0;
  await page.route("**/api/v1/chats/s1/messages", async (r) => {
    pedidos += 1;
    if (pedidos === 1) {
      await espera;
      return r.fulfill(json([...MENSAJES, m9]));
    }
    return r.fulfill(json([...MENSAJES, m9, m10]));
  });
  en.sockets[0].send(JSON.stringify(m9));
  await expect.poll(() => pedidos).toBe(1);
  en.sockets[0].send(JSON.stringify(m10));
  await expect(page.getByText("Te espero en la puerta.")).toBeVisible();
  soltar();
  // El segundo mensaje no se pierde con la respuesta vieja, y sale otro
  // pedido que lo marca leído.
  await expect.poll(() => pedidos).toBe(2);
  await expect(page.getByText("Te espero en la puerta.")).toBeVisible();
  await expect(page.getByText("¿Estás cerca?")).toBeVisible();
  await page.waitForTimeout(300);
  expect(pedidos).toBe(2);
});

test("si el comercio eligió a otra persona, la charla con la anterior no queda debajo de la nueva", async ({ page }) => {
  const en = await chatEnVivo(page);
  // El hilo de un turno es el de la persona asignada hoy: al cambiar, el
  // servidor corta el canal y lo que devuelve es el hilo nuevo.
  const conLaNueva = [{ id: "n1", shift_id: "s1", sender_user_id: "user-3", body: "Hola, soy Beto. Ahí estaré.", created_at: haceMin(1), read: false }];
  await page.route("**/api/v1/chats/s1/messages", (r) => r.fulfill(json(conLaNueva)));
  await en.sockets[0].close();
  await expect(page.getByText("Hola, soy Beto. Ahí estaré.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Hola Camila, ¿venís?")).toHaveCount(0);
  await expect(page.getByText("Sí, llego 19:45.")).toHaveCount(0);
});

test("lo enviado no se confunde con un mensaje nuevo que empieza igual", async ({ page }) => {
  let soltar!: () => void;
  const enViaje = new Promise<void>((listo) => (soltar = listo));
  await chats(page);
  await page.route("**/api/v1/chats/s1/messages", async (r) => {
    if (r.request().method() !== "POST") return r.fulfill(json(MENSAJES));
    await enViaje;
    return r.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ ...MENSAJES[1], id: "m9", body: "No" }) });
  });
  await page.goto("/chats/s1");
  const campo = page.getByPlaceholder("Escribí un mensaje...");
  await campo.fill("No");
  await page.getByRole("button", { name: "Enviar" }).click();
  // Mientras viaja, la persona borra y escribe otra cosa que empieza igual.
  await campo.fill("");
  await campo.fill("Nos vemos a las 8");
  soltar();
  await page.waitForTimeout(500);
  await expect(campo).toHaveValue("Nos vemos a las 8");
});

test("con la pestaña en segundo plano no se marca leído: se marca al volver", async ({ page }) => {
  const en = await chatEnVivo(page);
  await pestania(page, "hidden");
  en.sockets[0].send(llega("m9", "user-2", "¿Estás cerca?"));
  await expect(page.getByText("¿Estás cerca?")).toBeAttached();
  await page.waitForTimeout(400);
  expect(en.lecturas).toBe(2);
  await pestania(page, "visible");
  await expect.poll(() => en.lecturas).toBe(3);
});

test("si el canal se reconecta con la pestaña en segundo plano, tampoco se marca leído", async ({ page }) => {
  const en = await chatEnVivo(page);
  await pestania(page, "hidden");
  await en.sockets[0].close();
  await expect.poll(() => en.sockets.length, { timeout: 15_000 }).toBe(2);
  await page.waitForTimeout(400);
  expect(en.lecturas).toBe(2);
  await pestania(page, "visible");
  await expect.poll(() => en.lecturas).toBe(3);
});

/**
 * Tocar un aviso del teléfono con la app abierta: el service worker le pide a
 * la página que vaya sola (`components/AvisoDelTelefono.tsx`). Antes la
 * recargaba, y lo escrito se perdía.
 */
const tocarAvisoDelTelefono = (page: Page, url: string) =>
  page.evaluate((destino) => {
    const canal = new MessageChannel();
    navigator.serviceWorker.dispatchEvent(
      new MessageEvent("message", { data: { type: "abrir-aviso", url: destino }, ports: [canal.port2] })
    );
  }, url);
const marcarSinRecargar = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { sinRecargar?: boolean }).sinRecargar = true;
  });
const sigueSinRecargar = (page: Page) =>
  page.evaluate(() => (window as unknown as { sinRecargar?: boolean }).sinRecargar === true);

for (const tema of ["light", "dark"] as const) {
  test(`un aviso del teléfono con algo escrito pregunta antes de salir, y no recarga la app (${tema})`, async ({ page }) => {
    await setTheme(page, tema);
    await chats(page);
    await page.goto("/chats/s1");
    const campo = page.getByPlaceholder("Escribí un mensaje...");
    await campo.fill("Estoy llegando, ¿por dónde");
    await marcarSinRecargar(page);

    await tocarAvisoDelTelefono(page, "/my-shifts");
    const dialogo = page.getByRole("dialog");
    await expect(dialogo).toContainText("Tenés algo escrito sin enviar");
    // Un solo tomate en la pantalla: el cartel no suma otro a «Enviar».
    await expect(dialogo.getByRole("button", { name: "Abrir el aviso" })).toHaveClass(/boton-hondo/);
    await expect(dialogo.locator(".boton-relieve")).toHaveCount(0);
    if (process.env.CAPTURAS_DIR) {
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${process.env.CAPTURAS_DIR}/aviso-con-algo-escrito-${tema}.png` });
    }
    await dialogo.getByRole("button", { name: "Quedarme acá" }).click();
    await expect(dialogo).toHaveCount(0);
    await expect(campo).toHaveValue("Estoy llegando, ¿por dónde");
    await expect(page).toHaveURL(/\/chats\/s1$/);

    await tocarAvisoDelTelefono(page, "/my-shifts");
    await page.getByRole("dialog").getByRole("button", { name: "Abrir el aviso" }).click();
    await expect(page).toHaveURL(/\/my-shifts$/);
    expect(await sigueSinRecargar(page)).toBe(true);
  });
}

test("un aviso del teléfono sin nada escrito abre su pantalla directo, sin recargar la app", async ({ page }) => {
  await chats(page);
  await page.goto("/chats/s1");
  await expect(page.getByText("Hola Camila, ¿venís?")).toBeVisible();
  await marcarSinRecargar(page);
  await tocarAvisoDelTelefono(page, "/my-shifts");
  await expect(page).toHaveURL(/\/my-shifts$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await sigueSinRecargar(page)).toBe(true);
});

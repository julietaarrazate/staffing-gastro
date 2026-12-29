import { gunzipSync } from "node:zlib";
import { test, expect, type Page, type Request } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, skipSplash } from "./mocks";

/**
 * Medición de uso con PostHog: eventos, clics y grabación de la sesión
 * (ADR-0044, `lib/analitica.ts`).
 *
 * La clave se inlinea al compilar (`NEXT_PUBLIC_POSTHOG_KEY`). El build de los
 * E2E no la lleva, así que en la corrida de siempre se prueba lo que más
 * importa: sin clave no sale ningún pedido a PostHog ni se carga su código.
 * Las demás corren sólo si el build se hizo con la clave y Playwright recibe
 * la misma variable:
 *
 *   NEXT_PUBLIC_POSTHOG_KEY=phc_prueba NEXT_PUBLIC_POSTHOG_HOSTS=localhost npm run build
 *   NEXT_PUBLIC_POSTHOG_KEY=phc_prueba npx playwright test e2e/analitica.spec.ts
 *
 * `NEXT_PUBLIC_POSTHOG_HOSTS=localhost` hace falta porque la medición sólo
 * corre en los dominios de producción: `localhost` se suma para probar, y
 * `127.0.0.1` queda afuera a propósito (hace de vista previa de un PR).
 *
 * No van en la corrida de siempre porque con la clave puesta TODOS los specs
 * intentarían mandar eventos. Ningún pedido llega a PostHog: se interceptan.
 */

const CLAVE = process.env.NEXT_PUBLIC_POSTHOG_KEY ?? "";
const ID = "3f2a9c1e-7b1d-4c55-9a0e-1234567890ab";
const MAIL = "zulema.reservada@oido.test";
const NOMBRE = "Zulema Quintanilla";

// PostHog descarta por su cuenta lo que parece un robot (el navegador sin
// ventana de Playwright lo parece): para ver los envíos hay que pasar por uno
// común. La prueba «sin clave» corre igual, para que no pase por ese descarte.
test.use({
  userAgent:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
});
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false })
  );
});

const json = (body: unknown) => ({
  status: 200,
  contentType: "application/json",
  body: JSON.stringify(body),
});
const esPosthog = (url: URL) => /(^|\.)posthog\.com$/.test(url.hostname);

/** Sin backend: nadie tiene sesión. */
async function sinSesion(page: Page) {
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ detail: "No autenticado" }),
    })
  );
}

/** Una sesión abierta con la cuenta dada, y sus chats. */
async function conSesion(page: Page, cuenta: { id: string; role: string }) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/**", (route) => route.fulfill(json([])));
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill(
      json({
        ...cuenta,
        email: MAIL,
        full_name: NOMBRE,
        status: "activo",
        is_active: true,
        is_verified: true,
      })
    )
  );
  await page.route("**/api/v1/chats", (route) =>
    route.fulfill(
      json([
        {
          shift_id: ID,
          shift_title: "bartender",
          other_party_name: "Bar Mirasol",
          other_party_photo: null,
          last_message: "Ultimo mensaje reservado",
          last_message_at: new Date().toISOString(),
          unread_count: 1,
        },
      ])
    )
  );
  await page.route(`**/api/v1/chats/${ID}/messages`, (route) =>
    route.fulfill(
      json([
        {
          id: "m1",
          shift_id: ID,
          sender_user_id: "user-2",
          body: `Hola ${NOMBRE}, mensaje reservado del chat`,
          created_at: new Date().toISOString(),
          read: true,
        },
      ])
    )
  );
}

/** Un poco de actividad: el grabador manda por tandas cuando la hay. */
async function moverse(page: Page) {
  await page.mouse.move(40, 200);
  await page.mouse.move(180, 420, { steps: 4 });
  await page.mouse.wheel(0, 80);
}

/** El cuerpo de un envío a PostHog, como texto (puede venir comprimido). */
function cuerpo(request: Request): string {
  const crudo = request.postDataBuffer();
  if (!crudo) return "";
  try {
    return gunzipSync(crudo).toString("utf8");
  } catch {
    return crudo.toString("utf8");
  }
}

type EventoEnviado = {
  event: string;
  properties: Record<string, unknown>;
  $set?: Record<string, unknown>;
  $set_once?: Record<string, unknown>;
};

/**
 * Los pedazos de la grabación, a texto: el grabador comprime por dentro la
 * foto de la pantalla y los cambios (gzip, como cadena de bytes).
 */
function abrirGrabacion(valor: unknown): unknown {
  if (typeof valor === "string") {
    if (valor.startsWith("\u001f\u008b")) {
      try {
        return abrirGrabacion(JSON.parse(gunzipSync(Buffer.from(valor, "latin1")).toString("utf8")));
      } catch {
        return valor;
      }
    }
    return valor;
  }
  if (Array.isArray(valor)) return valor.map(abrirGrabacion);
  if (valor && typeof valor === "object") {
    return Object.fromEntries(
      Object.entries(valor as Record<string, unknown>).map(([k, v]) => [k, abrirGrabacion(v)])
    );
  }
  return valor;
}

/** Intercepta todo lo que va a PostHog y lo separa: eventos, grabación, resto. */
async function interceptarPosthog(page: Page) {
  const visto = {
    eventos: [] as Request[],
    grabacion: [] as Request[],
    configuracion: [] as string[],
    otros: [] as string[],
    csp: [] as string[],
  };
  page.on("console", (m) => {
    if (/Content Security Policy/i.test(m.text())) visto.csp.push(m.text());
  });
  await page.route(
    (url) => esPosthog(url),
    (route) => {
      const pedido = route.request();
      const url = new URL(pedido.url());
      if (url.hostname === "eu.i.posthog.com" && /^\/(e|batch|i\/v0\/e)\/?$/.test(url.pathname)) {
        visto.eventos.push(pedido);
      } else if (url.hostname === "eu.i.posthog.com" && /^\/s\/?$/.test(url.pathname)) {
        visto.grabacion.push(pedido);
      } else if (
        url.hostname === "eu-assets.i.posthog.com" &&
        url.pathname === `/array/${CLAVE}/config` &&
        pedido.resourceType() !== "script"
      ) {
        // La configuración del proyecto, como la deja el panel con la
        // grabación prendida. Es un dato (JSON), no código.
        visto.configuracion.push(pedido.url());
        return route.fulfill(
          json({
            sessionRecording: { endpoint: "/s/" },
            heatmaps: true,
            autocapture_opt_out: false,
            hasFeatureFlags: false,
            supportedCompression: ["gzip", "gzip-js"],
          })
        );
      } else {
        visto.otros.push(`${pedido.resourceType()} ${pedido.url()}`);
      }
      return route.fulfill(json({ status: 1 }));
    }
  );
  const eventos = () =>
    visto.eventos.flatMap((r) => {
      const datos = JSON.parse(cuerpo(r)) as { batch?: EventoEnviado[] } | EventoEnviado[];
      return Array.isArray(datos) ? datos : (datos.batch ?? []);
    });
  const grabado = () =>
    JSON.stringify(visto.grabacion.map((r) => abrirGrabacion(JSON.parse(cuerpo(r)))));
  /** Todo lo que salió, legible. */
  const todo = () => `${visto.eventos.map(cuerpo).join("\n")}\n${grabado()}`;
  return { visto, eventos, grabado, todo };
}

test("sin clave no sale ningún pedido a PostHog ni se carga su código", async ({ page }) => {
  test.skip(CLAVE !== "", "Este build lleva la clave de PostHog.");
  const pedidos: string[] = [];
  page.on("request", (r) => {
    if (esPosthog(new URL(r.url()))) pedidos.push(r.url());
  });
  await sinSesion(page);

  await page.goto("/register?ref=grupo-de-mozos");
  await expect(page.getByRole("heading", { name: "Crear cuenta" })).toBeVisible();
  await page.goto(`/login?next=/workers/${ID}`);
  await expect(page.getByRole("button", { name: "Ingresar" })).toBeVisible();
  // Más que la espera de «página ociosa» y que el envío por tandas.
  await page.waitForTimeout(6000);

  expect(pedidos).toEqual([]);
  // Y el paquete ni se cargó: no hay rastro de PostHog en la página.
  const rastro = await page.evaluate(() => ({
    codigo: "posthog" in window || "__PosthogExtensions__" in window,
    guardado: Object.keys(localStorage).filter((k) => /^ph_|posthog/i.test(k)),
  }));
  expect(rastro).toEqual({ codigo: false, guardado: [] });
});

test.describe("con clave", () => {
  test.skip(CLAVE === "", "Sólo con un build hecho con NEXT_PUBLIC_POSTHOG_KEY.");

  test("mide y graba a quien tiene sesión, identificada sólo con su id y su rol", async ({
    page,
  }) => {
    const { visto, eventos, grabado, todo } = await interceptarPosthog(page);
    await conSesion(page, { id: "user-1", role: "worker" });

    await page.goto("/chats?aviso=secreto-de-la-consulta");
    const fila = page.getByRole("link", { name: /Bar Mirasol/ });
    await expect(fila).toBeVisible();
    await expect(fila).toContainText("Ultimo mensaje reservado");
    // PostHog se carga con la página ociosa, y la grabación arranca después.
    await expect.poll(() => eventos().length, { timeout: 25_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(3000);
    // En el nombre: un clic sobre el último mensaje (`ph-no-capture`) no se mide.
    await fila.getByRole("heading", { name: "Bar Mirasol" }).click();
    await expect(page.getByText("mensaje reservado del chat")).toBeVisible();
    await page.getByRole("textbox", { name: "Mensaje" }).fill("Borrador reservado");
    await expect
      .poll(() => eventos().filter((e) => e.event === "$pageview").length, { timeout: 25_000 })
      .toBeGreaterThan(1);
    // Que la grabación de la pantalla del chat también llegue a salir (el
    // grabador manda por tandas, cuando hay actividad).
    await expect
      .poll(
        async () => {
          await moverse(page);
          return grabado();
        },
        { timeout: 25_000 }
      )
      .toContain("http://localhost:3100/chats/[id]");

    // Páginas con el router de Next, con la dirección saneada.
    const paginas = eventos().filter((e) => e.event === "$pageview");
    expect(paginas.map((e) => e.properties.$pathname)).toEqual(["/chats", "/chats/[id]"]);
    for (const e of paginas) {
      expect(e.properties.$current_url).toMatch(/^http:\/\/localhost:3100\/chats(\/\[id\])?$/);
      expect(e.properties.rol).toBe("worker");
      expect(e.properties).not.toHaveProperty("title");
    }
    // El clic en la fila salió como evento automático, desde la lista y sin el
    // destino del link: con `mask_all_element_attributes` PostHog no manda
    // ningún atributo, tampoco el `href`. (Hasta el 2026-12-29 esta prueba
    // esperaba el destino saneado y fallaba.)
    const clics = eventos().filter((e) => e.event === "$autocapture");
    expect(clics.length).toBeGreaterThan(0);
    expect(clics[0].properties.$current_url).toBe("http://localhost:3100/chats");
    expect(JSON.stringify(clics)).not.toContain("href");

    // Identificada con el id interno y el rol, nada más.
    const identificaciones = eventos().filter((e) => e.event === "$identify");
    expect(identificaciones).toHaveLength(1);
    expect(identificaciones[0].properties.distinct_id).toBe("user-1");
    expect(identificaciones[0].$set).toEqual({ rol: "worker" });
    for (const e of eventos()) {
      for (const clave of Object.keys({ ...e.$set, ...e.$set_once })) {
        expect(clave).not.toMatch(/mail|full_?name|^\$?name$|nombre|phone|tel[eé]fono/i);
      }
    }

    // La grabación salió, con las pantallas saneadas…
    expect(grabado()).toContain("http://localhost:3100/chats/[id]");
    expect(grabado()).toContain("Bar Mirasol");
    // …y sin lo que no se graba: el chat, el último mensaje y lo que se escribe.
    const salio = todo();
    expect(salio).not.toContain("mensaje reservado del chat");
    expect(salio).not.toContain("Ultimo mensaje reservado");
    expect(salio).not.toContain("Borrador reservado");
    // Ni el mail ni el nombre de la cuenta, ni ids o consultas de la dirección.
    expect(salio).not.toContain(MAIL);
    expect(salio).not.toContain(NOMBRE);
    expect(salio).not.toContain("Zulema");
    expect(salio).not.toContain("secreto-de-la-consulta");
    // El id del turno no sale en ningún evento. Dentro de la grabación sí
    // queda el destino de los links de la pantalla (es parte de lo dibujado),
    // pero no como dirección de la pantalla grabada.
    expect(JSON.stringify(eventos())).not.toContain(ID);
    expect(grabado()).not.toContain(`"href":"http://localhost:3100/chats/${ID}","width"`);

    // Un solo pedido de configuración, nada de código bajado de PostHog, ni
    // feature flags, ni encuestas.
    expect(visto.configuracion).toHaveLength(1);
    expect(visto.otros).toEqual([]);
    expect(visto.csp).toEqual([]);
    // Guarda en `localStorage`, sin cookies.
    const guardado = await page.evaluate(() => ({
      cookies: document.cookie,
      local: Object.keys(localStorage).filter((k) => /^ph_|posthog/i.test(k)),
    }));
    expect(guardado.cookies).not.toMatch(/ph_|posthog/i);
    expect(guardado.local).toEqual([`ph_${CLAVE}_posthog`]);
  });

  test("a quien navega sin sesión se le cuentan las visitas con la dirección saneada, pero no se lo graba", async ({
    page,
  }) => {
    const { visto, eventos, todo } = await interceptarPosthog(page);
    await sinSesion(page);

    await page.goto("/restablecer?token=token-secreto-de-prueba&email=ana@mail.test");
    await expect.poll(() => eventos().length, { timeout: 25_000 }).toBeGreaterThan(0);
    // El rato que a una cuenta con sesión le alcanza para que salga la primera
    // tanda de grabación, con la misma actividad.
    for (let vuelta = 0; vuelta < 6; vuelta++) {
      await moverse(page);
      await page.waitForTimeout(1000);
    }
    await page.goto(`/login?next=/workers/${ID}`);
    await expect(page.getByRole("button", { name: "Ingresar" })).toBeVisible();
    await expect
      .poll(() => eventos().filter((e) => e.event === "$pageview").length, { timeout: 25_000 })
      .toBeGreaterThan(1);
    for (let vuelta = 0; vuelta < 3; vuelta++) {
      await moverse(page);
      await page.waitForTimeout(1000);
    }

    const paginas = eventos().filter((e) => e.event === "$pageview");
    expect(paginas.map((e) => e.properties.$current_url)).toEqual([
      "http://localhost:3100/restablecer",
      "http://localhost:3100/login",
    ]);
    for (const e of paginas) expect(e.properties.rol).toBe("sin_sesion");
    // Sin sesión no se identifica a nadie.
    expect(eventos().filter((e) => e.event === "$identify")).toEqual([]);
    // Ni se graba (2026-12-29): no sale ninguna tanda de grabación…
    expect(visto.grabacion).toEqual([]);
    // …y el navegador ni siquiera bajó el grabador.
    const bajoElGrabador = await page.evaluate(async () => {
      for (const e of performance.getEntriesByType("resource")) {
        if (!/\/_next\/static\/chunks\/.*\.js$/.test(new URL(e.name).pathname)) continue;
        if ((await (await fetch(e.name)).text()).includes("rrwebPlugins")) return true;
      }
      return false;
    });
    expect(bajoElGrabador).toBe(false);
    const salio = todo();
    expect(salio).not.toContain("token-secreto-de-prueba");
    expect(salio).not.toContain("ana@mail.test");
    expect(salio).not.toContain(ID);
    expect(visto.otros).toEqual([]);
    expect(visto.csp).toEqual([]);
  });

  test("a la admin no se la mide ni se la graba: no sale nada ni se carga el código", async ({
    page,
  }) => {
    const pedidos: string[] = [];
    page.on("request", (r) => {
      if (esPosthog(new URL(r.url()))) pedidos.push(r.url());
    });
    await interceptarPosthog(page);
    await conSesion(page, { id: "admin-1", role: "admin" });

    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin/);
    await page.waitForTimeout(7000);
    await page.goto("/chats");
    await page.waitForTimeout(7000);

    expect(pedidos).toEqual([]);
    expect(await page.evaluate(() => "__PosthogExtensions__" in window)).toBe(false);
  });

  test("en un dominio que no es de producción (una vista previa) no sale nada ni se carga el código", async ({
    page,
  }) => {
    const pedidos: string[] = [];
    page.on("request", (r) => {
      if (esPosthog(new URL(r.url()))) pedidos.push(r.url());
    });
    await interceptarPosthog(page);
    await sinSesion(page);

    // El mismo build con clave, visto desde un dominio que no está en la lista.
    await page.goto("http://127.0.0.1:3100/login?next=/feed");
    await expect(page.getByRole("button", { name: "Ingresar" })).toBeVisible();
    await page.mouse.move(60, 300);
    await page.waitForTimeout(7000);

    expect(pedidos).toEqual([]);
    expect(await page.evaluate(() => "__PosthogExtensions__" in window)).toBe(false);
    expect(
      await page.evaluate(() => Object.keys(localStorage).filter((k) => /^ph_|posthog/i.test(k)))
    ).toEqual([]);
  });

  test("PostHog y su grabador viajan en pedazos aparte, que la página no pide al cargar", async ({
    page,
  }) => {
    const { eventos } = await interceptarPosthog(page);
    await sinSesion(page);

    const respuesta = await page.goto("/login");
    const html = (await respuesta?.text()) ?? "";
    await expect(page.getByRole("button", { name: "Ingresar" })).toBeVisible();
    await expect.poll(() => eventos().length, { timeout: 25_000 }).toBeGreaterThan(0);

    // Los pedazos de la app que traen a PostHog, mirando lo que la página bajó.
    const pedazos = await page.evaluate(async () => {
      const con: { nombre: string; bytes: number }[] = [];
      for (const e of performance.getEntriesByType("resource")) {
        if (!/\/_next\/static\/chunks\/.*\.js$/.test(new URL(e.name).pathname)) continue;
        const texto = await (await fetch(e.name)).text();
        if (texto.includes("__PosthogExtensions__")) {
          con.push({ nombre: e.name.split("/").pop() ?? "", bytes: texto.length });
        }
      }
      return con;
    });
    expect(pedazos.length).toBeGreaterThan(0);
    // Ninguno está entre los `<script>` ni los `preload` de la página.
    for (const { nombre } of pedazos) expect(html).not.toContain(nombre);
    // Todos se sirven desde la app: nada de código desde PostHog.
    expect(
      await page.evaluate(() =>
        performance
          .getEntriesByType("resource")
          .filter((e) => /posthog\.com/.test(e.name) && /\.js(\?|$)/.test(e.name))
          .map((e) => e.name)
      )
    ).toEqual([]);
    // Para el informe del PR: cuánto pesan.
    console.log("Pedazos con PostHog:", JSON.stringify(pedazos));
  });
});

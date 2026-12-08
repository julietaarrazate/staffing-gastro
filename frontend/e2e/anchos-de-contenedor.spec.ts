import { test, expect, type Page } from "@playwright/test";
import {
  blockExternalHosts,
  injectSession,
  mockEmptyNotifications,
  skipSplash,
} from "./mocks";

/**
 * Anchos de contenedor (auditoría visual, fase K — ver
 * docs/design/DESIGN_TOKENS.md §3.bis).
 *
 * Lo que fija este test es la regla, no un número por pantalla: **el header es
 * el marco y ninguna pantalla lo excede.** Antes no había regla y cada
 * pantalla eligió a mano — medido a 1440px, el contenido arrancaba en cuatro
 * columnas distintas y cuatro pantallas eran más anchas que el propio header,
 * así que el contenido se escapaba del marco.
 *
 * El test existe porque el arreglo por sí solo no evita la recaída: con seis
 * pantallas eligiendo a mano, la séptima vuelve a elegir mal. Acá se entera.
 */

const SESSIONS = {
  worker: {
    id: "u-w",
    email: "w@oido.test",
    full_name: "Juana Pérez",
    role: "worker",
    status: "activo",
    is_active: true,
    is_verified: true,
  },
  employer: {
    id: "u-e",
    email: "e@oido.test",
    full_name: "Bar La Esquina",
    role: "employer",
    status: "activo",
    is_active: true,
    is_verified: true,
  },
} as const;

const RUTAS: Array<[keyof typeof SESSIONS, string]> = [
  // `/feed` pasó a la grilla (ADR-0032, tanda 2): `e2e/compu-grilla-g3.spec.ts` mide su disposición.
  // `/buscar` (como `/map` y `/search`) es mapa de borde a borde en la compu
  // (ADR-0032): su disposición la mide `buscar-suave.spec.ts`.
  // `/my-shifts` y `/shifts` (el Panel) también: son la grilla de la compu
  // (ADR-0032, tanda 2); los mide `compu-panel-candidatos-mis-turnos.spec.ts`.
  // `/chats` y `/support` pasaron a tarjetas (ADR-0033, 2026-12-08): salen de esta lista
  // (medían el marco de 1024 a 1440 px) y su disposición la mide `compu-tarjetas-uso.spec.ts`.
  // «/favorites» ya está en la grilla (ADR-0032): lo mide e2e/favoritos-soporte-suave.spec.ts.
];

async function setup(page: Page, role: keyof typeof SESSIONS) {
  await injectSession(page);
  // La splash de marca tapa la pantalla entera ~1.1s y no tiene contenedor de
  // página: sin esto la medición cae sobre ella, no sobre la pantalla real.
  await skipSplash(page);
  await blockExternalHosts(page);
  // Colección vacía para TODO lo que no se mockea explícitamente: acá no
  // importa el contenido de cada pantalla, importa el ancho de su contenedor,
  // y sin esto las que fallan al pedir datos caen en un estado de error que no
  // tiene el contenedor de página.
  //
  // OJO CON EL ORDEN: Playwright resuelve las rutas al revés (gana la última
  // registrada), así que este catch-all va PRIMERO y las específicas después.
  // Al revés pisa a `/auth/me` y la sesión sale con el rol equivocado.
  await page.route("**/api/v1/**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
      : route.continue()
  );
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(SESSIONS[role]),
    })
  );
}

test.describe("ninguna pantalla se escapa del marco del header", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const [role, ruta] of RUTAS) {
    test(`${ruta} no excede el ancho del header`, async ({ page }) => {
      await setup(page, role);
      await page.goto(ruta);
      // Medir apenas carga da falsos negativos: algunas pantallas montan
      // primero un esqueleto cuyo contenedor todavía no es el definitivo.
      // Se espera a que el `<main>` tenga su contenedor acotado antes de medir.
      await page
        .locator("main .app-container, main [class*='max-w-']")
        .first()
        .waitFor({ state: "attached", timeout: 15_000 });

      // Se compara contra el header REAL, no contra 1024 escrito a mano: si
      // mañana el marco cambia, el test sigue diciendo la verdad en vez de
      // fijar un número que quedó viejo.
      const anchos = await page.evaluate(() => {
        // Desde el 2026-11-30 (ADR-0032) la barra va de borde a borde; las
        // pantallas de esta lista todavía no se migraron a la grilla y viven
        // en el marco de `--app-frame` (1024 px), centradas bajo la barra. Se
        // mide contra el token, no contra un número escrito a mano. (Cuando
        // una pantalla se migre, sale de esta lista y su PR mide la grilla.)
        const frame = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--app-frame")) * 16;
        const header = document.querySelector("header > div");
        const main = document.querySelector("main");
        let contenedor: Element | null = null;
        const walk = (el: Element | null, depth: number) => {
          if (!el || depth > 4 || contenedor) return;
          const cs = getComputedStyle(el);
          if (cs.maxWidth !== "none" && parseFloat(cs.maxWidth) > 200) {
            contenedor = el;
            return;
          }
          for (const c of Array.from(el.children)) walk(c, depth + 1);
        };
        walk(main, 0);
        return {
          marco: header ? Math.round(frame) : null,
          contenido: contenedor
            ? Math.round((contenedor as Element).getBoundingClientRect().width)
            : null,
        };
      });

      expect(anchos.marco, "no se encontró el contenedor del header").not.toBeNull();
      expect(
        anchos.contenido,
        `no se encontró el contenedor de página en ${ruta}`
      ).not.toBeNull();
      expect(anchos.contenido!).toBeLessThanOrEqual(anchos.marco!);
    });
  }
});

/**
 * Pantallas de detalle (auditoría visual 2026-09-24, fase L). El test de
 * arriba sólo mira que nada se escape del marco, y un detalle angosto lo pasa
 * igual: `/companies/[id]` medía 576px a 768 y 896 a 1440, con otra
 * alineación que el header y que la lista de la que venías. Acá la regla es
 * más estricta: el contenedor de un detalle mide **exactamente** uno de los
 * dos anchos del sistema (`--app-frame` o `--app-reading`), nunca uno escrito
 * a mano.
 */
const TICKET = {
  id: "t1",
  user_id: "u-w",
  category: "general",
  subject: "No me llega el mail",
  status: "abierto",
  created_at: "2026-09-20T12:00:00Z",
  updated_at: "2026-09-20T12:00:00Z",
  messages: [
    {
      id: "m1",
      ticket_id: "t1",
      sender_user_id: "u-w",
      body: "Hola, no me llega el mail de confirmación.",
      created_at: "2026-09-20T12:00:00Z",
    },
  ],
};

const DETALLES: Array<{
  role: keyof typeof SESSIONS;
  ruta: string;
  api: string;
  body: unknown;
  ancho: "--app-frame" | "--app-reading";
  /** ADR-0032: la columna de lectura del ticket mide 640 px (40rem), no el token. */
  px?: number;
  /** ADR-0033 (2026-12-08): a 1440 la pantalla es la grilla de tarjetas; la mide `compu-tarjetas-uso.spec.ts`. */
  tarjetasEnCompu?: boolean;
}> = [
  // `/companies/[id]` y `/workers/[id]` pasaron a la grilla (ADR-0032, tanda 2): su disposición la mide `compu-grilla-g3.spec.ts`.
  { role: "worker", ruta: "/support/t1", api: "**/api/v1/support/tickets/t1", body: TICKET, ancho: "--app-reading", px: 640, tarjetasEnCompu: true },
];

test.describe("las pantallas de detalle usan los anchos del sistema", () => {
  for (const viewport of [
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    for (const d of DETALLES) {
      // ADR-0033 (2026-12-08): a 1024 o más ese detalle es la grilla de tarjetas; lo cubre `compu-tarjetas-uso.spec.ts`.
      if (d.tarjetasEnCompu && viewport.width >= 1024) continue;
      test(`${d.ruta} mide ${d.ancho} a ${viewport.width}px`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await setup(page, d.role);
        await page.route(d.api, (route) =>
          route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify(d.body),
          })
        );
        await page.goto(d.ruta);
        // El `h1` sólo existe cuando la pantalla cargó de verdad: el esqueleto
        // y el estado de error no lo tienen, y medir sobre ellos no dice nada.
        await page.locator("main h1").first().waitFor({ timeout: 15_000 });

        const medida = await page.evaluate((token) => {
          const main = document.querySelector("main");
          let contenedor: Element | null = null;
          const walk = (el: Element | null, depth: number) => {
            if (!el || depth > 4 || contenedor) return;
            const cs = getComputedStyle(el);
            if (cs.maxWidth !== "none" && parseFloat(cs.maxWidth) > 200) {
              contenedor = el;
              return;
            }
            for (const c of Array.from(el.children)) walk(c, depth + 1);
          };
          // El ticket mide siempre la columna del hilo (data-testid), no el primer
          // contenedor con max-width que aparezca.
          const columna = document.querySelector("[data-testid=columna-principal]");
          if (columna && token === "--app-reading") contenedor = columna;
          else walk(main, 0);
          const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
          const esperado =
            parseFloat(getComputedStyle(document.documentElement).getPropertyValue(token)) * rem;
          return {
            esperado,
            maxWidth: contenedor ? parseFloat(getComputedStyle(contenedor).maxWidth) : null,
          };
        }, d.ancho);

        expect(medida.maxWidth, `no se encontró el contenedor de ${d.ruta}`).not.toBeNull();
        expect(medida.maxWidth).toBe(d.px ?? medida.esperado);
      });
    }
  }
});

/**
 * La grilla de la compu (ADR-0032, 2026-11-30): la barra de arriba va de borde
 * a borde y su contenido arranca en el margen de la grilla, que crece con la
 * pantalla; en un monitor más ancho que 1920 el contenido se centra en 1792 px.
 */
test.describe("la barra de arriba sigue la grilla de la compu", () => {
  for (const [ancho, margen, contenido] of [
    [768, 24, 720],
    [1024, 32, 960],
    [1280, 40, 1200],
    [1440, 48, 1344],
    [1920, 64, 1792],
    [2560, 384, 1792],
  ] as const) {
    test(`a ${ancho} px la barra mide el ancho entero y el logo arranca a ${margen} px`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 900 });
      await setup(page, "employer");
      await page.goto("/shifts");
      const barra = page.locator("header.barra-compu");
      await expect(barra).toBeVisible();
      const caja = (await barra.boundingBox())!;
      expect(Math.round(caja.x)).toBe(0);
      expect(Math.round(caja.width)).toBe(ancho);
      // 64 px justos: las pantallas de alto fijo descuentan `--chrome-top`.
      expect(Math.round(caja.height)).toBe(64);
      const logo = (await barra.getByRole("link", { name: "Inicio" }).boundingBox())!;
      expect(Math.round(logo.x)).toBe(margen);
      const ultimo = (await barra.getByRole("button", { name: /^Salir/ }).boundingBox())!;
      expect(Math.round(ultimo.x + ultimo.width)).toBe(margen + contenido);
    });
  }
});


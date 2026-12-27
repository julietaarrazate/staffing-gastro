import { test, expect, type Locator, type Page } from "@playwright/test";
import { NO_CONNECTION_MESSAGE } from "../lib/api";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * «Servicios» del panel: el almanaque de vencimientos (lo que vence cada día,
 * cuánto hay que pagar en el mes, por moneda) y el uso y cupo de cada servicio
 * con semáforo (ADR-0030).
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const ADMIN = { id: "admin-1", email: "admin@oido.test", full_name: "Ana Admin", role: "admin", status: "active", is_active: true, is_verified: true };
const medicion = (nombre: string, porcentaje: number, semaforo: string, detalle: string, rotulo?: string) => ({
  nombre,
  rotulo,
  porcentaje,
  detalle,
  al_tope: "se corta hasta el mes que viene; no cobra",
  semaforo,
});
const servicio = (clave: string, nombre: string, semaforo: string, mediciones: unknown[], extra: Record<string, unknown> = {}) => ({
  clave,
  nombre,
  para_que: "Para algo",
  plan: "Gratis",
  panel_url: `https://panel.example/${clave}`,
  medido: true,
  que_mirar: "",
  semaforo,
  mediciones,
  ...extra,
});
const SERVICIOS = [
  servicio("neon", "Neon", "rojo", [
    medicion("Neon, espacio de la base", 41, "verde", "420 de 1024 MB", "espacio"),
    medicion("Neon, horas de cómputo de la base", 96.4, "rojo", "96.4 de 100 horas de cómputo del mes", "cómputo"),
  ]),
  servicio("resend", "Resend", "amarillo", [medicion("Mails de hoy", 82, "amarillo", "78 de 95 mails de hoy (tope propio)", "mails de hoy")]),
  servicio("gemini", "Gemini", "verde", [medicion("Gemini (asistente y «describí el turno»)", 0, "verde", "sin llamadas hoy", "llamadas hoy")]),
  servicio("cloudinary", "Cloudinary", "sin_dato", []),
  servicio("cloudflare", "Cloudflare", "a_mano", [], { medido: false, plan: "Workers Paid, unos USD 5 por mes", que_mirar: "Los pedidos del mes del Worker.", que_mirar_corto: "Los pedidos del mes" }),
  servicio("render", "Render", "a_mano", [], { medido: false, que_mirar: "Las horas gratis del mes.", que_mirar_corto: "Las horas gratis" }),
];

// El día de hoy lo dice el backend (hora de Argentina), no el reloj del navegador.
const HOY = "2026-12-26";
const DESDE = "2025-12-01";
const HASTA = "2028-12-31";
const dos = (n: number) => String(n).padStart(2, "0");
/** Cada día en que cae algo mensual, desde octubre de 2026 hasta el fin del
 *  almanaque. En la app esto lo calcula el backend: la pantalla sólo lee `fechas`. */
const cadaMes = (dia: number) => {
  const fechas: string[] = [];
  for (let anio = 2026, mes = 10; anio < 2029; mes === 12 ? (anio++, (mes = 1)) : mes++) fechas.push(`${anio}-${dos(mes)}-${dos(dia)}`);
  return fechas;
};
const mensual = (id: string, servicio: string, concepto: string, dia: number, importe: string, dias: number) => {
  const fechas = cadaMes(dia);
  return {
    id,
    servicio,
    concepto,
    nota: null,
    vence: fechas[0],
    importe,
    moneda: "USD",
    repite: "mensual",
    proximo: fechas.find((f) => f >= HOY)!,
    dias,
    semaforo: dias <= 7 ? "rojo" : "amarillo",
    fechas,
  };
};
const DOMINIO = {
  id: "v-nic",
  servicio: "NIC Argentina",
  concepto: "Dominio oido.com.ar",
  nota: "Se renueva con la clave fiscal",
  vence: "2026-12-31",
  importe: "9800.00",
  moneda: "ARS",
  repite: "anual",
  proximo: "2026-12-31",
  dias: 5,
  semaforo: "rojo",
  fechas: ["2026-12-31", "2027-12-31", "2028-12-31"],
};
// Un recordatorio: no se repite y no tiene importe.
const REVISAR = {
  id: "v-sentry",
  servicio: "Sentry",
  concepto: "Revisar el plan",
  nota: null,
  vence: "2027-02-15",
  importe: null,
  moneda: "USD",
  repite: "no",
  proximo: "2027-02-15",
  dias: 51,
  semaforo: "verde",
  fechas: ["2027-02-15"],
};
// Como los manda el backend: ordenados por la próxima fecha.
const VENCIMIENTOS = [
  mensual("v-render", "Render", "Servidor", 28, "7.00", 2),
  mensual("v-neon", "Neon", "Base de datos", 28, "5.00", 2),
  mensual("v-cloudflare", "Cloudflare", "La web", 28, "6.20", 2),
  DOMINIO,
  mensual("v-workspace", "Google Workspace", "Correo del equipo", 2, "7.20", 7),
  mensual("v-github", "GitHub Actions", "Minutos de pruebas", 9, "4.00", 14),
  REVISAR,
];

async function panel(page: Page, vencimientos: unknown[], limites: { desde?: string; hasta?: string; hoy?: string; servicios?: unknown[] } = {}) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  // Lo que este spec no simula no sale a la red.
  await page.route("**/api/v1/**", (r) => r.abort());
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/me", (r) => r.fulfill(json(ADMIN)));
  await page.route("**/api/v1/identity/claims/pending/summary**", (r) => r.fulfill(json({ total: 0, oldest_submitted_at: null, waiting_application: 0 })));
  await page.route("**/api/v1/admin/today**", (r) => r.fulfill(json({})));
  await page.route("**/api/v1/support/tickets**", (r) => r.fulfill(json([])));
  await page.route("**/api/v1/admin/servicios", (r) =>
    r.fulfill(
      json({
        aviso_porcentaje: 80,
        critico_porcentaje: 95,
        servicios: limites.servicios ?? SERVICIOS,
        vencimientos,
        hoy: limites.hoy ?? HOY,
        almanaque_desde: limites.desde ?? DESDE,
        almanaque_hasta: limites.hasta ?? HASTA,
      })
    )
  );
}

/** Abre «Servicios» y espera el almanaque. */
async function abrir(page: Page) {
  await page.goto("/admin/servicios");
  await expect(page.getByRole("heading", { name: "Vencimientos", exact: true })).toBeVisible();
  return page.getByTestId("servicios-vencimientos");
}

/** Toca la ficha de un servicio (celular) y devuelve la ficha y su hoja. */
async function abrirFicha(page: Page, clave: string) {
  const ficha = page.getByTestId(`servicio-${clave}`);
  await ficha.click();
  const hoja = page.getByRole("dialog");
  await expect(hoja).toBeVisible();
  return { ficha, hoja };
}

async function cerrarHoja(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

const dosCuadros = (page: Page) =>
  page.evaluate(() => new Promise((listo) => requestAnimationFrame(() => requestAnimationFrame(listo))));

/** El diálogo de siempre es desde 768 px; en el teléfono es la hoja (más abajo). */
const enAncho = (page: Page) => page.setViewportSize({ width: 1280, height: 800 });

/** Los días con vencimientos del mes que se ve (la hoja de verdad, no la que vuela). */
const diasCon = (page: Page, mes: string) => page.locator(`[data-mes="${mes}"] [data-fecha]`);

for (const [nombre, ancho, alto] of [["390", 390, 844], ["1280", 1280, 800]] as const) {
  for (const tema of ["light", "dark"] as const) {
    test(`cada servicio con su semáforo y lo que vence (${nombre}, ${tema})`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: alto });
      await setTheme(page, tema);
      await panel(page, VENCIMIENTOS);
      const vencimientos = await abrir(page);
      await expect(page.getByRole("heading", { name: "Servicios", exact: true })).toBeVisible();

      // El semáforo va con palabras, no sólo con color.
      if (ancho < 768) {
        // En el celular cada servicio es una ficha; el detalle está en su hoja.
        const neonFicha = await abrirFicha(page, "neon");
        await expect(neonFicha.hoja.locator("[data-semaforo]").first()).toHaveText("Al límite");
        await expect(neonFicha.hoja.getByRole("progressbar")).toHaveCount(2);
        await expect(neonFicha.hoja).toContainText("96 %");
        await expect(neonFicha.hoja).toContainText("Si llega al tope, se corta hasta el mes que viene; no cobra.");
        await cerrarHoja(page);
        await expect((await abrirFicha(page, "resend")).hoja.locator("[data-semaforo]").first()).toHaveText("Cerca del tope");
        await cerrarHoja(page);
        await expect((await abrirFicha(page, "gemini")).hoja.locator("[data-semaforo]").first()).toHaveText("Bien");
        await cerrarHoja(page);
        // Se mide, pero ahora no hay lectura: no se pinta de verde.
        const sinLectura = (await abrirFicha(page, "cloudinary")).hoja;
        await expect(sinLectura).toContainText("Sin lectura");
        await expect(sinLectura).toContainText("Ahora no se pudo leer el uso");
        await cerrarHoja(page);
        // Cloudflare es pago y se mira en su panel.
        await expect(page.getByTestId("servicios-a-mano").getByTestId("servicio-cloudflare")).toBeVisible();
        const cloudflare = (await abrirFicha(page, "cloudflare")).hoja;
        await expect(cloudflare).toContainText("Workers Paid");
        await expect(cloudflare).toContainText("Se mira a mano");
        await expect(cloudflare.getByRole("link", { name: "Abrir el panel de Cloudflare" })).toHaveAttribute("href", "https://panel.example/cloudflare");
        await cerrarHoja(page);
      } else {
        const neon = page.getByTestId("servicios-medidos").getByTestId("servicio-neon");
        await expect(neon.locator("[data-semaforo]").first()).toHaveText("Al límite");
        await expect(neon.getByRole("progressbar")).toHaveCount(2);
        await expect(neon).toContainText("96 %");
        await expect(neon).toContainText("Si llega al tope, se corta hasta el mes que viene; no cobra.");
        await expect(page.getByTestId("servicio-resend").locator("[data-semaforo]").first()).toHaveText("Cerca del tope");
        await expect(page.getByTestId("servicio-gemini").locator("[data-semaforo]").first()).toHaveText("Bien");
        // Se mide, pero ahora no hay lectura: no se pinta de verde.
        await expect(page.getByTestId("servicio-cloudinary")).toContainText("Sin lectura");
        await expect(page.getByTestId("servicio-cloudinary")).toContainText("Ahora no se pudo leer el uso");
        // Cloudflare es pago y se mira en su panel.
        const cloudflare = page.getByTestId("servicios-a-mano").getByTestId("servicio-cloudflare");
        await expect(cloudflare).toContainText("Workers Paid");
        await expect(cloudflare).toContainText("Se mira a mano");
        await expect(cloudflare.getByRole("link", { name: "Abrir el panel de Cloudflare" })).toHaveAttribute("href", "https://panel.example/cloudflare");
      }

      // El almanaque abre en el mes de hoy, con un botón por cada día que tiene vencimientos.
      await expect(vencimientos.getByRole("heading", { name: "Diciembre 2026" })).toBeVisible();
      await expect(diasCon(page, "2026-12")).toHaveCount(4);
      await expect(vencimientos.getByRole("button", { name: "Lunes 28 de diciembre, 3 vencimientos", exact: true })).toBeVisible();
      await expect(vencimientos.getByRole("button", { name: "Jueves 31 de diciembre, 1 vencimiento", exact: true })).toBeVisible();
      // Lo que ya pasó se dice con palabras (además de ir apagado y con tilde).
      await expect(vencimientos.getByRole("button", { name: "Miércoles 2 de diciembre, 1 vencimiento, ya pasó", exact: true })).toBeVisible();
      await expect(vencimientos.getByRole("button", { name: "Miércoles 9 de diciembre, 1 vencimiento, ya pasó", exact: true })).toBeVisible();
      // Hoy es el que dice el backend.
      await expect(vencimientos.locator('[aria-current="date"]')).toHaveText("26 (hoy)");

      // «Próximos»: cada vencimiento en su próxima fecha, agrupado por mes.
      const esteMes = vencimientos.getByRole("region", { name: "Este mes" }).getByRole("listitem");
      await expect(esteMes).toHaveCount(4);
      await expect(esteMes.nth(0)).toContainText("Render");
      await expect(esteMes.nth(0)).toContainText("Servidor · Mensual");
      await expect(esteMes.nth(0)).toContainText("Lunes 28 de diciembre");
      await expect(esteMes.nth(0)).toContainText("Vence en 2 días");
      await expect(esteMes.nth(0)).toContainText("USD 7");
      await expect(esteMes.nth(3)).toContainText("NIC Argentina");
      await expect(esteMes.nth(3)).toContainText("Dominio oido.com.ar · Anual");
      await expect(esteMes.nth(3)).toContainText("Vence en 5 días");
      await expect(esteMes.nth(3)).toContainText("Se renueva con la clave fiscal");
      await expect(esteMes.nth(3)).toContainText("$ 9.800");
      await expect(vencimientos.getByRole("region", { name: "Enero" }).getByRole("listitem")).toHaveCount(2);
      // El recordatorio no lleva importe ni «Mensual / Anual».
      const febrero = vencimientos.getByRole("region", { name: "Febrero" }).getByRole("listitem");
      await expect(febrero).toHaveCount(1);
      await expect(febrero).toContainText("Revisar el plan");
      await expect(febrero).not.toContainText(/USD|\$|Mensual|Anual/);

      const sobra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(sobra).toBeLessThanOrEqual(0);
      if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/admin-servicios_${nombre}_${tema}.png`, fullPage: true });
    });
  }
}

test("tocar un día lista cada servicio con su importe; se cierra con Escape y tocando afuera", async ({ page }) => {
  await panel(page, VENCIMIENTOS);
  const vencimientos = await abrir(page);
  const dia = vencimientos.getByRole("button", { name: "Lunes 28 de diciembre, 3 vencimientos", exact: true });
  await expect(dia).toHaveAttribute("aria-expanded", "false");
  await dia.click();
  await expect(dia).toHaveAttribute("aria-expanded", "true");
  const tarjeta = page.getByRole("dialog", { name: "Lunes 28 de diciembre" });
  await expect(tarjeta).toBeVisible();
  // Arriba, el total del día; abajo, cada servicio con lo suyo.
  await expect(tarjeta).toContainText("USD 18,20");
  const renglones = tarjeta.getByRole("button");
  await expect(renglones).toHaveCount(3);
  await expect(renglones.nth(0)).toContainText("Render");
  await expect(renglones.nth(0)).toContainText("Servidor · Mensual");
  await expect(renglones.nth(0)).toContainText("USD 7");
  await expect(renglones.nth(1)).toContainText("Neon");
  await expect(renglones.nth(1)).toContainText("USD 5");
  await expect(renglones.nth(2)).toContainText("Cloudflare");
  await expect(renglones.nth(2)).toContainText("USD 6,20");
  if (process.env.CAPTURAS) {
    await page.waitForTimeout(700); // que terminen de entrar los renglones
    await page.screenshot({ path: `${process.env.CAPTURAS}/admin-servicios_dia_390_light.png` });
  }

  // Escape la cierra y devuelve el foco al día.
  await page.keyboard.press("Escape");
  await expect(tarjeta).toHaveCount(0);
  await expect(dia).toHaveAttribute("aria-expanded", "false");
  await expect(dia).toBeFocused();

  // Tocar afuera también.
  await dia.click();
  await expect(tarjeta).toBeVisible();
  await vencimientos.getByRole("heading", { name: "Vencimientos", exact: true }).click();
  await expect(tarjeta).toHaveCount(0);

  // Un día que ya pasó lo dice en cada renglón.
  await vencimientos.getByRole("button", { name: /^Miércoles 2 de diciembre/ }).click();
  const pasado = page.getByRole("dialog", { name: "Miércoles 2 de diciembre" });
  await expect(pasado.getByRole("button")).toHaveCount(1);
  await expect(pasado.getByRole("button")).toContainText("Google Workspace");
  await expect(pasado.getByRole("button")).toContainText("ya pasó");
  await expect(pasado.getByRole("button")).toContainText("USD 7,20");
});

// El servicio se escribe a mano: en producción hay uno guardado como «render» (Julieta, 2026-12-26).
test("un servicio escrito en minúscula lleva igual su ícono", async ({ page }) => {
  await panel(page, [mensual("v-render", "render", "Servidor", 28, "7.00", 2)]);
  const vencimientos = await abrir(page);
  const dia = vencimientos.getByRole("button", { name: /^Lunes 28 de diciembre/ });
  // La ficha es el primer `span` de la pila: el dibujo de la marca, no la inicial.
  await expect(dia.locator("span[aria-hidden] svg")).toHaveCount(1);
  await expect(dia).not.toContainText(/R/);
});

// Se mide el aire y no la posición: cuánto entra en un renglón cambia de un
// navegador a otro por un par de píxeles (pasó en GitHub el 26/12).
test("a 390 px, la fecha de cada renglón y su pastilla entran en un renglón, con aire", async ({ page }) => {
  await panel(page, [
    // El caso más ancho: fecha larga, importe largo y la pastilla de tres cifras.
    { ...mensual("v-largo", "Render", "Servidor", 30, "1250.50", 278), proximo: "2026-09-30", vence: "2026-09-30" },
    mensual("v-corto", "Neon", "Base", 2, "5.00", 7),
  ]);
  await abrir(page);
  await page.evaluate(() => document.fonts.ready);
  const renglones = page.getByTestId("servicios-vencimientos").locator("li > button");
  await expect(renglones.first()).toContainText("Miércoles 30 de septiembre");
  await expect(renglones.first().getByText("mié 30 sep", { exact: true })).toBeVisible();
  await expect(renglones.first()).toContainText("USD 1.250,50");
  const medidas = await renglones.evaluateAll((botones) =>
    botones.map((boton) => {
      const fila = boton.querySelector<HTMLElement>("[data-semaforo]")!.parentElement!;
      // Lo que se ve de la fecha y la pastilla (lo que es sólo para lectores mide 1 px).
      const partes = [...fila.childNodes]
        .map((nodo) => {
          if (nodo instanceof Element) return nodo.getBoundingClientRect();
          const rango = document.createRange();
          rango.selectNode(nodo);
          return rango.getBoundingClientRect();
        })
        .filter((c) => c.width > 2);
      const usado = partes.reduce((suma, c) => suma + c.width, 0) + 6 * (partes.length - 1);
      const centros = partes.map((c) => c.y + c.height / 2);
      return {
        partes: partes.length,
        desfase: Math.max(...centros) - Math.min(...centros),
        aire: fila.getBoundingClientRect().width - usado,
        alto: boton.getBoundingClientRect().height,
      };
    }),
  );
  for (const m of medidas) {
    expect(m.partes).toBe(2);
    expect(m.desfase).toBeLessThan(3);
    expect(m.aire).toBeGreaterThanOrEqual(12);
  }
  expect(medidas[0].alto).toBe(medidas[1].alto);
});

// En el teléfono el mes entero y los próximos se ven sin desplazar (Julieta, 2026-12-26).
for (const [mes, hoy, filas] of [["cinco semanas", HOY, 2], ["seis semanas", "2027-05-02", 1]] as const) {
  test(`a 390 × 844, con un mes de ${mes}, se ven el almanaque y ${filas} de «Próximos»`, async ({ page }) => {
    await panel(page, [
      mensual("v-workspace", "Google Workspace", "Correo del equipo", 2, "5.88", 7),
      { ...DOMINIO, nota: null },
    ], { hoy });
    await abrir(page);
    await page.evaluate(() => document.fonts.ready);
    const tope = (await page.locator(".barra-app").boundingBox())!.y;
    const renglones = page.getByTestId("servicios-vencimientos").locator("li > button");
    const caja = (await renglones.nth(filas - 1).boundingBox())!;
    expect(caja.y + caja.height).toBeLessThanOrEqual(tope);
    // Lo que se toca no se achicó de más.
    const dia = (await page.locator("[data-mes] [data-fecha]").first().boundingBox())!;
    expect(dia.height).toBeGreaterThanOrEqual(44);
  });
}

test("a 320 px, con dos vencimientos el mismo día, las siete columnas miden igual y entran", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await panel(page, [mensual("v-linear", "Linear", "Equipo", 28, "12.00", 2), mensual("v-neon", "Neon", "Base", 28, "5.00", 2)]);
  const vencimientos = await abrir(page);
  await page.evaluate(() => document.fonts.ready);
  const dias = vencimientos.locator('[class*="dias"]').first();
  const medidas = await dias.evaluate((d) => {
    // Sólo los días: adentro vive también el globo que se abre al tocar uno.
    const cajas = [...d.children].filter((c) => /_dia(\s|$)/.test(c.className)).map((c) => c.getBoundingClientRect());
    const anchos = cajas.map((c) => c.width);
    return {
      sobra: Math.max(...cajas.map((c) => c.right)) - d.getBoundingClientRect().right,
      diferencia: Math.max(...anchos) - Math.min(...anchos),
      cuantos: anchos.length,
    };
  });
  expect(medidas.cuantos).toBeGreaterThanOrEqual(28);
  expect(medidas.sobra).toBeLessThanOrEqual(1);
  expect(medidas.diferencia).toBeLessThanOrEqual(1);
});

test("a 320 px dos totales largos no pisan el título", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await panel(page, [
    mensual("v-linear", "Linear", "Equipo", 28, "1234.56", 2),
    { ...DOMINIO, importe: "1250000.00" },
  ]);
  const vencimientos = await abrir(page);
  await page.evaluate(() => document.fonts.ready);
  // Se mide la letra, no la caja del renglón.
  const letra = (l: Locator) =>
    l.evaluate((el) => {
      const rango = document.createRange();
      rango.selectNodeContents(el);
      const r = rango.getBoundingClientRect();
      return { izq: r.left, der: r.right, arriba: r.top, abajo: r.bottom };
    });
  const titulo = await letra(vencimientos.getByRole("heading", { name: "Vencimientos", exact: true }));
  for (const moneda of ["USD", "ARS"]) {
    const total = await letra(vencimientos.locator(`[data-moneda="${moneda}"] b`));
    const seCruzan = total.izq < titulo.der && total.der > titulo.izq && total.arriba < titulo.abajo && total.abajo > titulo.arriba;
    expect(seCruzan, `${moneda} sobre el título`).toBe(false);
    expect(total.der).toBeLessThanOrEqual(320);
  }
});

test("Google, Linear y Claude llevan su ícono, no la inicial", async ({ page }) => {
  await panel(page, [
    mensual("v-workspace", "Google Workspace", "Correo del equipo", 28, "5.88", 2),
    mensual("v-linear", "Linear", "Equipo", 29, "8.00", 3),
    mensual("v-claude", "Claude", "Plan", 30, "20.00", 4),
  ]);
  const vencimientos = await abrir(page);
  for (const dia of [28, 29, 30]) {
    const boton = vencimientos.locator(`[data-mes="2026-12"] [data-fecha="2026-12-${dia}"]`);
    await expect(boton.locator("span[aria-hidden] svg")).toHaveCount(1);
  }
});

// Con la página agrandada con dos dedos, el dedo de costado mueve la vista, no la hoja. El
// Chromium de las pruebas no corre la vista con un toque simulado: se mide que el navegador
// tenga permiso (`touch-action`) y que el gesto no arranque.
test.describe("con la página agrandada con dos dedos", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("arrastrar de costado no pasa de mes y la vista se puede correr", async ({ page }) => {
    await panel(page, VENCIMIENTOS);
    const vencimientos = await abrir(page);
    const taco = page.locator("[data-mes]").first().locator("..");
    await expect(taco).toHaveCSS("touch-action", "pan-y pinch-zoom");
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
    await expect(taco).toHaveCSS("touch-action", "auto");
    await taco.locator("h3").first().scrollIntoViewIfNeeded();
    // El toque se mide dentro de lo que se ve (agrandado, la mitad de la pantalla).
    const y = await page.evaluate(() => {
      const caja = document.querySelector("[data-mes] h3")!.getBoundingClientRect();
      const vista = window.visualViewport!;
      return Math.min(Math.max(caja.top + caja.height / 2 - vista.offsetTop, 40), vista.height - 40);
    });
    const tocar = (type: "touchStart" | "touchMove" | "touchEnd", x?: number) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y }] });
    await tocar("touchStart", 175);
    for (let x = 165; x >= 25; x -= 10) await tocar("touchMove", x);
    await tocar("touchEnd");
    await page.waitForTimeout(100);
    await expect(page.getByTestId("hoja-que-vuela")).toHaveCount(0);
    await expect(vencimientos.getByRole("heading", { name: "Diciembre 2026" })).toBeVisible();
  });
});

test("pesos y dólares se muestran por separado, nunca sumados", async ({ page }) => {
  await panel(page, VENCIMIENTOS);
  const vencimientos = await abrir(page);
  // De hoy en adelante: los tres del 28 (en dólares) y el dominio del 31 (en pesos).
  await expect(vencimientos.getByText("En diciembre te quedan 4 vencimientos por")).toBeVisible();
  const montos = vencimientos.locator("[data-moneda]");
  await expect(montos).toHaveCount(2);
  await expect(vencimientos.locator('[data-moneda="USD"]')).toHaveText("USD 18,20en dólares");
  await expect(vencimientos.locator('[data-moneda="ARS"]')).toHaveText("$ 9.800en pesos");
  // El día del dominio: sólo pesos.
  await vencimientos.getByRole("button", { name: /^Jueves 31 de diciembre/ }).click();
  const tarjeta = page.getByRole("dialog", { name: "Jueves 31 de diciembre" });
  await expect(tarjeta).toContainText("$ 9.800");
  await expect(tarjeta).not.toContainText("USD");
});

test("cambiar de mes cambia la frase y el total, y lo mensual aparece en el mes siguiente", async ({ page }) => {
  await panel(page, VENCIMIENTOS);
  const vencimientos = await abrir(page);
  await vencimientos.getByRole("button", { name: "Mes siguiente" }).click();
  // La hoja se pasa: mientras vuela es una copia para mirar, que ni se lee ni se toca.
  await expect(page.getByTestId("hoja-que-vuela")).toHaveCount(1);
  await expect(page.getByTestId("hoja-que-vuela")).toHaveAttribute("aria-hidden", "true");
  await expect(vencimientos.getByRole("heading", { name: "Enero 2027" })).toBeVisible();
  await expect(page.getByTestId("hoja-que-vuela")).toHaveCount(0);

  // Enero entero: los tres del 28, el correo del 2 y los minutos del 9. El dominio es anual: no está.
  await expect(vencimientos.getByText("En enero tenés 5 vencimientos por")).toBeVisible();
  await expect(vencimientos.locator("[data-moneda]")).toHaveCount(1);
  await expect(vencimientos.locator('[data-moneda="USD"]')).toHaveText("USD 29,40en dólares");
  await expect(diasCon(page, "2027-01")).toHaveCount(3);
  await expect(vencimientos.getByRole("button", { name: "Jueves 28 de enero, 3 vencimientos", exact: true })).toBeVisible();
  await expect(vencimientos.getByRole("button", { name: "Sábado 2 de enero, 1 vencimiento", exact: true })).toBeVisible();

  // Febrero suma el recordatorio, que no tiene importe.
  await vencimientos.getByRole("button", { name: "Mes siguiente" }).click();
  await expect(vencimientos.getByRole("heading", { name: "Febrero 2027" })).toBeVisible();
  await expect(vencimientos.getByText("En febrero tenés 6 vencimientos (1 sin importe) por")).toBeVisible();
  await expect(vencimientos.locator('[data-moneda="USD"]')).toHaveText("USD 29,40en dólares");
  await expect(page.getByTestId("hoja-que-vuela")).toHaveCount(0);

  // Y para atrás hace el camino inverso hasta un mes que ya pasó.
  for (const mes of ["Enero 2027", "Diciembre 2026", "Noviembre 2026"]) {
    await vencimientos.getByRole("button", { name: "Mes anterior" }).click();
    await expect(vencimientos.getByRole("heading", { name: mes })).toBeVisible();
    await expect(page.getByTestId("hoja-que-vuela")).toHaveCount(0);
  }
  await expect(vencimientos.getByText("En noviembre tuviste 5 vencimientos por")).toBeVisible();
  await expect(vencimientos.locator('[data-moneda="USD"]')).toHaveText("USD 29,40en dólares");
});

test("mientras la hoja está en el aire no se abre ningún día: no queda una tarjeta colgada sobre otro mes", async ({ page }) => {
  await panel(page, VENCIMIENTOS);
  const vencimientos = await abrir(page);
  await vencimientos.getByRole("button", { name: "Mes anterior" }).click();
  await expect(page.getByTestId("hoja-que-vuela")).toHaveCount(1);
  // La hoja de abajo todavía es diciembre y sus días se pueden tocar.
  await vencimientos.getByRole("button", { name: "Lunes 28 de diciembre, 3 vencimientos", exact: true }).dispatchEvent("click");
  await expect(vencimientos.getByRole("heading", { name: "Noviembre 2026" })).toBeVisible();
  await expect(page.getByTestId("hoja-que-vuela")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("con un backend anterior, sin los datos del almanaque, la pantalla no se cae", async ({ page }) => {
  await panel(page, []);
  // Como contestaba antes de este cambio: sin `hoy`, sin límites y sin fechas.
  await page.route("**/api/v1/admin/servicios", (r) =>
    r.fulfill(
      json({
        aviso_porcentaje: 80,
        critico_porcentaje: 95,
        servicios: SERVICIOS,
        vencimientos: [{ id: "v-viejo", servicio: "Render", concepto: "Servidor", vence: "2026-12-31", nota: null, dias: 5, semaforo: "rojo" }],
      })
    )
  );
  await page.goto("/admin/servicios");
  await expect(page.getByTestId("servicios-medidos")).toBeVisible();
  await expect(page.getByTestId("servicios-vencimientos").getByRole("status")).toHaveText(
    "Los vencimientos se están actualizando. Volvé a entrar en un minuto."
  );
  await expect(page.getByRole("heading", { name: "Vencimientos", exact: true })).toHaveCount(0);
});

test("las flechas se apagan al llegar a los límites del almanaque", async ({ page }) => {
  await panel(page, VENCIMIENTOS, { desde: "2026-12-01", hasta: "2027-01-31" });
  const vencimientos = await abrir(page);
  const anterior = vencimientos.getByRole("button", { name: "Mes anterior" });
  const siguiente = vencimientos.getByRole("button", { name: "Mes siguiente" });
  await expect(anterior).toBeDisabled();
  await expect(siguiente).toBeEnabled();
  await siguiente.click();
  await expect(vencimientos.getByRole("heading", { name: "Enero 2027" })).toBeVisible();
  await expect(page.getByTestId("hoja-que-vuela")).toHaveCount(0);
  await expect(siguiente).toBeDisabled();
  await expect(anterior).toBeEnabled();
});

// Pasar la hoja con el dedo (o el mouse): a la izquierda, el mes que sigue (Julieta, 2026-12-26).
/** Arrastra sobre la hoja, desde el centro, `dx`/`dy` px en varios pasos. `aMitad` corre antes de soltar. */
async function arrastrar(page: Page, dx: number, dy = 0, aMitad?: () => Promise<void>) {
  const dias = page.locator("[data-mes] [data-fecha]").first().locator("..");
  await dias.scrollIntoViewIfNeeded();
  const caja = (await dias.boundingBox())!;
  const x = caja.x + caja.width / 2;
  const y = caja.y + caja.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await aMitad?.();
  await page.mouse.up();
}

test("arrastrar la hoja de costado pasa de mes, y la hoja sigue al dedo", async ({ page }) => {
  await panel(page, VENCIMIENTOS);
  const vencimientos = await abrir(page);
  const mes = (nombre: string) => vencimientos.getByRole("heading", { name: nombre });
  const vuela = page.getByTestId("hoja-que-vuela");

  await arrastrar(page, -180, 0, async () => {
    // Todavía apoyado: la hoja ya está en el aire.
    await expect(vuela).toHaveCount(1);
  });
  await expect(vuela).toHaveCount(0);
  await expect(mes("Enero 2027")).toBeVisible();
  await expect(vencimientos).toContainText("En enero tenés");

  await arrastrar(page, 180);
  await expect(vuela).toHaveCount(0);
  await expect(mes("Diciembre 2026")).toBeVisible();
  await expect(vencimientos).toContainText("En diciembre te quedan");

  // Las flechas siguen como estaban.
  await vencimientos.getByRole("button", { name: "Mes siguiente" }).click();
  await expect(vuela).toHaveCount(0);
  await expect(mes("Enero 2027")).toBeVisible();
});

// Para adelante, lo de abajo se redibuja con el mes nuevo apenas arranca el gesto: el día en
// el que se apoyó el dedo deja de existir. Con el dedo de verdad (toque del navegador, no mouse).
test.describe("con el dedo", () => {
  test.use({ hasTouch: true });

  test("un arrastre largo que empieza en un día no se pierde cuando la hoja se redibuja", async ({ page }) => {
    await panel(page, VENCIMIENTOS);
    const vencimientos = await abrir(page);
    const dia = vencimientos.getByRole("button", { name: "Lunes 28 de diciembre, 3 vencimientos", exact: true });
    await dia.scrollIntoViewIfNeeded();
    const caja = (await dia.boundingBox())!;
    const [x, y] = [Math.min(caja.x + caja.width / 2, 330), caja.y + caja.height / 2];
    const cdp = await page.context().newCDPSession(page);
    const tocar = (type: "touchStart" | "touchMove" | "touchEnd", px?: number) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: px === undefined ? [] : [{ x: px, y }] });
    await tocar("touchStart", x);
    // Primero apenas: ya arrancó el gesto (y cambió el contenido) y todavía no alcanza para pasar.
    for (let dx = 4; dx <= 20; dx += 4) await tocar("touchMove", x - dx);
    await expect(page.getByTestId("hoja-que-vuela")).toHaveCount(1);
    await expect(page.locator('[data-mes="2027-01"]')).toHaveCount(1);
    for (let dx = 30; dx <= 200; dx += 10) await tocar("touchMove", x - dx);
    await tocar("touchEnd");
    await expect(page.getByTestId("hoja-que-vuela")).toHaveCount(0);
    await expect(vencimientos.getByRole("heading", { name: "Enero 2027" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});

test("un toque, un arrastre vertical o uno que se arrepiente no cambian de mes", async ({ page }) => {
  await panel(page, VENCIMIENTOS);
  const vencimientos = await abrir(page);
  const vuela = page.getByTestId("hoja-que-vuela");
  const quieto = async () => {
    await expect(vuela).toHaveCount(0);
    await expect(vencimientos.getByRole("heading", { name: "Diciembre 2026" })).toBeVisible();
  };
  await arrastrar(page, -8);
  await quieto();
  await arrastrar(page, -40, -120);
  await quieto();
  // Poco recorrido y sin latigazo: la hoja vuelve a su lugar.
  await arrastrar(page, -40, 0, () => page.waitForTimeout(200));
  await quieto();
  await expect(vencimientos).toContainText("En diciembre te quedan");

  // Un movimiento de 8 px sobre un día sigue siendo tocarlo.
  const dia = vencimientos.getByRole("button", { name: "Lunes 28 de diciembre, 3 vencimientos", exact: true });
  await dia.scrollIntoViewIfNeeded();
  const caja = (await dia.boundingBox())!;
  await page.mouse.move(caja.x + 20, caja.y + 20);
  await page.mouse.down();
  await page.mouse.move(caja.x + 28, caja.y + 20);
  await page.mouse.up();
  await expect(page.getByRole("dialog", { name: "Lunes 28 de diciembre" })).toBeVisible();
});

test("apretar una flecha y correrse unos píxeles sigue siendo apretarla", async ({ page }) => {
  await panel(page, VENCIMIENTOS);
  const vencimientos = await abrir(page);
  const flecha = vencimientos.getByRole("button", { name: "Mes siguiente" });
  await flecha.scrollIntoViewIfNeeded();
  const caja = (await flecha.boundingBox())!;
  const x = caja.x + caja.width / 2 - 6;
  const y = caja.y + caja.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 13, y, { steps: 4 });
  await page.mouse.up();
  await expect(vencimientos.getByRole("heading", { name: "Enero 2027" })).toBeVisible();
});

test("la tarjeta del día no hereda el «no seleccionar» de la hoja", async ({ page }) => {
  await panel(page, VENCIMIENTOS);
  const vencimientos = await abrir(page);
  await vencimientos.getByRole("button", { name: "Lunes 28 de diciembre, 3 vencimientos", exact: true }).click();
  const tarjeta = page.getByRole("dialog", { name: "Lunes 28 de diciembre" });
  await expect(tarjeta).toBeVisible();
  expect(await tarjeta.evaluate((el) => getComputedStyle(el).userSelect)).toBe("text");
});

test("en el límite del almanaque, arrastrar hacia ese lado no hace nada", async ({ page }) => {
  await panel(page, VENCIMIENTOS, { desde: HOY });
  const vencimientos = await abrir(page);
  await arrastrar(page, 180);
  await expect(page.getByTestId("hoja-que-vuela")).toHaveCount(0);
  await expect(vencimientos.getByRole("heading", { name: "Diciembre 2026" })).toBeVisible();
});

test.describe("con «reducir movimiento»", () => {
  test.use({ reducedMotion: "reduce" });

  test("arrastrar cambia de mes sin la hoja que vuela", async ({ page }) => {
    await panel(page, VENCIMIENTOS);
    const vencimientos = await abrir(page);
    await arrastrar(page, -180, 0, async () => {
      await expect(page.getByTestId("hoja-que-vuela")).toHaveCount(0);
    });
    await expect(vencimientos.getByRole("heading", { name: "Enero 2027" })).toBeVisible();
  });

  test("el cambio de mes es inmediato, sin la hoja que vuela", async ({ page }) => {
    await panel(page, VENCIMIENTOS);
    const vencimientos = await abrir(page);
    await vencimientos.getByRole("button", { name: "Mes siguiente" }).click();
    // Sin esperar nada: en el mismo instante ya está el mes nuevo, con su frase y su total.
    const enSeguida = await page.evaluate(() => ({
      vuela: document.querySelectorAll('[data-testid="hoja-que-vuela"]').length,
      mes: document.querySelector("[data-mes]")?.getAttribute("data-mes"),
      texto: document.querySelector('[data-testid="servicios-vencimientos"]')?.textContent ?? "",
    }));
    expect(enSeguida.vuela).toBe(0);
    expect(enSeguida.mes).toBe("2027-01");
    expect(enSeguida.texto).toContain("En enero tenés 5 vencimientos por");
    expect(enSeguida.texto).toContain("USD 29,40");
    await expect(vencimientos.getByRole("heading", { name: "Enero 2027" })).toBeVisible();
  });
});

test("sin vencimientos el almanaque se ve igual, vacío, con la invitación a cargar", async ({ page }) => {
  await panel(page, []);
  const vencimientos = await abrir(page);
  await expect(vencimientos.getByRole("heading", { name: "Diciembre 2026" })).toBeVisible();
  await expect(vencimientos.getByText("En diciembre no te queda ningún vencimiento")).toBeVisible();
  await expect(diasCon(page, "2026-12")).toHaveCount(0);
  await expect(vencimientos.getByText("Todavía no hay vencimientos")).toBeVisible();
  await expect(vencimientos.getByRole("button", { name: "Cargar un vencimiento" })).toBeVisible();
});

test("lo que no se repite y ya pasó no cuenta en el mes y queda en «Próximos» dicho con palabras", async ({ page }) => {
  const vencido = { ...REVISAR, id: "v-vencido", vence: "2026-12-23", proximo: "2026-12-23", dias: -3, semaforo: "rojo", fechas: ["2026-12-23"] };
  await panel(page, [vencido]);
  const vencimientos = await abrir(page);
  await expect(vencimientos.getByText("En diciembre no te queda ningún vencimiento")).toBeVisible();
  // En la grilla tampoco: el día no lleva tilde ni se lee «ya pasó», y su tarjeta dice «ya venció».
  const dia = vencimientos.getByRole("button", { name: "Miércoles 23 de diciembre, 1 vencimiento, ya venció", exact: true });
  await expect(dia).toBeVisible();
  await expect(dia.locator("svg[data-tilde]")).toHaveCount(0);
  await dia.click();
  const tarjeta = page.getByRole("dialog", { name: "Miércoles 23 de diciembre" });
  await expect(tarjeta).toContainText("ya venció");
  await expect(tarjeta.locator("svg[data-tilde]")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(tarjeta).toHaveCount(0);
  const fila = vencimientos.getByRole("region", { name: "Este mes" }).getByRole("listitem");
  await expect(fila).toHaveCount(1);
  await expect(fila).toContainText("Miércoles 23 de diciembre");
  await expect(fila).toContainText("Venció hace 3 días");
  // La app no sabe si se pagó: no lo da por hecho. Sigue marcado como lo que
  // apura (no apagado ni con tilde) y arriba no queda tapado por «Nada».
  await expect(fila.locator('[data-semaforo="rojo"]')).toHaveText("Venció hace 3 días");
  await expect(fila.locator("svg[data-tilde]")).toHaveCount(0);
  await expect(vencimientos.getByText("Además hay 1 que ya venció: está abajo, en «Próximos».")).toBeVisible();
});

test("cargar un vencimiento manda importe, moneda y repetición, y vuelve a leer la lista", async ({ page }) => {
  await enAncho(page);
  await panel(page, []);
  let enviado: unknown = null;
  await page.route("**/api/v1/admin/servicios/vencimientos", async (r) => {
    enviado = r.request().postDataJSON();
    await r.fulfill(json(DOMINIO, 201));
  });
  await abrir(page);
  await page.getByRole("button", { name: "Cargar un vencimiento" }).click();
  const dialogo = page.getByRole("dialog", { name: "Cargar vencimiento" });
  // Se elige de la lista del catálogo; «Otro» deja escribir uno que no esté.
  await expect(dialogo.getByLabel("Servicio").locator("option")).toHaveText([
    "Elegí un servicio", "Neon", "Resend", "Gemini", "Cloudinary", "Cloudflare", "Render", "Otro",
  ]);
  // Por defecto: en dólares y sin repetirse.
  await expect(dialogo.getByLabel("Moneda")).toHaveValue("USD");
  await expect(dialogo.getByLabel("Se repite")).toHaveValue("no");
  await expect(dialogo.getByLabel("Se repite").locator("option")).toHaveText(["No", "Todos los meses", "Todos los años"]);
  await dialogo.getByLabel("Servicio").selectOption("Otro");
  await dialogo.getByLabel("¿Cuál?").fill("NIC Argentina");
  await dialogo.getByLabel("Qué vence").fill("Dominio oido.com.ar");
  await dialogo.getByLabel("Fecha de vencimiento").fill("2027-07-07");
  await dialogo.getByLabel("Importe (opcional)").fill("12.500");
  await dialogo.getByLabel("Moneda").selectOption("Pesos");
  await dialogo.getByLabel("Se repite").selectOption("Todos los años");
  if (process.env.CAPTURAS) {
    await page.waitForTimeout(600); // que termine de entrar el diálogo
    await page.screenshot({ path: `${process.env.CAPTURAS}/admin-servicios_dialogo_1280_light.png` });
  }
  await dialogo.getByRole("button", { name: "Guardar" }).click();
  await expect(dialogo).toHaveCount(0);
  expect(enviado).toEqual({
    servicio: "NIC Argentina",
    concepto: "Dominio oido.com.ar",
    vence: "2027-07-07",
    nota: null,
    importe: "12500.00",
    moneda: "ARS",
    repite: "anual",
  });
});

test("cargar un vencimiento de un servicio de la lista no pide escribirlo, y sin importe es un recordatorio", async ({ page }) => {
  await enAncho(page);
  await panel(page, []);
  let enviado: unknown = null;
  await page.route("**/api/v1/admin/servicios/vencimientos", async (r) => {
    enviado = r.request().postDataJSON();
    await r.fulfill(json(REVISAR, 201));
  });
  await abrir(page);
  await page.getByRole("button", { name: "Cargar un vencimiento" }).click();
  const dialogo = page.getByRole("dialog", { name: "Cargar vencimiento" });
  await dialogo.getByLabel("Servicio").selectOption("Neon");
  await expect(dialogo.getByLabel("¿Cuál?")).toHaveCount(0);
  await dialogo.getByLabel("Qué vence").fill("Plan Neon");
  await dialogo.getByLabel("Fecha de vencimiento").fill("2027-07-07");
  await dialogo.getByRole("button", { name: "Guardar" }).click();
  await expect(dialogo).toHaveCount(0);
  // Los tres van siempre, aunque no se toquen.
  expect(enviado).toEqual({ servicio: "Neon", concepto: "Plan Neon", vence: "2027-07-07", nota: null, importe: null, moneda: "USD", repite: "no" });
});

test("un importe con decimales se manda con punto; lo que no es un número no se guarda", async ({ page }) => {
  await enAncho(page);
  await panel(page, []);
  const enviados: unknown[] = [];
  await page.route("**/api/v1/admin/servicios/vencimientos", async (r) => {
    enviados.push(r.request().postDataJSON());
    await r.fulfill(json(REVISAR, 201));
  });
  await abrir(page);
  await page.getByRole("button", { name: "Cargar un vencimiento" }).click();
  const dialogo = page.getByRole("dialog", { name: "Cargar vencimiento" });
  await dialogo.getByLabel("Servicio").selectOption("Render");
  await dialogo.getByLabel("Qué vence").fill("Servidor");
  await dialogo.getByLabel("Fecha de vencimiento").fill("2027-01-28");
  await dialogo.getByLabel("Se repite").selectOption("Todos los meses");
  await dialogo.getByLabel("Importe (opcional)").fill("siete");
  await expect(dialogo.getByText("Escribilo con números, por ejemplo 7,50.")).toBeVisible();
  await dialogo.getByRole("button", { name: "Guardar" }).click();
  expect(enviados).toEqual([]);
  await expect(dialogo).toBeVisible();
  await dialogo.getByLabel("Importe (opcional)").fill("7,5");
  await expect(dialogo.getByText("Escribilo con números")).toHaveCount(0);
  await dialogo.getByRole("button", { name: "Guardar" }).click();
  await expect(dialogo).toHaveCount(0);
  expect(enviados).toEqual([{ servicio: "Render", concepto: "Servidor", vence: "2027-01-28", nota: null, importe: "7.50", moneda: "USD", repite: "mensual" }]);
});

test("editar desde «Próximos» trae los valores guardados y borrar pide confirmar", async ({ page }) => {
  await enAncho(page);
  await panel(page, VENCIMIENTOS);
  const pedidos: string[] = [];
  await page.route("**/api/v1/admin/servicios/vencimientos/v-nic", async (r) => {
    pedidos.push(r.request().method());
    await r.fulfill(r.request().method() === "DELETE" ? { status: 204 } : json(DOMINIO));
  });
  const vencimientos = await abrir(page);
  await vencimientos.getByRole("region", { name: "Este mes" }).getByRole("button", { name: /^Editar: NIC Argentina/ }).click();
  const dialogo = page.getByRole("dialog", { name: "Editar vencimiento" });
  // «NIC Argentina» no está en el catálogo: entra como «Otro», con el nombre escrito.
  await expect(dialogo.getByLabel("Servicio")).toHaveValue("__otro");
  await expect(dialogo.getByLabel("¿Cuál?")).toHaveValue("NIC Argentina");
  await expect(dialogo.getByLabel("Qué vence")).toHaveValue("Dominio oido.com.ar");
  await expect(dialogo.getByLabel("Fecha de vencimiento")).toHaveValue("2026-12-31");
  await expect(dialogo.getByLabel("Importe (opcional)")).toHaveValue("9800");
  await expect(dialogo.getByLabel("Moneda")).toHaveValue("ARS");
  await expect(dialogo.getByLabel("Se repite")).toHaveValue("anual");
  await expect(dialogo.getByLabel("Nota (opcional)")).toHaveValue("Se renueva con la clave fiscal");
  await dialogo.getByRole("button", { name: "Borrar", exact: true }).click();
  expect(pedidos).toEqual([]);
  await dialogo.getByRole("button", { name: "Sí, borrar" }).click();
  await expect(dialogo).toHaveCount(0);
  expect(pedidos).toEqual(["DELETE"]);
});

test("editar desde la tarjeta del día trae los valores y al guardar manda todo de nuevo", async ({ page }) => {
  await enAncho(page);
  await panel(page, VENCIMIENTOS);
  let enviado: unknown = null;
  let metodo = "";
  await page.route("**/api/v1/admin/servicios/vencimientos/v-cloudflare", async (r) => {
    metodo = r.request().method();
    enviado = r.request().postDataJSON();
    await r.fulfill(json(VENCIMIENTOS[2]));
  });
  const vencimientos = await abrir(page);
  await vencimientos.getByRole("button", { name: /^Lunes 28 de diciembre/ }).click();
  await page.getByRole("dialog", { name: "Lunes 28 de diciembre" }).getByRole("button", { name: /^Editar: Cloudflare/ }).click();
  const dialogo = page.getByRole("dialog", { name: "Editar vencimiento" });
  // La tarjeta del día se cierra: queda sólo el formulario.
  await expect(page.getByRole("dialog", { name: "Lunes 28 de diciembre" })).toHaveCount(0);
  await expect(dialogo.getByLabel("Servicio")).toHaveValue("Cloudflare");
  await expect(dialogo.getByLabel("Qué vence")).toHaveValue("La web");
  // Se edita la primera fecha (la que se cargó), no la del día que se tocó.
  await expect(dialogo.getByLabel("Fecha de vencimiento")).toHaveValue("2026-10-28");
  await expect(dialogo.getByLabel("Importe (opcional)")).toHaveValue("6,20");
  await expect(dialogo.getByLabel("Moneda")).toHaveValue("USD");
  await expect(dialogo.getByLabel("Se repite")).toHaveValue("mensual");
  await dialogo.getByLabel("Importe (opcional)").fill("8");
  await dialogo.getByRole("button", { name: "Guardar" }).click();
  await expect(dialogo).toHaveCount(0);
  expect(metodo).toBe("PUT");
  // El PUT reemplaza todo: van también los que no se tocaron.
  expect(enviado).toEqual({ servicio: "Cloudflare", concepto: "La web", vence: "2026-10-28", nota: null, importe: "8.00", moneda: "USD", repite: "mensual" });
});

test("si guardar falla, el error queda en el diálogo y no se pierde lo escrito", async ({ page }) => {
  await enAncho(page);
  await panel(page, []);
  await page.route("**/api/v1/admin/servicios/vencimientos", (r) =>
    r.fulfill(json({ detail: "Ya hay muchos vencimientos cargados. Borrá los que ya pasaron." }, 409))
  );
  await abrir(page);
  await page.getByRole("button", { name: "Cargar un vencimiento" }).click();
  const dialogo = page.getByRole("dialog", { name: "Cargar vencimiento" });
  await dialogo.getByLabel("Servicio").selectOption("Otro");
  await dialogo.getByLabel("¿Cuál?").fill("NIC");
  await dialogo.getByLabel("Qué vence").fill("Dominio");
  await dialogo.getByLabel("Fecha de vencimiento").fill("2027-07-07");
  await dialogo.getByLabel("Importe (opcional)").fill("9800");
  await dialogo.getByRole("button", { name: "Guardar" }).click();
  await expect(dialogo.getByText("Ya hay muchos vencimientos cargados")).toBeVisible();
  await expect(dialogo.getByLabel("¿Cuál?")).toHaveValue("NIC");
  await expect(dialogo.getByLabel("Importe (opcional)")).toHaveValue("9800");
});

// ── «Uso y cupo» en fichas, en el celular (Julieta, 2026-12-26) ────────────

const uno = (clave: string, nombre: string, semaforo: string, porcentaje: number, rotulo?: string) =>
  servicio(clave, nombre, semaforo, semaforo === "sin_dato" ? [] : [medicion(`Cupo de ${nombre}`, porcentaje, semaforo, "detalle", rotulo)]);

const FRASES: [string, unknown[], string][] = [
  ["todo bien", [uno("neon", "Neon", "verde", 10)], "Todo en orden"],
  ["uno", [uno("neon", "Neon", "verde", 10), uno("resend", "Resend", "rojo", 96)], "1 para mirar: Resend al 96 %"],
  ["dos", [uno("gemini", "Gemini", "amarillo", 82), uno("resend", "Resend", "rojo", 96)], "2 para mirar: Resend al 96 % y Gemini al 82 %"],
  [
    "tres",
    [uno("neon", "Neon", "amarillo", 81), uno("resend", "Resend", "rojo", 96), uno("gemini", "Gemini", "amarillo", 82)],
    "3 para mirar: Resend, Neon y Gemini",
  ],
  ["uno sin lectura", [uno("neon", "Neon", "verde", 10), uno("cloudinary", "Cloudinary", "sin_dato", 0)], "Lo que se pudo leer está en orden · 1 sin lectura"],
  ["ninguno se pudo leer", [uno("neon", "Neon", "sin_dato", 0), uno("cloudinary", "Cloudinary", "sin_dato", 0)], "No se pudo leer ninguno. Miralos en su panel."],
];

async function enElCelular(page: Page, servicios?: unknown[], tema: "light" | "dark" = "light") {
  await page.setViewportSize({ width: 390, height: 844 });
  await setTheme(page, tema);
  await panel(page, VENCIMIENTOS, { servicios });
  await abrir(page);
}

for (const [caso, servicios, frase] of FRASES) {
  test(`en el celular, la frase de «Uso y cupo»: ${caso}`, async ({ page }) => {
    await enElCelular(page, servicios);
    await expect(page.getByTestId("frase-de-uso")).toHaveText(frase);
  });
}

test("en el celular, fichas en dos columnas y por urgencia; a mano, sin medidor", async ({ page }) => {
  await enElCelular(page, [
    uno("neon", "Neon", "verde", 10, "espacio"),
    uno("resend", "Resend", "amarillo", 82, "mails de hoy"),
    uno("gemini", "Gemini", "sin_dato", 0),
    uno("cloudinary", "Cloudinary", "rojo", 97, "créditos del mes"),
    ...SERVICIOS.slice(-2),
  ]);
  const medidos = page.getByTestId("servicios-medidos").getByRole("button");
  await expect(medidos).toHaveCount(4);
  expect(await medidos.evaluateAll((fichas) => fichas.map((f) => f.getAttribute("aria-label")))).toEqual([
    "Cloudinary, al límite: 97 % de créditos del mes",
    "Resend, cerca del tope: 82 % de mails de hoy",
    "Gemini, sin lectura",
    "Neon, bien: 10 % de espacio",
  ]);
  const cajas = await medidos.evaluateAll((fichas) => fichas.map((f) => f.getBoundingClientRect().toJSON()));
  expect(cajas[0].y).toBe(cajas[1].y);
  expect(cajas[1].x).toBeGreaterThan(cajas[0].x + cajas[0].width);
  expect(cajas[2].y).toBeGreaterThan(cajas[0].y + cajas[0].height);
  expect(cajas[2].x).toBe(cajas[0].x);
  await expect(page.getByTestId("servicio-cloudinary")).toContainText("97 % · créditos del mes");
  await expect(page.getByTestId("servicio-gemini")).toContainText("Sin lectura");
  const aMano = page.getByTestId("servicios-a-mano").getByRole("button");
  await expect(aMano).toHaveCount(2);
  await expect(aMano.first()).toHaveAccessibleName("Cloudflare, se mira a mano: Los pedidos del mes");
  await expect(page.getByTestId("servicios-a-mano").locator("[data-medidor]")).toHaveCount(0);
  await expect(page.getByText("Cerca del tope desde el 80 % · al límite desde el 95 %")).toBeVisible();
});

test("en el celular, cada ficha con medidor dice su estado con palabras", async ({ page }) => {
  await enElCelular(page);
  for (const [clave, estado] of [["neon", "Al límite"], ["resend", "Cerca del tope"], ["gemini", "Bien"], ["cloudinary", "Sin lectura"]]) {
    await expect(page.getByTestId(`servicio-${clave}`).getByText(estado, { exact: true })).toBeVisible();
  }
});

test("en el celular, la hoja de un servicio dice todo lo que decía la lista", async ({ page }) => {
  await enElCelular(page);
  const { hoja } = await abrirFicha(page, "neon");
  await expect(hoja).toHaveAccessibleName("Neon");
  for (const texto of [
    "Para algo · Gratis",
    "Neon, espacio de la base",
    "420 de 1024 MB",
    "Neon, horas de cómputo de la base",
    "96.4 de 100 horas de cómputo del mes",
    "Si llega al tope, se corta hasta el mes que viene; no cobra.",
    "Cerca del tope desde el 80 % del cupo y al límite desde el 95 %: en esos dos momentos también llega un mail.",
  ]) {
    await expect(hoja).toContainText(texto);
  }
  const enlace = hoja.getByRole("link", { name: "Abrir el panel de Neon" });
  await expect(enlace).toHaveAttribute("href", "https://panel.example/neon");
  await expect(enlace).toHaveAttribute("target", "_blank");
  await expect(enlace).toHaveAttribute("rel", "noopener noreferrer");
  await cerrarHoja(page);
  const aMano = (await abrirFicha(page, "cloudflare")).hoja;
  await expect(aMano).toContainText("Workers Paid, unos USD 5 por mes");
  await expect(aMano).toContainText("Los pedidos del mes del Worker.");
  await expect(aMano).toContainText("Estos no informan su uso al panel: el aviso de cada uno se configura en su propia página.");
  await expect(aMano.getByRole("link", { name: "Abrir el panel de Cloudflare" })).toBeVisible();
});

test("la hoja es un diálogo: foco adentro, Escape y tocar afuera la cierran y el foco vuelve", async ({ page }) => {
  await enElCelular(page);
  const { ficha, hoja } = await abrirFicha(page, "resend");
  await expect.poll(() => hoja.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  // La página de atrás no se desplaza.
  expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(ficha).toBeFocused();
  await abrirFicha(page, "resend");
  await page.mouse.click(195, 40);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(ficha).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe("hidden");
});

test.describe("la hoja con «reducir movimiento»", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("aparece ya en su lugar", async ({ page }) => {
    await enElCelular(page);
    await page.getByTestId("servicio-neon").click();
    // Dos cuadros y una sola medida: con la animación todavía estaría abajo.
    await dosCuadros(page);
    const caja = await page.getByRole("dialog").boundingBox();
    expect(Math.round(caja!.y + caja!.height)).toBe(844);
  });
});

test("a 320 px los rótulos y los nombres se leen enteros", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await panel(page, VENCIMIENTOS, {
    servicios: [uno("resend", "Resend", "rojo", 96, "mails de hoy"), uno("cloudinary", "Cloudinary", "amarillo", 82, "créditos del mes")],
  });
  await abrir(page);
  for (const clave of ["resend", "cloudinary"]) {
    const ficha = page.getByTestId(`servicio-${clave}`);
    await expect(ficha).toBeVisible();
    const cortados = await ficha.evaluate((f) =>
      [...f.querySelectorAll<HTMLElement>("span")].filter((s) => s.clientWidth > 0 && s.scrollWidth > s.clientWidth + 1).map((s) => s.textContent)
    );
    expect(cortados).toEqual([]);
    // El nombre, en un solo renglón: no se parte por la mitad.
    const renglones = await ficha.getByText(clave === "resend" ? "Resend" : "Cloudinary", { exact: true }).evaluate((s) => s.getClientRects().length === 1 && s.getBoundingClientRect().height < 24);
    expect(renglones).toBe(true);
  }
});

test("con un servidor anterior, sin rótulos cortos, las fichas usan el texto largo", async ({ page }) => {
  await enElCelular(page, [
    uno("gemini", "Gemini", "amarillo", 82),
    servicio("render", "Render", "a_mano", [], { medido: false, que_mirar: "Las horas gratis del mes mientras siga en Free." }),
  ]);
  await expect(page.getByTestId("servicio-gemini")).toHaveAccessibleName("Gemini, cerca del tope: 82 % de Cupo de Gemini");
  await expect(page.getByTestId("servicio-gemini")).toContainText("Cupo de Gemini");
  await expect(page.getByTestId("servicio-render")).toContainText("Las horas gratis del mes");
  await expect((await abrirFicha(page, "render")).hoja).toContainText("Las horas gratis del mes mientras siga en Free.");
});

test("en la compu sigue la lista de siempre", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await panel(page, VENCIMIENTOS);
  await abrir(page);
  await expect(page.getByTestId("servicios-medidos").getByRole("listitem")).toHaveCount(4);
  await expect(page.getByTestId("servicios-a-mano").getByRole("listitem")).toHaveCount(2);
  await expect(page.getByTestId("servicios-medidos").getByRole("button")).toHaveCount(0);
  await expect(page.getByTestId("frase-de-uso")).toHaveCount(0);
});

// ── Cargar un vencimiento en el teléfono: la hoja que sube (Julieta, 2026-12-26) ──

/** Abre la hoja de «Cargar un vencimiento» a 390 px y deja anotado lo que se manda. */
async function hojaNueva(page: Page, respuesta = json(DOMINIO, 201)) {
  await panel(page, []);
  const enviados: unknown[] = [];
  await page.route("**/api/v1/admin/servicios/vencimientos", async (r) => {
    enviados.push(r.request().postDataJSON());
    await r.fulfill(respuesta);
  });
  await abrir(page);
  const boton = page.getByRole("button", { name: "Cargar un vencimiento" });
  await boton.click();
  const hoja = page.getByRole("dialog", { name: "Cargar vencimiento" });
  await expect(hoja).toBeVisible();
  return { hoja, boton, enviados };
}
// El radio está tapado por su ícono: se toca lo que se ve, como la persona.
const tocar = (hoja: Locator, grupo: string, opcion: string) =>
  hoja.getByRole("radiogroup", { name: grupo }).getByText(opcion, { exact: true }).click();
const radio = (hoja: Locator, grupo: string, opcion: string) =>
  hoja.getByRole("radiogroup", { name: grupo }).getByRole("radio", { name: opcion, exact: true });

test("en el teléfono, cargar un vencimiento entero desde la hoja manda el mismo pedido", async ({ page }) => {
  const { hoja, boton, enviados } = await hojaNueva(page);
  // Los íconos del catálogo, las marcas sueltas y «Otro».
  await expect(hoja.getByRole("radiogroup", { name: "Servicio" }).getByRole("radio")).toHaveCount(10);
  for (const nombre of ["Neon", "Render", "Google", "Linear", "Claude", "Otro"]) await expect(radio(hoja, "Servicio", nombre)).not.toBeChecked();
  await expect(radio(hoja, "Moneda", "Dólares")).toBeChecked();
  await expect(radio(hoja, "Se repite", "No")).toBeChecked();
  await expect.poll(() => hoja.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  // Las flechas recorren la grilla y dejan elegido.
  await radio(hoja, "Servicio", "Neon").focus();
  await page.keyboard.press("ArrowRight");
  await expect(radio(hoja, "Servicio", "Resend")).toBeChecked();
  await tocar(hoja, "Servicio", "Render");
  await expect(radio(hoja, "Servicio", "Render")).toBeChecked();
  await hoja.getByLabel("Qué vence").fill("Servidor");
  await hoja.getByLabel("Fecha de vencimiento").fill("2027-01-28");
  await hoja.getByLabel("Importe (opcional)").fill("12.500");
  await tocar(hoja, "Moneda", "Pesos");
  await tocar(hoja, "Se repite", "Todos los meses");
  await expect(hoja.getByLabel("Nota (opcional)")).toHaveCount(0);
  await hoja.getByRole("button", { name: "Agregar una nota" }).click();
  await expect(hoja.getByLabel("Nota (opcional)")).toBeFocused();
  await hoja.getByLabel("Nota (opcional)").fill("Se paga con tarjeta");
  await hoja.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(boton).toBeFocused();
  expect(enviados).toEqual([{ servicio: "Render", concepto: "Servidor", vence: "2027-01-28", nota: "Se paga con tarjeta", importe: "12500.00", moneda: "ARS", repite: "mensual" }]);
  // Guardado: la próxima vez arranca en blanco.
  await boton.click();
  await expect(hoja.getByLabel("Qué vence")).toHaveValue("");
});

test("en el teléfono, «Otro» deja escribir el nombre y sin importe es un recordatorio", async ({ page }) => {
  const { hoja, enviados } = await hojaNueva(page);
  await expect(hoja.getByLabel("¿Cuál?")).toHaveCount(0);
  await tocar(hoja, "Servicio", "Otro");
  await hoja.getByLabel("¿Cuál?").fill("NIC Argentina");
  await hoja.getByLabel("Qué vence").fill("Dominio oido.com.ar");
  await hoja.getByLabel("Fecha de vencimiento").fill("2027-07-07");
  await hoja.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(enviados).toEqual([{ servicio: "NIC Argentina", concepto: "Dominio oido.com.ar", vence: "2027-07-07", nota: null, importe: null, moneda: "USD", repite: "no" }]);
});

test("en el teléfono, cerrar sin guardar conserva lo escrito y «Descartar» lo borra", async ({ page }) => {
  const { hoja, boton, enviados } = await hojaNueva(page);
  await tocar(hoja, "Servicio", "Otro");
  await hoja.getByLabel("Qué vence").fill("Dominio");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(boton).toBeFocused();
  await boton.click();
  // «Otro» con el nombre sin escribir también se conserva.
  await expect(hoja.getByLabel("¿Cuál?")).toHaveValue("");
  await expect(hoja.getByLabel("Qué vence")).toHaveValue("Dominio");
  // Una sola hoja.
  await expect(page.getByRole("dialog")).toHaveCount(1);
  // Tocando afuera.
  await page.mouse.click(195, 30);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await boton.click();
  await expect(hoja.getByLabel("Qué vence")).toHaveValue("Dominio");
  // Tirándola de la manija.
  await page.waitForTimeout(600);
  const manija = (await hoja.locator(".manija-suave").boundingBox())!;
  await page.mouse.move(manija.x + manija.width / 2, manija.y + 2);
  await page.mouse.down();
  await page.mouse.move(manija.x + manija.width / 2, manija.y + 300, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await boton.click();
  await expect(hoja.getByLabel("Qué vence")).toHaveValue("Dominio");
  await hoja.getByRole("button", { name: "Descartar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await boton.click();
  await expect(hoja.getByLabel("Qué vence")).toHaveValue("");
  await expect(hoja.getByLabel("¿Cuál?")).toHaveCount(0);
  expect(enviados).toEqual([]);
});

test("en el teléfono, editar arranca de lo guardado, sin tocar lo que quedó a medio cargar", async ({ page }) => {
  await panel(page, VENCIMIENTOS);
  let enviado: unknown = null;
  await page.route("**/api/v1/admin/servicios/vencimientos/v-nic", async (r) => {
    enviado = r.request().postDataJSON();
    await r.fulfill(json(DOMINIO));
  });
  const vencimientos = await abrir(page);
  const cargar = vencimientos.getByRole("button", { name: "Cargar un vencimiento" });
  await cargar.click();
  await page.getByRole("dialog").getByLabel("Qué vence").fill("A medias");
  await page.keyboard.press("Escape");
  const editar = vencimientos.getByRole("region", { name: "Este mes" }).getByRole("button", { name: /^Editar: NIC Argentina/ });
  await editar.click();
  const hoja = page.getByRole("dialog", { name: "Editar vencimiento" });
  await expect(radio(hoja, "Servicio", "Otro")).toBeChecked();
  await expect(hoja.getByLabel("¿Cuál?")).toHaveValue("NIC Argentina");
  await expect(hoja.getByLabel("Qué vence")).toHaveValue("Dominio oido.com.ar");
  await expect(hoja.getByLabel("Fecha de vencimiento")).toHaveValue("2026-12-31");
  await expect(hoja.getByLabel("Importe (opcional)")).toHaveValue("9800");
  await expect(radio(hoja, "Moneda", "Pesos")).toBeChecked();
  await expect(radio(hoja, "Se repite", "Todos los años")).toBeChecked();
  await expect(hoja.getByLabel("Nota (opcional)")).toHaveValue("Se renueva con la clave fiscal");
  await expect(hoja.getByRole("button", { name: "Borrar", exact: true })).toBeVisible();
  // Cerrar sin haber cambiado nada no deja aviso.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await editar.click();
  await expect(hoja.getByText("Tenés cambios sin guardar.")).toHaveCount(0);
  await hoja.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(enviado).toEqual({ servicio: "NIC Argentina", concepto: "Dominio oido.com.ar", vence: "2026-12-31", nota: "Se renueva con la clave fiscal", importe: "9800.00", moneda: "ARS", repite: "anual" });
  await cargar.click();
  await expect(page.getByRole("dialog").getByLabel("Qué vence")).toHaveValue("A medias");
});

test("en el teléfono, borrar desde la hoja pide confirmar", async ({ page }) => {
  await panel(page, VENCIMIENTOS);
  const pedidos: string[] = [];
  await page.route("**/api/v1/admin/servicios/vencimientos/v-nic", async (r) => {
    pedidos.push(r.request().method());
    await r.fulfill({ status: 204 });
  });
  const vencimientos = await abrir(page);
  await vencimientos.getByRole("region", { name: "Este mes" }).getByRole("button", { name: /^Editar: NIC Argentina/ }).click();
  const hoja = page.getByRole("dialog", { name: "Editar vencimiento" });
  await expect(radio(hoja, "Servicio", "Otro")).toBeChecked();
  await hoja.getByRole("button", { name: "Borrar", exact: true }).click();
  expect(pedidos).toEqual([]);
  await hoja.getByRole("button", { name: "Sí, borrar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(pedidos).toEqual(["DELETE"]);
});

test("en el teléfono, cada error va al lado de su campo y el foco al primero", async ({ page }) => {
  const { hoja, enviados } = await hojaNueva(page);
  await hoja.getByRole("button", { name: "Guardar" }).click();
  for (const texto of ["Elegí un servicio.", "Escribí qué vence.", "Elegí la fecha."]) await expect(hoja.getByText(texto)).toBeVisible();
  await expect(radio(hoja, "Servicio", "Neon")).toBeFocused();
  await tocar(hoja, "Servicio", "Otro");
  await hoja.getByRole("button", { name: "Guardar" }).click();
  await expect(hoja.getByText("Escribí el nombre del servicio.")).toBeVisible();
  await expect(hoja.getByLabel("¿Cuál?")).toBeFocused();
  await hoja.getByLabel("¿Cuál?").fill("NIC");
  await hoja.getByRole("button", { name: "Guardar" }).click();
  await expect(hoja.getByLabel("Qué vence")).toBeFocused();
  await expect(hoja.getByLabel("Qué vence")).toHaveAccessibleDescription("Escribí qué vence.");
  await hoja.getByLabel("Qué vence").fill("Dominio");
  await hoja.getByLabel("Fecha de vencimiento").fill("2019-01-01");
  await hoja.getByLabel("Importe (opcional)").fill("siete");
  await expect(hoja.getByText("Escribilo con números, por ejemplo 7,50.")).toBeVisible();
  await hoja.getByRole("button", { name: "Guardar" }).click();
  await expect(hoja.getByText("Elegí una fecha entre 2020 y 2100.")).toBeVisible();
  await expect(hoja.getByLabel("Fecha de vencimiento")).toBeFocused();
  await hoja.getByLabel("Fecha de vencimiento").fill("2027-07-07");
  await hoja.getByRole("button", { name: "Guardar" }).click();
  await expect(hoja.getByLabel("Importe (opcional)")).toBeFocused();
  expect(enviados).toEqual([]);
  await hoja.getByLabel("Importe (opcional)").fill("7,5");
  await expect(hoja.getByText("Escribilo con números")).toHaveCount(0);
  await hoja.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(enviados).toHaveLength(1);
});

test("en el teléfono, si guardar falla el error queda junto a «Guardar» y no se pierde lo escrito", async ({ page }) => {
  const { hoja } = await hojaNueva(page, json({ detail: "Ya hay muchos vencimientos cargados." }, 409));
  await tocar(hoja, "Servicio", "Neon");
  await hoja.getByLabel("Qué vence").fill("Plan");
  await hoja.getByLabel("Fecha de vencimiento").fill("2027-07-07");
  await hoja.getByRole("button", { name: "Guardar" }).click();
  await expect(hoja.getByText("Ya hay muchos vencimientos cargados.")).toBeVisible();
  await expect(hoja.getByLabel("Qué vence")).toHaveValue("Plan");
});

test("en el teléfono, con el teclado abierto se ven el campo que se escribe y «Guardar»", async ({ page }) => {
  const { hoja } = await hojaNueva(page);
  await page.waitForTimeout(600);
  const campo = hoja.getByLabel("Qué vence");
  await campo.focus();
  // Como en el teléfono: el teclado achica lo que se ve, no la página.
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport!, "height", { configurable: true, get: () => 480 });
    window.visualViewport!.dispatchEvent(new Event("resize"));
  });
  for (const cosa of [campo, hoja.getByRole("button", { name: "Guardar" })]) {
    await expect.poll(async () => {
      const caja = (await cosa.boundingBox())!;
      return caja.y >= 0 && caja.y + caja.height <= 480;
    }).toBe(true);
  }
  // Nada tapa el campo.
  expect(await campo.evaluate((c) => { const r = c.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === c; })).toBe(true);
});

// No se mide en píxeles (cambian con la letra de cada navegador): ninguna palabra
// puede quedar repartida en dos renglones ni salirse de su columna.
for (const ancho of [320, 390]) {
  test(`en la grilla de servicios a ${ancho} px, ningún nombre se parte al medio`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 700 });
    const { hoja } = await hojaNueva(page);
    await page.evaluate(() => document.fonts.ready);
    const rotas = await hoja.getByRole("radiogroup", { name: "Servicio" }).locator("label").evaluateAll((opciones) =>
      opciones.flatMap((opcion) => {
        const nombre = opcion.lastElementChild!.firstChild as Text;
        const columna = opcion.getBoundingClientRect();
        return [...nombre.data.matchAll(/\S+/g)]
          .filter((palabra) => {
            const rango = document.createRange();
            rango.setStart(nombre, palabra.index);
            rango.setEnd(nombre, palabra.index + palabra[0].length);
            const cajas = [...rango.getClientRects()];
            return cajas.length !== 1 || cajas[0].x < columna.x - 0.5 || cajas[0].right > columna.right + 0.5;
          })
          .map((palabra) => palabra[0]);
      }),
    );
    expect(rotas).toEqual([]);
    expect(await hoja.evaluate((d) => d.scrollWidth - d.clientWidth)).toBe(0);
  });
}

test.describe("la hoja de vencimiento con «reducir movimiento»", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("aparece ya en su lugar", async ({ page }) => {
    await panel(page, []);
    await abrir(page);
    await page.getByRole("button", { name: "Cargar un vencimiento" }).click();
    await dosCuadros(page);
    const caja = (await page.getByRole("dialog", { name: "Cargar vencimiento" }).boundingBox())!;
    expect(Math.round(caja.y + caja.height)).toBe(844);
    await expect(page.getByRole("radiogroup", { name: "Servicio" })).toBeVisible();
  });
});

// ── Lo que encontró la revisión de la hoja (2026-12-26) ──

const DE_GOOGLE = mensual("v-g", "Google", "Correo", 2, "5.88", 7);

/** El renglón de «Próximos» que abre ese vencimiento. */
const renglon = (page: Page, nombre: string) =>
  page.getByTestId("servicios-vencimientos").getByRole("button", { name: new RegExp(`^Editar: ${nombre}`) });

test("en el teléfono, editar uno de una marca suelta marca su ícono y manda lo mismo", async ({ page }) => {
  await panel(page, [DE_GOOGLE]);
  let enviado: unknown = null;
  await page.route("**/api/v1/admin/servicios/vencimientos/v-g", async (r) => {
    enviado = r.request().postDataJSON();
    await r.fulfill(json(DE_GOOGLE));
  });
  await abrir(page);
  await renglon(page, "Google").click();
  const hoja = page.getByRole("dialog", { name: "Editar vencimiento" });
  await expect(radio(hoja, "Servicio", "Google")).toBeChecked();
  await expect(hoja.getByLabel("¿Cuál?")).toHaveCount(0);
  await hoja.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(enviado).toEqual({ servicio: "Google", concepto: "Correo", vence: DE_GOOGLE.vence, nota: null, importe: "5.88", moneda: "USD", repite: "mensual" });
  // En la compu su lista no ofrece las marcas sueltas: sigue en «Otro».
  await page.setViewportSize({ width: 1280, height: 800 });
  await renglon(page, "Google").click();
  await expect(page.getByRole("dialog").getByRole("combobox", { name: "Servicio" })).toHaveValue("__otro");
  await expect(page.getByRole("dialog").getByLabel("¿Cuál?")).toHaveValue("Google");
  // Y al girar con la ventana abierta, cada ancho lo muestra a su manera. Se pide la lista
  // (`combobox`) y no el rótulo: por un instante todavía están los íconos del teléfono, con el mismo.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(radio(hoja, "Servicio", "Google")).toBeChecked();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole("dialog").getByRole("combobox", { name: "Servicio" })).toHaveValue("__otro");
});

/** Deja el pedido esperando hasta que la prueba lo suelte. */
async function demorar(page: Page, ruta: string, respuesta: { status: number; body?: string; contentType?: string }) {
  let soltar!: () => void;
  const freno = new Promise<void>((listo) => (soltar = listo));
  const pedidos: string[] = [];
  await page.route(ruta, async (r) => {
    pedidos.push(r.request().method());
    await freno;
    await r.fulfill(respuesta);
  });
  return { soltar: () => soltar(), pedidos };
}

/** Suelta la respuesta y espera más de lo que tarda una hoja en terminar de irse:
 *  mientras se va, sigue en la página con lo que tenía. */
async function soltarYEsperar(page: Page, lento: { soltar: () => void }) {
  lento.soltar();
  await page.waitForTimeout(800);
}

for (const [como, respuesta] of [
  ["sale bien", json(DOMINIO)],
  ["falla", json({ detail: "No hay lugar." }, 409)],
] as const) {
  test(`en el teléfono, un guardado lento que ${como} no toca la otra hoja abierta`, async ({ page }) => {
    await panel(page, [DOMINIO, DE_GOOGLE]);
    const lento = await demorar(page, "**/api/v1/admin/servicios/vencimientos/v-nic", respuesta);
    await abrir(page);
    await renglon(page, "NIC").click();
    const hoja = page.getByRole("dialog", { name: "Editar vencimiento" });
    await hoja.getByRole("button", { name: "Guardar" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await renglon(page, "Google").click();
    await hoja.getByLabel("Qué vence").fill("A medio escribir");
    await soltarYEsperar(page, lento);
    await expect(hoja.getByLabel("Qué vence")).toHaveValue("A medio escribir");
    await expect(hoja.getByRole("button", { name: "Guardar" })).toBeEnabled();
    await expect(hoja.getByText("No hay lugar.")).toHaveCount(0);
    const aviso = page.getByText("No se pudo guardar «Dominio oido.com.ar»: No hay lugar.");
    await expect(aviso).toHaveCount(como === "falla" ? 1 : 0);
  });

  test(`en el teléfono, un borrado lento que ${como} no toca la otra hoja abierta`, async ({ page }) => {
    await panel(page, [DOMINIO, DE_GOOGLE]);
    const lento = await demorar(page, "**/api/v1/admin/servicios/vencimientos/v-nic", como === "falla" ? respuesta : { status: 204 });
    await abrir(page);
    await renglon(page, "NIC").click();
    const hoja = page.getByRole("dialog", { name: "Editar vencimiento" });
    await hoja.getByRole("button", { name: "Borrar", exact: true }).click();
    await hoja.getByRole("button", { name: "Sí, borrar" }).click();
    await page.keyboard.press("Escape");
    await renglon(page, "Google").click();
    await hoja.getByLabel("Qué vence").fill("A medio escribir");
    await soltarYEsperar(page, lento);
    await expect(hoja.getByLabel("Qué vence")).toHaveValue("A medio escribir");
    await expect(page.getByText("No se pudo borrar «Dominio oido.com.ar»: No hay lugar.")).toHaveCount(como === "falla" ? 1 : 0);
  });
}

test("en el teléfono, reabrir lo que se está guardando no deja mandarlo dos veces y se cierra al responder", async ({ page }) => {
  await panel(page, []);
  const lento = await demorar(page, "**/api/v1/admin/servicios/vencimientos", json(DOMINIO, 201));
  await abrir(page);
  const cargar = page.getByRole("button", { name: "Cargar un vencimiento" });
  await cargar.click();
  const hoja = page.getByRole("dialog", { name: "Cargar vencimiento" });
  await tocar(hoja, "Servicio", "Neon");
  await hoja.getByLabel("Qué vence").fill("Plan");
  await hoja.getByLabel("Fecha de vencimiento").fill("2027-07-07");
  await hoja.getByRole("button", { name: "Guardar" }).click();
  await page.keyboard.press("Escape");
  await cargar.click();
  await expect(hoja.getByLabel("Qué vence")).toHaveValue("Plan");
  // Mientras manda, el botón dice «Cargando…».
  await expect(hoja.locator('button[type="submit"]')).toBeDisabled();
  lento.soltar();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await cargar.click();
  await expect(hoja.getByLabel("Qué vence")).toHaveValue("");
});

for (const como of ["dos toques", "Enter y un toque"]) {
  test(`en el teléfono, ${como} en «Guardar» mandan un solo pedido`, async ({ page }) => {
    await panel(page, []);
    const lento = await demorar(page, "**/api/v1/admin/servicios/vencimientos", json(DOMINIO, 201));
    await abrir(page);
    await page.getByRole("button", { name: "Cargar un vencimiento" }).click();
    const hoja = page.getByRole("dialog", { name: "Cargar vencimiento" });
    await tocar(hoja, "Servicio", "Neon");
    await hoja.getByLabel("Qué vence").fill("Plan");
    await hoja.getByLabel("Fecha de vencimiento").fill("2027-07-07");
    const guardar = hoja.getByRole("button", { name: "Guardar" });
    await page.waitForTimeout(600);
    const caja = (await guardar.boundingBox())!;
    const [x, y] = [caja.x + caja.width / 2, caja.y + caja.height / 2];
    if (como === "dos toques") {
      await page.mouse.click(x, y);
      await page.mouse.click(x, y);
    } else {
      await hoja.getByLabel("Qué vence").press("Enter");
      await page.mouse.click(x, y);
    }
    await dosCuadros(page);
    expect(lento.pedidos).toHaveLength(1);
    lento.soltar();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
}

test("al girar el teléfono con uno a medio cargar, hay un solo borrador en los dos anchos", async ({ page }) => {
  await panel(page, []);
  await abrir(page);
  const cargar = page.getByRole("button", { name: "Cargar un vencimiento" });
  const girar = () => page.setViewportSize({ width: 844, height: 390 });
  const volver = () => page.setViewportSize({ width: 390, height: 844 });
  const concepto = page.getByRole("dialog").getByLabel("Qué vence");
  await cargar.click();
  await concepto.fill("Primero");
  await girar();
  await expect(concepto).toHaveValue("Primero");
  await concepto.fill("Segundo");
  // Escape en el cartel conserva, como cerrar la hoja.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // En horizontal, «Cargar» retoma lo escrito.
  await cargar.click();
  await expect(concepto).toHaveValue("Segundo");
  await volver();
  await expect(concepto).toHaveValue("Segundo");
  // «Cancelar» del cartel lo descarta de verdad.
  await girar();
  await page.getByRole("dialog").getByRole("button", { name: "Cancelar" }).click();
  await volver();
  await cargar.click();
  await expect(concepto).toHaveValue("");
});

test("en la compu, sin nada que venga de la hoja, cerrar el cartel sigue descartando", async ({ page }) => {
  await enAncho(page);
  await panel(page, []);
  await abrir(page);
  const cargar = page.getByRole("button", { name: "Cargar un vencimiento" });
  await cargar.click();
  await page.getByRole("dialog").getByLabel("Qué vence").fill("No queda");
  await page.keyboard.press("Escape");
  await cargar.click();
  await expect(page.getByRole("dialog").getByLabel("Qué vence")).toHaveValue("");
});

test("en el teléfono, los cambios de una edición sin guardar esperan, con aviso y «Descartar cambios»", async ({ page }) => {
  await panel(page, [DOMINIO, DE_GOOGLE]);
  await abrir(page);
  const hoja = page.getByRole("dialog", { name: "Editar vencimiento" });
  await renglon(page, "NIC").click();
  await hoja.getByLabel("Qué vence").fill("Cambiado");
  await page.keyboard.press("Escape");
  // El cambio es de ese vencimiento, no de otro.
  await renglon(page, "Google").click();
  await expect(hoja.getByLabel("Qué vence")).toHaveValue("Correo");
  await expect(hoja.getByText("Tenés cambios sin guardar.")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await renglon(page, "NIC").click();
  await expect(hoja.getByLabel("Qué vence")).toHaveValue("Cambiado");
  await expect(hoja.getByText("Tenés cambios sin guardar.")).toBeVisible();
  await hoja.getByRole("button", { name: "Descartar cambios" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await renglon(page, "NIC").click();
  await expect(hoja.getByLabel("Qué vence")).toHaveValue("Dominio oido.com.ar");
  await expect(hoja.getByText("Tenés cambios sin guardar.")).toHaveCount(0);
});

test("en el teléfono, la hoja sólo se desplaza sola si el campo quedó tapado", async ({ page }) => {
  const { hoja } = await hojaNueva(page);
  await page.waitForTimeout(600);
  await hoja.getByLabel("Qué vence").focus();
  await dosCuadros(page);
  // Un teclado chico que deja el campo a la vista, y los `scroll` que manda iOS al desplazar.
  const veces = await page.evaluate(async () => {
    let n = 0;
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (arg) { n++; original.call(this, arg); };
    const cuadros = () => new Promise((listo) => requestAnimationFrame(() => requestAnimationFrame(listo)));
    document.activeElement!.scrollIntoView({ block: "center" });
    n = 0;
    const vista = window.visualViewport!;
    Object.defineProperty(vista, "height", { configurable: true, get: () => 780 });
    for (const tipo of ["scroll", "scroll", "resize", "scroll"]) {
      vista.dispatchEvent(new Event(tipo));
      await cuadros();
    }
    return n;
  });
  expect(veces).toBe(0);
});

// ── Segunda revisión de la hoja (2026-12-26) ──

const POSTS = "**/api/v1/admin/servicios/vencimientos";
const PUT_NIC = "**/api/v1/admin/servicios/vencimientos/v-nic";
/** «Guardar» de la hoja: mientras manda dice otra cosa. */
const enviar = (hoja: Locator) => hoja.locator('button[type="submit"]');

async function cargarNeon(page: Page) {
  await page.getByRole("button", { name: "Cargar un vencimiento" }).click();
  const hoja = page.getByRole("dialog", { name: "Cargar vencimiento" });
  await tocar(hoja, "Servicio", "Neon");
  await hoja.getByLabel("Qué vence").fill("Plan");
  await hoja.getByLabel("Fecha de vencimiento").fill("2027-07-07");
  return hoja;
}

test("en el teléfono, con un alta en viaje no se puede crear otra igual aunque se corrija", async ({ page }) => {
  await panel(page, []);
  const lento = await demorar(page, POSTS, json(DOMINIO, 201));
  await abrir(page);
  const hoja = await cargarNeon(page);
  await enviar(hoja).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Cargar un vencimiento" }).click();
  await hoja.getByLabel("Qué vence").fill("Plan corregido");
  await expect(enviar(hoja)).toBeDisabled();
  await expect(enviar(hoja)).toHaveText("Guardando…");
  await hoja.getByLabel("Qué vence").press("Enter");
  await soltarYEsperar(page, lento);
  expect(lento.pedidos).toEqual(["POST"]);
  // Lo corregido no se pierde, y ya no es un alta: son cambios del que se creó.
  const edicion = page.getByRole("dialog", { name: "Editar vencimiento" });
  await expect(edicion.getByLabel("Qué vence")).toHaveValue("Plan corregido");
  await expect(edicion.getByText(PENDIENTE("Plan"))).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Cargar vencimiento" })).toHaveCount(0);
});

test("en el teléfono, con una edición en viaje no se puede borrar ni volver a guardar", async ({ page }) => {
  await panel(page, [DOMINIO]);
  const lento = await demorar(page, PUT_NIC, json(DOMINIO));
  await abrir(page);
  const hoja = page.getByRole("dialog", { name: "Editar vencimiento" });
  await renglon(page, "NIC").click();
  await enviar(hoja).click();
  await page.keyboard.press("Escape");
  await renglon(page, "NIC").click();
  await hoja.getByLabel("Qué vence").fill("Otra cosa");
  await expect(hoja.getByRole("button", { name: "Borrar", exact: true })).toBeDisabled();
  await expect(enviar(hoja)).toBeDisabled();
  await expect(enviar(hoja)).toHaveText("Guardando…");
  await soltarYEsperar(page, lento);
  expect(lento.pedidos).toEqual(["PUT"]);
  await expect(hoja.getByLabel("Qué vence")).toHaveValue("Otra cosa");
  await expect(enviar(hoja)).toBeEnabled();
});

test("en el teléfono, lo escrito después de «Guardar» no se pierde si la hoja se cerró", async ({ page }) => {
  await panel(page, [DOMINIO]);
  const lento = await demorar(page, PUT_NIC, json(DOMINIO));
  await abrir(page);
  const hoja = page.getByRole("dialog", { name: "Editar vencimiento" });
  await renglon(page, "NIC").click();
  await enviar(hoja).click();
  await hoja.getByLabel("Qué vence").fill("Escrito después");
  await page.keyboard.press("Escape");
  await soltarYEsperar(page, lento);
  await renglon(page, "NIC").click();
  await expect(hoja.getByLabel("Qué vence")).toHaveValue("Escrito después");
  await expect(hoja.getByText("Tenés cambios sin guardar.")).toBeVisible();
});

test("en el teléfono, lo escrito después de un alta queda en el vencimiento creado", async ({ page }) => {
  await panel(page, []);
  const lento = await demorar(page, POSTS, json(DOMINIO, 201));
  await abrir(page);
  const hoja = await cargarNeon(page);
  await enviar(hoja).click();
  await hoja.getByLabel("Qué vence").fill("Escrito después");
  await page.keyboard.press("Escape");
  // El que se creó ya está en la lista cuando se vuelve a leer.
  await panel(page, [DOMINIO]);
  await soltarYEsperar(page, lento);
  await page.getByRole("button", { name: "Cargar un vencimiento" }).click();
  await expect(hoja.getByLabel("Qué vence")).toHaveValue("");
  await page.keyboard.press("Escape");
  await renglon(page, "NIC").click();
  await expect(page.getByRole("dialog").getByLabel("Qué vence")).toHaveValue("Escrito después");
});

for (const [que, falla, mensaje] of [
  ["el servidor rechaza", json({ detail: "No hay lugar." }, 409), "No hay lugar."],
  ["no hay red", null, NO_CONNECTION_MESSAGE],
] as const) {
  test(`en el teléfono, si ${que} y la hoja ya se cerró, avisa una vez, a la vista, y se puede cerrar`, async ({ page }) => {
    await panel(page, []);
    let soltar!: () => void;
    const freno = new Promise<void>((listo) => (soltar = listo));
    await page.route(POSTS, async (r) => {
      await freno;
      if (falla) await r.fulfill(falla);
      else await r.abort("failed");
    });
    await abrir(page);
    const hoja = await cargarNeon(page);
    await enviar(hoja).click();
    await page.keyboard.press("Escape");
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    soltar();
    const aviso = page.getByRole("alert").filter({ hasText: "Plan" });
    await expect(aviso).toHaveText(`No se pudo guardar «Plan»: ${mensaje}`);
    await expect(aviso).toBeInViewport();
    await aviso.click();
    await expect(aviso).toHaveCount(0);
  });
}

for (const accion of ["guardar", "borrar"]) {
  test(`en el teléfono, al ${accion} se limpian los cambios que habían quedado a medias`, async ({ page }) => {
    await panel(page, [DOMINIO]);
    await page.route(PUT_NIC, (r) => r.fulfill(r.request().method() === "DELETE" ? { status: 204 } : json(DOMINIO)));
    await abrir(page);
    const hoja = page.getByRole("dialog", { name: "Editar vencimiento" });
    await renglon(page, "NIC").click();
    await hoja.getByLabel("Qué vence").fill("A medias");
    await page.keyboard.press("Escape");
    await renglon(page, "NIC").click();
    await expect(hoja.getByText("Tenés cambios sin guardar.")).toBeVisible();
    if (accion === "guardar") await enviar(hoja).click();
    else {
      await hoja.getByRole("button", { name: "Borrar", exact: true }).click();
      await hoja.getByRole("button", { name: "Sí, borrar" }).click();
    }
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await renglon(page, "NIC").click();
    await expect(hoja.getByLabel("Qué vence")).toHaveValue("Dominio oido.com.ar");
    await expect(hoja.getByText("Tenés cambios sin guardar.")).toHaveCount(0);
  });
}

test("en el teléfono, si lo visible se corre sin cambiar de tamaño, la hoja lo sigue", async ({ page }) => {
  const { hoja } = await hojaNueva(page);
  await page.waitForTimeout(600);
  const piso = () => hoja.evaluate((d) => d.parentElement!.style.bottom);
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport!, "height", { configurable: true, get: () => 480 });
    window.visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect.poll(piso).toBe("364px");
  // Como iOS al acomodar el teclado: sólo cambia el origen, y avisa con `scroll`.
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport!, "offsetTop", { configurable: true, get: () => 100 });
    window.visualViewport!.dispatchEvent(new Event("scroll"));
  });
  await expect.poll(piso).toBe("264px");
});

// ── Tercera revisión de la hoja (2026-12-26) ──

const PENDIENTE = (que: string) => `Se guardó «${que}». Tus últimos cambios todavía no: tocalo para guardarlos.`;

for (const [como, ruta, respuesta, conLaHoja] of [
  ["un alta con la hoja cerrada", POSTS, json(DOMINIO, 201), false],
  ["una edición con la hoja cerrada", PUT_NIC, json(DOMINIO), false],
  ["un alta con la hoja abierta", POSTS, json(DOMINIO, 201), true],
] as const) {
  test(`en el teléfono, si quedan cambios sin guardar después de ${como}, el aviso lo dice`, async ({ page }) => {
    const esAlta = ruta === POSTS;
    await panel(page, esAlta ? [] : [DOMINIO]);
    const lento = await demorar(page, ruta, respuesta);
    await abrir(page);
    const hoja = page.getByRole("dialog");
    const volverAAbrir = () =>
      esAlta ? page.getByRole("button", { name: "Cargar un vencimiento" }).click() : renglon(page, "NIC").click();
    if (esAlta) await cargarNeon(page);
    else await renglon(page, "NIC").click();
    const que = esAlta ? "Plan" : "Dominio oido.com.ar";
    await enviar(hoja).click();
    await page.keyboard.press("Escape");
    await volverAAbrir();
    await hoja.getByLabel("Fecha de vencimiento").fill("2027-08-08");
    if (!conLaHoja) await page.keyboard.press("Escape");
    await soltarYEsperar(page, lento);
    const mensaje = conLaHoja ? hoja.getByText(PENDIENTE(que)) : page.getByText(PENDIENTE(que));
    await expect(mensaje).toBeVisible();
    await expect(page.getByText("Vencimiento guardado")).toHaveCount(0);
    // Fijo dentro de la hoja: no se va con el aviso flotante.
    if (conLaHoja) {
      await page.waitForTimeout(3600);
      await expect(mensaje).toBeVisible();
    }
  });
}

test("en el teléfono, con el servidor colgado se puede descartar, otra alta espera y a los 90 s se libera", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-26T12:00:00-03:00") });
  await panel(page, []);
  await page.route(POSTS, () => {});
  await abrir(page);
  const hoja = await cargarNeon(page);
  await enviar(hoja).click();
  await expect(enviar(hoja)).toHaveText("Guardando…");
  const descartar = hoja.getByRole("button", { name: "Descartar" });
  await expect(descartar).toBeEnabled();
  await descartar.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await cargarNeon(page);
  await expect(enviar(hoja)).toHaveText("Esperando el anterior…");
  await expect(enviar(hoja)).toBeDisabled();
  await page.clock.runFor(91_000);
  await expect(enviar(hoja)).toHaveText("Guardar");
  await expect(enviar(hoja)).toBeEnabled();
});

for (const [como, cuerpo] of [
  ["con el vencimiento", { ...DOMINIO, concepto: "Recién guardado" }],
  ["sin cuerpo", {}],
] as const) {
  test(`en el teléfono, abrir y cerrar sin escribir mientras se relee no inventa cambios (el PUT responde ${como})`, async ({ page }) => {
    await panel(page, [DOMINIO]);
    await abrir(page);
    const hoja = page.getByRole("dialog", { name: "Editar vencimiento" });
    await renglon(page, "NIC").click();
    // La relectura de después del PUT queda esperando.
    const relectura = await demorar(page, "**/api/v1/admin/servicios", { status: 503 });
    await page.route(PUT_NIC, (r) => r.fulfill(json(cuerpo)));
    await hoja.getByLabel("Qué vence").fill("Recién guardado");
    await enviar(hoja).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await renglon(page, "NIC").click();
    await expect(hoja.getByLabel("Qué vence")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    relectura.soltar();
    await renglon(page, "NIC").click();
    await expect(hoja.getByLabel("Qué vence")).toBeVisible();
    await expect(hoja.getByText("Tenés cambios sin guardar.")).toHaveCount(0);
  });
}

test("en el teléfono, si la sesión vence con la hoja cerrada no tapa el ingreso con un aviso", async ({ page }) => {
  await panel(page, []);
  let soltar!: () => void;
  const freno = new Promise<void>((listo) => (soltar = listo));
  await page.route(POSTS, async (r) => {
    await freno;
    await r.fulfill(json({ detail: "Vencida" }, 401));
  });
  await page.route("**/api/v1/auth/refresh", (r) => r.fulfill(json({ detail: "Vencida" }, 401)));
  await abrir(page);
  const hoja = await cargarNeon(page);
  await enviar(hoja).click();
  await page.keyboard.press("Escape");
  soltar();
  await page.waitForURL(/\/login/);
  await page.waitForTimeout(800);
  await expect(page.getByText("No se pudo guardar")).toHaveCount(0);
});

test("en el teléfono, corregir después de un alta y volver a guardar es un PUT al creado", async ({ page }) => {
  await panel(page, []);
  const lento = await demorar(page, POSTS, json(DOMINIO, 201));
  const puts: unknown[] = [];
  await page.route(PUT_NIC, async (r) => {
    puts.push({ metodo: r.request().method(), concepto: r.request().postDataJSON().concepto });
    await r.fulfill(json(DOMINIO));
  });
  await abrir(page);
  const hoja = await cargarNeon(page);
  await enviar(hoja).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Cargar un vencimiento" }).click();
  await page.getByRole("dialog").getByLabel("Qué vence").fill("Plan corregido");
  await soltarYEsperar(page, lento);
  await enviar(page.getByRole("dialog", { name: "Editar vencimiento" })).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(puts).toEqual([{ metodo: "PUT", concepto: "Plan corregido" }]);
  expect(lento.pedidos).toEqual(["POST"]);
});

// ── Cuarta revisión (2026-12-26): que «Guardando…» se libere siempre ──

const TARDO = "El servidor tardó en responder. Fijate en «Próximos» si ya aparece antes de guardar otra vez.";

test("en el teléfono, si el guardado falla y la relectura queda colgada, «Guardar» se libera", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-26T12:00:00-03:00") });
  await panel(page, []);
  await page.route(POSTS, (r) => r.fulfill(json({ detail: "No hay lugar." }, 409)));
  await abrir(page);
  const hoja = await cargarNeon(page);
  await page.route("**/api/v1/admin/servicios", () => {});
  await enviar(hoja).click();
  await expect(hoja.getByText("No hay lugar.")).toBeVisible();
  await page.clock.runFor(13_000);
  await expect(enviar(hoja)).toHaveText("Guardar");
  await expect(enviar(hoja)).toBeEnabled();
});

test("en el teléfono, un alta cortada por tiempo manda a mirar «Próximos» antes de repetir", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-26T12:00:00-03:00") });
  await panel(page, []);
  await page.route(POSTS, () => {});
  await abrir(page);
  const hoja = await cargarNeon(page);
  await enviar(hoja).click();
  await expect(enviar(hoja)).toHaveText("Guardando…");
  await page.clock.runFor(91_000);
  await expect(hoja.getByText(TARDO)).toBeVisible();
  await expect(enviar(hoja)).toBeEnabled();
});

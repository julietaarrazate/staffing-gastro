import { test, expect, type Locator, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * «Servicios» del panel: el almanaque de vencimientos (lo que vence cada día,
 * cuánto hay que pagar en el mes, por moneda) y el uso y cupo de cada servicio
 * con semáforo (ADR-0030).
 */
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const ADMIN = { id: "admin-1", email: "admin@oido.test", full_name: "Ana Admin", role: "admin", status: "active", is_active: true, is_verified: true };
const medicion = (nombre: string, porcentaje: number, semaforo: string, detalle: string) => ({
  nombre,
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
    medicion("Neon, espacio de la base", 41, "verde", "420 de 1024 MB"),
    medicion("Neon, horas de cómputo de la base", 96.4, "rojo", "96.4 de 100 horas de cómputo del mes"),
  ]),
  servicio("resend", "Resend", "amarillo", [medicion("Mails de hoy", 82, "amarillo", "78 de 95 mails de hoy (tope propio)")]),
  servicio("gemini", "Gemini", "verde", [medicion("Gemini (asistente y «describí el turno»)", 0, "verde", "sin llamadas hoy")]),
  servicio("cloudinary", "Cloudinary", "sin_dato", []),
  servicio("cloudflare", "Cloudflare", "a_mano", [], { medido: false, plan: "Workers Paid, unos USD 5 por mes", que_mirar: "Los pedidos del mes del Worker." }),
  servicio("render", "Render", "a_mano", [], { medido: false, que_mirar: "Las horas gratis del mes." }),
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

async function panel(page: Page, vencimientos: unknown[], limites: { desde?: string; hasta?: string; hoy?: string } = {}) {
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
        servicios: SERVICIOS,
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
      const neon = page.getByTestId("servicios-medidos").getByTestId("servicio-neon");
      await expect(neon.locator("[data-semaforo]").first()).toHaveText("Al límite");
      await expect(neon.getByRole("progressbar")).toHaveCount(2);
      await expect(neon).toContainText("96 %");
      await expect(neon).toContainText("Si llega al tope, se corta hasta el mes que viene; no cobra.");
      await expect(page.getByTestId("servicio-resend").locator("[data-semaforo]").first()).toHaveText("Cerca del tope");
      await expect(page.getByTestId("servicio-gemini").locator("[data-semaforo]").first()).toHaveText("Bien");
      // Se mide, pero ahora no hay lectura: no se pinta de verde.
      await expect(page.getByTestId("servicio-cloudinary")).toContainText("Sin dato");
      await expect(page.getByTestId("servicio-cloudinary")).toContainText("Ahora no se pudo leer el uso");
      // Cloudflare es pago y se mira en su panel.
      const cloudflare = page.getByTestId("servicios-a-mano").getByTestId("servicio-cloudflare");
      await expect(cloudflare).toContainText("Workers Paid");
      await expect(cloudflare).toContainText("Se mira a mano");
      await expect(cloudflare.getByRole("link", { name: "Abrir el panel de Cloudflare" })).toHaveAttribute("href", "https://panel.example/cloudflare");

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
    await page.screenshot({ path: `${process.env.CAPTURAS}/admin-servicios_dialogo_390_light.png` });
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

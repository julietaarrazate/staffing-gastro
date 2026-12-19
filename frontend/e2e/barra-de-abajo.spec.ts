import { test, expect, type Page } from "@playwright/test";
import { blockExternalHosts, injectSession, mockEmptyNotifications, setTheme, skipSplash } from "./mocks";

/**
 * La barra de abajo del celular (`components/BottomNav.tsx`): las pestañas de
 * cada rol tienen que entrar enteras y repartidas en 360 y en 320 px, ahora
 * DENTRO de la píldora flotante (a 16 px de los costados; el comercio tiene
 * además el «+» de «Publicar turno» en el centro, entre dos pestañas de cada lado). Con
 * seis pestañas (hoy son cinco) el trabajador veía «Perfil» cortada en el borde derecho: cada
 * pestaña pedía más ancho del que le tocaba. Se mide con la barra renderizada,
 * no con el código (el viewport es lo que decide).
 */

const CUENTAS = {
  worker: { ruta: "/feed", pestanas: 5 },
  employer: { ruta: "/shifts", pestanas: 4 },
  admin: { ruta: "/admin/seguridad", pestanas: 4 },
} as const;

async function abrir(page: Page, role: keyof typeof CUENTAS, extra: object = {}) {
  await injectSession(page);
  await skipSplash(page);
  await blockExternalHosts(page);
  await page.route("**/api/v1/**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ status: 200, contentType: "application/json", body: "[]" })
      : route.continue()
  );
  await mockEmptyNotifications(page);
  await page.route("**/api/v1/auth/2fa", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        enabled: !("two_factor_setup_required" in extra),
        enabled_at: null,
        recovery_codes_left: 8,
      }),
    })
  );
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "user-1",
        email: `${role}@oido.test`,
        full_name: "Cuenta de prueba",
        role,
        status: "active",
        is_verified: true,
        ...extra,
      }),
    })
  );
  await page.goto(CUENTAS[role].ruta);
}

for (const ancho of [360, 320]) {
  for (const role of Object.keys(CUENTAS) as Array<keyof typeof CUENTAS>) {
    test(`barra de abajo (${role}) a ${ancho} px: pestañas enteras y repartidas`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: ancho, height: 740 });
      await abrir(page, role);

      const barra = page.getByRole("navigation", { name: "Secciones", exact: true });
      await expect(barra).toBeVisible();
      // El «+» de «Publicar turno» del comercio vive en el centro de la píldora:
      // no es una pestaña (se cuenta y se mide aparte).
      const pestanas = barra.locator("a:not(.barra-app-mas)");
      await expect(barra.getByRole("link")).toHaveCount(CUENTAS[role].pestanas + (role === "employer" ? 1 : 0));
      await expect(pestanas).toHaveCount(CUENTAS[role].pestanas);

      const pildora = await barra.boundingBox();
      expect(pildora).not.toBeNull();
      // La píldora flota: separada de los costados y sin salirse de la pantalla.
      expect(pildora!.x).toBeGreaterThanOrEqual(12);
      expect(pildora!.x + pildora!.width).toBeLessThanOrEqual(ancho - 12 + 0.5);

      const cajas = await pestanas.evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          // Lo que el texto realmente ocupa: no puede salirse de su pestaña.
          const texto = document.createRange();
          texto.selectNodeContents(el);
          const t = texto.getBoundingClientRect();
          return { x: r.x, right: r.right, width: r.width, height: r.height, tLeft: t.left, tRight: t.right };
        })
      );
      for (const c of cajas) {
        // Cada pestaña entra DENTRO de la píldora, no sólo de la pantalla.
        expect(c.x).toBeGreaterThanOrEqual(pildora!.x - 0.5);
        expect(c.right).toBeLessThanOrEqual(pildora!.x + pildora!.width + 0.5);
        // Área táctil mínima de alto (44 px).
        expect(c.height).toBeGreaterThanOrEqual(44);
        expect(c.tLeft).toBeGreaterThanOrEqual(c.x - 0.5);
        expect(c.tRight).toBeLessThanOrEqual(c.right + 0.5);
      }
      // Repartidas: todas del mismo ancho, y entre todas llenan la píldora
      // (le queda sólo su relleno de 4 px a cada lado).
      const anchos = cajas.map((c) => c.width);
      expect(Math.max(...anchos) - Math.min(...anchos)).toBeLessThan(1);
      expect(cajas[0].x - pildora!.x).toBeLessThanOrEqual(6);
      expect(pildora!.x + pildora!.width - cajas[cajas.length - 1].right).toBeLessThanOrEqual(6);
      // El «+» de «Publicar turno» del comercio va en el centro de la píldora,
      // con dos pestañas de cada lado, y no pisa a ninguna.
      if (role === "employer") {
        const mas = await barra.getByRole("link", { name: "Publicar turno" }).boundingBox();
        expect(mas).not.toBeNull();
        expect(mas!.x + mas!.width / 2).toBeCloseTo(pildora!.x + pildora!.width / 2, 0);
        expect(mas!.x).toBeGreaterThanOrEqual(pildora!.x);
        expect(mas!.x + mas!.width).toBeLessThanOrEqual(pildora!.x + pildora!.width);
        const izq = cajas.filter((c) => c.right <= mas!.x + 0.5);
        const der = cajas.filter((c) => c.x >= mas!.x + mas!.width - 0.5);
        expect(izq).toHaveLength(2);
        expect(der).toHaveLength(2);
        // Nada se pisa: entre cada pestaña y el «+» no hay solapamiento y el
        // toque de cada pestaña sigue en 44 px o más de ancho.
        for (const c of [...izq, ...der]) expect(c.width).toBeGreaterThanOrEqual(44);
        // Sobresale unos 10 px por arriba de la píldora, sin salirse de la pantalla.
        const sobresale = pildora!.y - mas!.y;
        expect(sobresale).toBeGreaterThanOrEqual(8);
        expect(sobresale).toBeLessThanOrEqual(13);
      }
      // Y la página no se ensancha por la barra.
      const sobra = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(sobra).toBeLessThanOrEqual(0);
    });
  }
}

test("admin con el alta de dos pasos pendiente: se sabe al abrir la sesión y no pide notificaciones", async ({
  page,
}) => {
  const pedidos: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/v1/notifications")) pedidos.push(req.url());
  });
  await abrir(page, "admin", { two_factor_setup_required: true });

  // Sin barra de abajo ni campanita, y ni un pedido de avisos desde la primera
  // carga (no hace falta esperar al primer 403 del panel).
  await expect(page.getByText("Administración").first()).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Secciones", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Avisos" })).toHaveCount(0);
  expect(pedidos).toEqual([]);
});

// Con la barra flotante (2026-11-20, docs/historial/2026-11-20-barra-flotante-y-encabezado.md):
// una píldora sin vidrio. Con «Pase» (2026-12-14, ADR-0039) lo activo ya no es
// un óvalo detrás del ícono: es la tinta y una raya tomate de 3 px debajo del
// nombre (no la raya de arriba, de borde, de la dirección «con relieve»). Los
// nombres de las secciones se leen (4,5) y la raya se distingue del fondo (3),
// en claro y de noche.
for (const theme of ["light", "dark"] as const) {
  test(`${theme}: la activa lleva su raya tomate, sin óvalo ni vidrio, y todo se lee`, async ({ page }) => {
    await setTheme(page, theme);
    await abrir(page, "worker");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const barra = page.getByRole("navigation", { name: "Secciones", exact: true });
    await expect(barra.getByRole("link", { name: "Inicio" })).toHaveAttribute("aria-current", "page");

    const m = await barra.evaluate((nav) => {
      const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
      const lum = ([r, g, b]: number[]) => {
        const c = [r, g, b].map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      };
      const ratio = (a: string, b: string) => {
        const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((p, q) => q - p);
        return (x + 0.05) / (y + 0.05);
      };
      const componer = (arriba: string, abajo: string) => {
        const [r, g, b, a = 1] = rgb(arriba);
        const [r2, g2, b2] = rgb(abajo);
        return `rgb(${r * a + r2 * (1 - a)}, ${g * a + g2 * (1 - a)}, ${b * a + b2 * (1 - a)})`;
      };
      const n = getComputedStyle(nav);
      return {
        fondo: n.backgroundColor,
        desenfoque: n.backdropFilter,
        pestanas: [...nav.querySelectorAll("a")].map((a) => {
          const st = getComputedStyle(a);
          const icono = a.querySelector(".barra-app-icono") as HTMLElement;
          const ic = getComputedStyle(icono);
          return {
            activa: a.getAttribute("aria-current") === "page",
            raya: st.borderTopWidth,
            letra: ratio(st.color, n.backgroundColor),
            // El óvalo era el fondo del ícono: ya no lo lleva ninguna pestaña.
            ovalo: ic.backgroundColor !== "rgba(0, 0, 0, 0)" && ic.backgroundColor !== "transparent",
            // La raya es el `::after` de la pestaña; sólo la activa la tiene.
            ...(() => {
              const r = getComputedStyle(a, "::after");
              const hay = r.content !== "none" && r.backgroundColor !== "rgba(0, 0, 0, 0)" && r.backgroundColor !== "transparent";
              return {
                rayaAbajo: hay,
                rayaColor: r.backgroundColor,
                rayaAlto: r.height,
                rayaAncho: r.width,
                // Contraste de la raya con el fondo de la píldora.
                rayaSobreFondo: hay ? ratio(componer(r.backgroundColor, n.backgroundColor), n.backgroundColor) : 0,
                // La raya asoma 2 px por debajo de la pestaña: tiene que entrar en la píldora.
                rayaEntra: a.getBoundingClientRect().bottom + 2 <= nav.getBoundingClientRect().bottom,
              };
            })(),
            // Ningún otro elemento de la pestaña lleva fondo propio.
            otrosFondos: [...a.querySelectorAll("*")].filter((el) => {
              if (el === icono) return false;
              const bg = getComputedStyle(el).backgroundColor;
              return bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent";
            }).length,
          };
        }),
      };
    });
    // Sin vidrio: fondo opaco y sin desenfoque.
    expect(rgb4(m.fondo)).toBe(1);
    expect(m.desenfoque).toBe("none");
    for (const p of m.pestanas) {
      expect(p.letra).toBeGreaterThanOrEqual(4.5);
      expect(p.otrosFondos).toBe(0);
      // Ya no hay raya de 3 px arriba (el borde de la dirección «con relieve»).
      expect(p.raya).toBe("0px");
      // Ninguna lleva óvalo.
      expect(p.ovalo).toBe(false);
      // La raya tomate de abajo sólo la lleva la activa.
      expect(p.rayaAbajo).toBe(p.activa);
      if (p.activa) {
        // El mismo tomate del botón de día; de noche, el más claro (llega a 3:1 contra la píldora).
        expect(p.rayaColor).toBe(theme === "light" ? "rgb(184, 50, 28)" : "rgb(214, 59, 34)");
        expect(p.rayaAlto).toBe("3px");
        expect(p.rayaAncho).toBe("18px");
        expect(p.rayaSobreFondo).toBeGreaterThanOrEqual(3);
        expect(p.rayaEntra).toBe(true);
      }
    }
    expect(m.pestanas.filter((p) => p.activa)).toHaveLength(1);
    // El foco de teclado se ve: la pestaña apaga el contorno global
    // (`foco-propio`) y tiene que dibujar el suyo, por dentro (por fuera lo
    // cortaba el borde de la pantalla).
    const inicio = barra.getByRole("link", { name: "Inicio" });
    await inicio.focus();
    const foco = await inicio.evaluate((a) => {
      const st = getComputedStyle(a);
      const anillo = getComputedStyle(a, "::after");
      return {
        visible: a.matches(":focus-visible"),
        contorno: st.outlineStyle !== "none" && parseFloat(st.outlineWidth) > 0,
        anillo: anillo.boxShadow.includes("inset"),
        costados: [parseFloat(anillo.left), parseFloat(anillo.right)],
      };
    });
    expect(foco.visible).toBe(true);
    // Un indicador, el que sea: contorno propio o anillo de adentro.
    expect(foco.contorno || foco.anillo, "la pestaña con foco de teclado no muestra ningún indicador").toBe(true);
    // Si es el anillo de adentro, sin pegarse a los costados.
    if (foco.anillo) expect(Math.min(...foco.costados)).toBeGreaterThanOrEqual(1);
  });
}

// Alfa de un color computado (1 si es rgb() sin alfa).
function rgb4(color: string): number {
  const partes = color.match(/[\d.]+/g) ?? [];
  return partes.length === 4 ? Number(partes[3]) : 1;
}

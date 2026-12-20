import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { ID_TURNO, prepararGuardian, type Rol } from "./guardian-mocks";

/**
 * EL GUARDIÁN DE DISEÑO (Julieta, 2026-12-20; docs/reference/GUARDIAN_DISENO.md).
 *
 * Recorre TODAS las pantallas de la tabla `PANTALLAS`, en tema claro y oscuro, a
 * 390 y a 1280 px, y falla si se rompe una regla de diseño:
 *   1. Una sola acción en tomate, visible y habilitada.
 *   2. Contraste (axe-core, regla `color-contrast`).
 *   3. Nada se sale del ancho (salvo carruseles con scroll horizontal a propósito).
 *   4. Ningún error de JavaScript de la app (`pageerror`).
 *
 * Pantalla nueva = una línea en `PANTALLAS`. Sin excepciones silenciosas: cada
 * excepción lleva su porqué y, si es deuda, un TODO.
 */

type Pantalla = {
  ruta: string;
  rol: Rol;
  /** Acciones en tomate habilitadas y visibles. Por defecto, como mucho 1 (la regla es «una sola
   * acción en tomate por pantalla»). `1` exige que haya una; `0`, que no haya ninguna. */
  tomates?: number | { min: number; max: number };
  /** Por qué esta pantalla no lleva exactamente un tomate (decisión o deuda). */
  porqueTomates?: string;
  /** Reglas que hoy no cumple y por qué. Cada una es deuda con TODO, no un permiso. */
  excepciones?: Partial<Record<"tomate" | "contraste" | "desborde" | "errores", string>>;
  /** Texto que tiene que estar a la vista antes de medir (la pantalla ya cargó). */
  espera?: string | RegExp;
  /** Deja la pantalla en el estado que se mide (p. ej. escribir en el campo para habilitar «Enviar»). */
  antes?: (page: Page) => Promise<void>;
};

/** Escribe en el primer campo de texto a la vista, para que la acción que depende de él quede habilitada. */
const escribir = (texto: string) => async (page: Page) => {
  await page.locator("textarea:visible, input:visible").first().fill(texto);
};

export const PANTALLAS: Pantalla[] = [
  // --- Público y acceso ---
  { ruta: "/", rol: "publico", tomates: { min: 1, max: 99 }, porqueTomates: "La landing «Pase» (ADR-0037) tiene su propia jerarquía de llamadas." },
  { ruta: "/login", rol: "publico", tomates: 1 },
  { ruta: "/register", rol: "publico", porqueTomates: "«Crear cuenta» arranca deshabilitado hasta completar el formulario." },
  { ruta: "/recuperar", rol: "publico", tomates: 1 },
  { ruta: "/restablecer?token=abc", rol: "publico", tomates: 1 },
  { ruta: "/terminos", rol: "publico" },
  { ruta: "/privacidad", rol: "publico" },
  { ruta: "/como-funciona", rol: "publico" },
  { ruta: "/para-comercios", rol: "publico", },
  { ruta: "/para-trabajar", rol: "publico", },
  { ruta: "/precios", rol: "publico", },
  { ruta: "/puestos", rol: "publico" },
  { ruta: "/buenos-aires", rol: "publico", },
  // --- Trabajador ---
  { ruta: "/feed", rol: "trabajador", porqueTomates: "En el celular la tarjeta lleva «Ver el turno» (no tomate); en la compu, «Postularme»." },
  { ruta: "/buscar", rol: "trabajador", tomates: 1 },
  { ruta: "/my-shifts", rol: "trabajador", porqueTomates: "«Llegué» es gris hasta la hora del turno." },
  { ruta: `/turno/${ID_TURNO}`, rol: "trabajador", tomates: 1 },
  { ruta: "/chats", rol: "trabajador", tomates: 0, porqueTomates: "Lista de chats: sin acción principal." },
  { ruta: "/chats/s1", rol: "trabajador", tomates: 1, antes: escribir("Llego 19:45"), porqueTomates: "«Enviar» es el único tomate; la burbuja propia en oscuro es tomate (pedido de Julieta) pero no es una acción." },
  { ruta: "/profile", rol: "trabajador" },
  { ruta: "/profile/edit", rol: "trabajador", tomates: 1 },
  { ruta: "/profile/settings", rol: "trabajador" },
  { ruta: "/workers/wp-1", rol: "comercio" },
  { ruta: "/support", rol: "trabajador", tomates: 1 },
  { ruta: "/support/t1", rol: "trabajador" },
  // --- Comercio ---
  { ruta: "/shifts", rol: "comercio", tomates: 1 },
  { ruta: "/shifts/new", rol: "comercio" },
  { ruta: "/shifts/new-event", rol: "comercio" },
  { ruta: `/shifts/${ID_TURNO}/candidates`, rol: "comercio", tomates: 1 },
  { ruta: `/shifts/${ID_TURNO}/edit`, rol: "comercio" },
  { ruta: "/subscription", rol: "comercio", tomates: 1 },
  { ruta: "/profile", rol: "comercio" },
  { ruta: "/companies/c-1", rol: "trabajador" },
  { ruta: "/chats", rol: "comercio", tomates: 0 },
  { ruta: "/favorites", rol: "comercio", tomates: 0 },
  // --- Administración ---
  { ruta: "/admin", rol: "admin" },
  { ruta: "/admin/en-vivo", rol: "admin" },
  { ruta: "/admin/personas", rol: "admin" },
  { ruta: "/admin/personas/u0", rol: "admin" },
  { ruta: "/admin/verificacion", rol: "admin" },
  { ruta: "/admin/support", rol: "admin" },
  { ruta: "/admin/leads", rol: "admin", tomates: 1 },
  { ruta: "/admin/metricas", rol: "admin" },
  { ruta: "/admin/registro", rol: "admin" },
  { ruta: "/admin/servicios", rol: "admin", tomates: 1 },
  { ruta: "/admin/herramientas", rol: "admin" },
  { ruta: "/admin/seguridad", rol: "admin" },
];

const TOMATE = "rgb(184, 50, 28)";
const VIEWPORTS = [
  { ancho: 390, alto: 844 },
  { ancho: 1280, alto: 800 },
] as const;

async function medir(page: Page) {
  return page.evaluate((tomate) => {
    const visible = (e: Element) => {
      const r = e.getBoundingClientRect();
      const cs = getComputedStyle(e);
      return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && !e.closest("[aria-hidden='true'], [inert]");
    };
    const desc = (e: Element) => `${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/).slice(0, 2).join(".") : ""} «${(e.textContent ?? "").trim().slice(0, 30)}»`;

    // El «+» de la barra de abajo/arriba es chrome persistente (los specs de cada área ya lo
    // dejan afuera al contar sólo `main`): no cuenta como la acción de la pantalla.
    const tomates = [...document.querySelectorAll("button, a, [role='button']")]
      .filter((e) => {
        if (e.matches(".barra-app-mas, .barra-compu-mas") || !visible(e) || (e as HTMLButtonElement).disabled || e.getAttribute("aria-disabled") === "true") return false;
        const cs = getComputedStyle(e);
        return cs.backgroundColor.includes(tomate) || cs.backgroundImage.includes(tomate);
      })
      .map(desc);

    const vw = window.innerWidth;
    const scrollea = (e: Element | null) => {
      for (let n = e; n && n !== document.body; n = n.parentElement) {
        const ox = getComputedStyle(n).overflowX;
        if (ox === "auto" || ox === "scroll" || ox === "hidden" || ox === "clip") return true;
      }
      return false;
    };
    const desbordan = [...document.body.querySelectorAll("*")]
      .filter((e) => {
        if (!visible(e) || getComputedStyle(e).position === "fixed") return false;
        const r = e.getBoundingClientRect();
        return (r.right > vw + 1 || r.left < -1) && !scrollea(e);
      })
      .slice(0, 5)
      .map(desc);
    const scrollW = document.scrollingElement ? document.scrollingElement.scrollWidth : 0;
    return { tomates, desbordan, scrollW, vw };
  }, TOMATE);
}

for (const p of PANTALLAS) {
  for (const tema of ["light", "dark"] as const) {
    for (const vp of VIEWPORTS) {
      test(`${p.rol} ${p.ruta} · ${tema} · ${vp.ancho}px`, async ({ page }) => {
        const errores: string[] = [];
        page.on("pageerror", (e) => errores.push(e.message));
        await page.setViewportSize({ width: vp.ancho, height: vp.alto });
        await prepararGuardian(page, p.rol, tema);
        await page.goto(p.ruta);
        await expect(page.locator("html")).toHaveAttribute("data-theme", tema);
        if (p.espera) await expect(page.getByText(p.espera).first()).toBeVisible();
        else await page.waitForLoadState("networkidle");
        await page.waitForTimeout(600);
        if (p.antes) await p.antes(page);

        const fallas: string[] = [];
        const ex = p.excepciones ?? {};
        const m = await medir(page);

        // 1. Tomate
        const rango = typeof p.tomates === "object" ? p.tomates : p.tomates === undefined ? { min: 0, max: 1 } : { min: p.tomates, max: p.tomates };
        if (process.env.GUARDIAN_CUENTA) console.log(`CUENTA ${p.rol} ${p.ruta} ${tema} ${vp.ancho} ${m.tomates.length} ${m.tomates.join("|")}`);
        if (!ex.tomate && (m.tomates.length < rango.min || m.tomates.length > rango.max)) {
          fallas.push(`tomates: hay ${m.tomates.length} (se esperaban ${rango.min === rango.max ? rango.min : `${rango.min} a ${rango.max}`}): ${m.tomates.join(" | ")}`);
        }
        // 2. Contraste
        if (!ex.contraste) {
          const axe = await new AxeBuilder({ page })
            .withRules(["color-contrast"])
            // La decoración oculta al lector de pantalla (p. ej. la cinta de puestos de la landing, a propósito casi invisible) no exige contraste (WCAG 1.4.3, «pure decoration»).
            .exclude("[aria-hidden='true']")
            .analyze();
          const malos = axe.violations.flatMap((v) => v.nodes.map((n) => `${n.target.join(" ")} (${(n.any[0]?.data as { contrastRatio?: number } | undefined)?.contrastRatio ?? "?"})`));
          if (malos.length) fallas.push(`contraste: ${malos.length} elementos: ${malos.slice(0, 5).join(" | ")}`);
        }
        // 3. Desborde
        if (!ex.desborde) {
          if (m.scrollW > m.vw) fallas.push(`desborde: la página scrollea a lo ancho (${m.scrollW} > ${m.vw})`);
          if (m.desbordan.length) fallas.push(`desborde: se salen del ancho: ${m.desbordan.join(" | ")}`);
        }
        // 4. Errores de la app (los de JavaScript y la pantalla «Algo salió mal» de la app,
        // que atrapa el error y por eso no llega como `pageerror`)
        if (await page.getByRole("heading", { name: "Algo salió mal" }).first().isVisible()) errores.push("se mostró la pantalla «Algo salió mal» (error de render atrapado)");
        if (!ex.errores && errores.length) fallas.push(`errores de JavaScript: ${errores.slice(0, 3).join(" | ")}`);

        expect(fallas, fallas.join("\n")).toEqual([]);
      });
    }
  }
}

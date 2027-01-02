import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { ANTES_DEL_TURNO, ID_TURNO as ID_TURNO_SERVIDOR, PUERTO_TURNO } from "./turno-api-simulada";
import { ID_POR_CONFIRMAR, ID_TURNO, prepararGuardian, type Rol } from "./guardian-mocks";
import { enDias, pasarApertura } from "./mocks";
import { armarTurno, seguir as seguirTurno } from "./turno-pasos";
import { elegirBarrio, ponerHorario, seguir, sumarPuesto } from "./evento-pasos";

/**
 * EL GUARDIÁN DE DISEÑO (Julieta, 2026-12-20; docs/reference/GUARDIAN_DISENO.md).
 *
 * Recorre TODAS las pantallas de la tabla `PANTALLAS`, en tema claro y oscuro, a
 * 390 y a 1280 px, y falla si se rompe una regla de diseño:
 *   1. Una sola acción en tomate, visible y habilitada.
 *   2. Contraste (axe-core, regla `color-contrast`), también un texto del color de su fondo.
 *   3. Nada se sale del ancho (salvo carruseles con scroll horizontal a propósito).
 *   4. Ningún error de JavaScript de la app (`pageerror`).
 *   5. Ningún botón principal apagado sin su motivo (`aria-describedby` a un texto que se ve).
 *   6. Ningún estado vacío mudo: todo `[data-estado-vacio]` trae una acción o un «qué hacer».
 *
 * Las filas con `vacio: true` abren la misma pantalla con las listas vacías: así se miden
 * también los estados vacíos (recorrida previa a la beta, 2026-12-20).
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
  /** Cuántos en el celular, si no son los mismos que en la compu. */
  tomatesCelular?: number;
  /** Por qué esta pantalla no lleva exactamente un tomate (decisión o deuda). */
  porqueTomates?: string;
  /** Reglas que hoy no cumple y por qué. Cada una es deuda con TODO, no un permiso. */
  excepciones?: Partial<Record<"tomate" | "contraste" | "desborde" | "errores", string>>;
  /** Texto propio de la pantalla YA cargada (no del esqueleto): se espera antes de medir. Obligatorio. */
  espera: string | RegExp;
  /** La página se arma en el servidor: sólo se mide con la API simulada (`TURNO_API_PORT`, ver `turno-api-simulada.ts`). */
  necesitaApiTurno?: boolean;
  /** Deja la pantalla en el estado que se mide (p. ej. escribir en el campo para habilitar «Enviar»). */
  antes?: (page: Page) => Promise<void>;
  /** La variante con las listas vacías (`VACIABLES` en `guardian-mocks.ts`). */
  vacio?: boolean;
  /** Para distinguir dos filas de la misma ruta (p. ej. otra pestaña). */
  nombre?: string;
};

/** Espera a que terminen las animaciones que terminan. */
const quieta = (page: Page) =>
  page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));

/** El Panel con la tarjeta del evento abierta y un puesto con dos lugares desplegado. */
async function eventoAbierto(page: Page) {
  const evento = page.getByTestId("evento-panel");
  await evento.getByRole("button", { name: /Cena de fin de año/ }).click();
  await evento.getByRole("button", { name: /Bartender/ }).click();
  await expect(evento.getByTestId("evento-turno")).toHaveCount(2);
  await quieta(page);
}

/** El Panel con «Cancelados» abierto y la tarjeta de uno a la vista. */
async function canceladosAbiertos(page: Page) {
  const cancelados = page.getByTestId("panel-cancelados");
  await cancelados.getByRole("button", { name: /^Cancelados/ }).click();
  await cancelados.getByTestId("cancelado-renglon").first().getByRole("button").click();
  await expect(cancelados.getByTestId("shift-card")).toHaveCount(1);
  await quieta(page);
}

/** Escribe en el primer campo de texto a la vista, para que la acción que depende de él quede habilitada. */
const escribir = (texto: string) => async (page: Page) => {
  await page.locator("textarea:visible, input:visible").first().fill(texto);
};

/** Abre una pestaña (Mis turnos no la toma de la URL) y espera su texto. */
const pestana = (nombre: RegExp, texto: string) => async (page: Page) => {
  await page.getByRole("tab", { name: nombre }).or(page.getByRole("button", { name: nombre })).locator("visible=true").first().click();
  await expect(page.getByText(texto).locator("visible=true").first()).toBeVisible();
  // El vacío de la pestaña entra con un fundido: se mide cuando terminó (si no, el contraste
  // sale bajo por la opacidad a medio camino, no por el color).
  await quieta(page);
};

/** «Publicar turno» con todo puesto (el local ya viene) y «Seguir» a la vista. */
const turnoArmado = async (page: Page) => {
  await armarTurno(page, { inicio: enDias(3, "20:00"), fin: enDias(3, "23:30"), pago: "48000" });
  await expect(page.getByRole("button", { name: "Seguir", exact: true })).toBeEnabled();
  await quieta(page);
};
const hastaPublicar = async (page: Page) => {
  await turnoArmado(page);
  await seguirTurno(page);
  await expect(page.getByRole("button", { name: "Publicar turno" })).toBeEnabled();
  await quieta(page);
};

/** «Publicar para un evento», paso por paso, con todo puesto. */
const eventoConPuestos = async (page: Page) => {
  await sumarPuesto(page, /^Mozo/, "48000");
  await sumarPuesto(page, /^Bartender/, "52000", 2);
  await quieta(page);
};
const eventoCuando = async (page: Page) => {
  await eventoConPuestos(page);
  await ponerHorario(page, enDias(3, "20:00"), enDias(3, "23:30"));
  // Con el comercio sin punto en el mapa, la zona se elige en su hoja.
  if (await page.getByText("Elegí la zona").first().isVisible()) await elegirBarrio(page, "Palermo");
  await expect(page.getByRole("button", { name: "Seguir" })).toBeEnabled();
  await quieta(page);
};
const eventoPublicar = async (page: Page) => {
  await eventoCuando(page);
  await seguir(page);
  await page.getByLabel("Nombre del evento").fill("Boda Martínez");
  await expect(page.getByRole("button", { name: "Publicar evento" })).toBeEnabled();
  await quieta(page);
};

/** La landing abre con una pila de fotos (`Apertura.tsx`) y recién después entra el texto: se mide con todo puesto. */
const trasLaApertura = async (page: Page) => {
  await pasarApertura(page);
  await quieta(page);
  await expect(page.locator(".pase-entra:has(#hero-ctas)")).toHaveCSS("opacity", "1");
};

export const PANTALLAS: Pantalla[] = [
  // --- Público y acceso ---
  { ruta: "/", rol: "publico", tomates: { min: 1, max: 99 }, porqueTomates: "La landing «Pase» (ADR-0037) tiene su propia jerarquía de llamadas.", espera: /encontrá tu mozo/i, antes: trasLaApertura },
  { ruta: "/login", rol: "publico", tomates: 1, espera: "Entrá para ver tus turnos" },
  { ruta: "/register", rol: "publico", espera: "Dejá tu perfil listo" },
  {
    ruta: "/register",
    rol: "publico",
    nombre: "· formulario",
    tomates: 0,
    porqueTomates: "«Crear cuenta» arranca deshabilitado (con su motivo debajo) hasta completar el formulario.",
    espera: "Dejá tu perfil listo",
    antes: async (page) => {
      await page.getByRole("button", { name: "Quiero trabajar" }).click();
      await expect(page.getByTestId("motivo-crear-cuenta")).toBeVisible();
    },
  },
  { ruta: "/recuperar", rol: "publico", tomates: 1, espera: "Te mandamos un enlace" },
  { ruta: "/restablecer?token=abc", rol: "publico", tomates: 1, espera: "Escribila dos veces" },
  { ruta: "/terminos", rol: "publico", espera: "Términos y condiciones" },
  { ruta: "/privacidad", rol: "publico", espera: "Política de privacidad" },
  { ruta: "/como-funciona", rol: "publico", espera: "Cómo funciona Oído" },
  { ruta: "/para-comercios", rol: "publico", espera: /personal gastronómico para cubrir/i },
  { ruta: "/para-trabajar", rol: "publico", espera: "Trabajo en gastronomía por turno" },
  { ruta: "/precios", rol: "publico", espera: "Cuánto cuesta Oído" },
  { ruta: "/puestos", rol: "publico", espera: "Puestos gastronómicos" },
  { ruta: "/buenos-aires", rol: "publico", espera: /personal gastronómico en buenos aires/i },
  // --- Trabajador ---
  { ruta: "/feed", rol: "trabajador", porqueTomates: "En el celular la tarjeta lleva «Ver el turno» (no tomate); en la compu, «Postularme».", espera: "Hay turno a la vuelta" },
  { ruta: "/buscar", rol: "trabajador", tomates: 1, espera: /2 turnos/ },
  { ruta: "/my-shifts", rol: "trabajador", porqueTomates: "«Llegué» es gris hasta la hora del turno.", espera: "Bar Lavalle" },
  { ruta: `/turno/${ID_TURNO_SERVIDOR}`, rol: "trabajador", tomates: 1, espera: "Postularme", necesitaApiTurno: true },
  { ruta: "/chats", rol: "trabajador", tomates: 0, porqueTomates: "Lista de chats: sin acción principal.", espera: "Un chat por cada turno" },
  { ruta: "/chats/s1", rol: "trabajador", tomates: 1, antes: escribir("Llego 19:45"), porqueTomates: "«Enviar» es el único tomate; la burbuja propia en oscuro es tomate (pedido de Julieta) pero no es una acción.", espera: "Sí, llego 19:45." },
  { ruta: "/profile", rol: "trabajador", espera: "Mozo/a y Bartender" },
  { ruta: "/profile/edit", rol: "trabajador", tomates: 0, porqueTomates: "El resumen por partes: cada renglón abre la suya, ninguno es la acción principal.", espera: "Tu ficha" },
  {
    ruta: "/profile/edit",
    rol: "trabajador",
    nombre: "· una parte abierta",
    tomates: 1,
    espera: "Tu ficha",
    antes: async (page) => {
      await page.getByRole("button", { name: /^Oficio/ }).click();
      await expect(page.getByRole("dialog", { name: "Oficio" })).toBeVisible();
      await quieta(page);
    },
  },
  { ruta: "/profile/settings", rol: "trabajador", espera: "Apariencia" },
  { ruta: "/workers/wp-1", rol: "comercio", espera: "Invitar a un turno" },
  { ruta: "/support", rol: "trabajador", tomates: 1, espera: "No puedo subir mi CV" },
  { ruta: "/chats/s1", rol: "trabajador", nombre: "· sin escribir", tomates: 0, porqueTomates: "«Enviar» está apagado hasta escribir.", espera: "Sí, llego 19:45." },
  { ruta: "/assistant", rol: "trabajador", tomates: 0, porqueTomates: "«Enviar» está apagado hasta escribir.", espera: "Asistente" },
  { ruta: "/bienvenida", rol: "trabajador", tomates: 0, porqueTomates: "«Continuar» está apagado (con su motivo) hasta elegir el barrio.", espera: "Elegí tu barrio para seguir." },
  { ruta: "/bienvenida", rol: "comercio", tomates: 0, porqueTomates: "«Continuar» está apagado (con su motivo) hasta escribir el nombre.", espera: "Escribí el nombre de tu comercio para seguir." },
  { ruta: "/support/t1", rol: "trabajador", espera: "Probá con una foto" },
  // --- Comercio ---
  { ruta: "/shifts", rol: "comercio", tomates: 1, tomatesCelular: 0, porqueTomates: "En la compu, «Publicar turno». En el celular ese lugar es el «+» de la barra, que no se cuenta: los botones del Panel van claros, con el color en el ícono (Julieta, 2026-12-27).", espera: /Mozo\/a/ },
  { ruta: "/shifts", rol: "comercio", nombre: "· evento abierto", tomates: 1, tomatesCelular: 0, porqueTomates: "El mismo del Panel: la tarjeta del evento no suma ninguno.", espera: "Cena de fin de año", antes: eventoAbierto },
  { ruta: "/shifts", rol: "comercio", nombre: "· cancelados abiertos", tomates: 1, tomatesCelular: 0, porqueTomates: "El mismo del Panel: los cancelados no suman ninguno.", espera: /Cancelados/, antes: canceladosAbiertos },
  { ruta: "/shifts/new", rol: "comercio", tomates: 0, porqueTomates: "«Seguir» está apagado (con su motivo) hasta tocar el día.", espera: "Contalo con tus palabras" },
  { ruta: "/shifts/new", rol: "comercio", nombre: "· con todo", tomates: 1, espera: "Contalo con tus palabras", antes: turnoArmado },
  { ruta: "/shifts/new", rol: "comercio", nombre: "· último paso", tomates: 1, espera: "Contalo con tus palabras", antes: hastaPublicar },
  { ruta: "/shifts/new-event", rol: "comercio", tomates: 0, porqueTomates: "«Seguir» está apagado (con su motivo) hasta armar el evento.", espera: "Sumar un puesto" },
  { ruta: "/shifts/new-event", rol: "comercio", nombre: "· con puestos", tomates: 0, porqueTomates: "«Seguir» sigue apagado: falta el día.", espera: "Sumar un puesto", antes: eventoConPuestos },
  { ruta: "/shifts/new-event", rol: "comercio", nombre: "· cuándo y dónde", tomates: 1, espera: "Sumar un puesto", antes: eventoCuando },
  { ruta: "/shifts/new-event", rol: "comercio", nombre: "· último paso", tomates: 1, espera: "Sumar un puesto", antes: eventoPublicar },
  // Espera el botón y no el título: el título aparece antes de que cargue la ficha, que es donde está el tomate.
  { ruta: `/shifts/${ID_TURNO}/candidates`, rol: "comercio", tomates: 1, espera: "Elegir a Sofía" },
  { ruta: `/shifts/${ID_POR_CONFIRMAR}/candidates`, rol: "comercio", nombre: "· esperando que confirme", tomates: 0, porqueTomates: "Ya eligió a alguien: «Elegir a otra persona» no va en tomate.", espera: "Esperando que Sofía confirme" },
  { ruta: `/shifts/${ID_TURNO}/edit`, rol: "comercio", espera: /Mozo\/a · corregí/ },
  { ruta: "/subscription", rol: "comercio", tomates: 1, espera: "Mejorá tu plan" },
  { ruta: "/profile", rol: "comercio", espera: "Tu reputación arranca" },
  { ruta: "/companies/c-1", rol: "trabajador", espera: "Bar Lavalle" },
  { ruta: "/profile/locales", rol: "comercio", tomates: 0, porqueTomates: "La lista de locales: cada renglón abre el suyo y «Sumar otro local» es un renglón.", espera: "Thames 1810" },
  {
    ruta: "/profile/locales",
    rol: "comercio",
    nombre: "· sumar un local",
    tomates: 0,
    porqueTomates: "«Guardar» está apagado (con su motivo) hasta elegir la dirección.",
    espera: "Thames 1810",
    antes: async (page) => {
      await page.getByRole("button", { name: /Sumar otro local/ }).click();
      await expect(page.getByText("Buscá la dirección y elegila")).toBeVisible();
      await quieta(page);
    },
  },
  {
    ruta: "/profile/locales",
    rol: "comercio",
    nombre: "· editar un local",
    tomates: 1,
    espera: "Thames 1810",
    antes: async (page) => {
      await page.getByRole("button", { name: /Thames 1810/ }).click();
      await expect(page.getByRole("dialog", { name: "Editar local" })).toBeVisible();
      await quieta(page);
    },
  },
  { ruta: "/profile/locales", rol: "comercio", vacio: true, tomates: 1, espera: "Todavía no cargaste ningún local" },
  { ruta: "/chats", rol: "comercio", tomates: 0, espera: "Un chat por cada turno" },
  { ruta: "/favorites", rol: "comercio", tomates: 0, espera: "Juana Pérez" },
  // --- Administración ---
  { ruta: "/admin", rol: "admin", espera: "Ver ausencias" },
  { ruta: "/admin/en-vivo", rol: "admin", espera: /^Todos ?\(?2\)?$/ },
  { ruta: "/admin/en-vivo?vista=personas", rol: "admin", espera: "Beto Cocina" },
  { ruta: "/admin/en-vivo", nombre: "· disponibles cerca", rol: "admin", espera: "2 disponibles cerca", antes: async (page) => {
      await page.getByRole("button", { name: "2 disponibles cerca" }).click();
      await expect(page.getByText("La distancia es aproximada.", { exact: false })).toBeVisible();
      await quieta(page);
    } },
  { ruta: "/admin/personas", rol: "admin", espera: "Ana Mozo" },
  { ruta: "/admin/personas/u0", rol: "admin", espera: "ana@mail.com" },
  { ruta: "/admin/verificacion", rol: "admin", espera: "Ana Prueba" },
  { ruta: "/admin/locales", rol: "admin", tomates: 1, espera: /Conde 1002/ },
  {
    ruta: "/admin/locales",
    rol: "admin",
    nombre: "· rechazar",
    tomates: 1,
    porqueTomates: "Detrás de la hoja sigue «Validar»; «Rechazar local» va en rojo.",
    espera: /Conde 1002/,
    antes: async (page) => {
      await page.getByRole("button", { name: "Rechazar", exact: true }).click();
      await page.getByRole("button", { name: "La dirección está incompleta" }).click();
      await expect(page.getByRole("button", { name: "Rechazar local" })).toBeEnabled();
      await quieta(page);
    },
  },
  {
    ruta: "/admin/locales",
    rol: "admin",
    nombre: "· esperan la constancia",
    tomates: 1,
    espera: /Conde 1002/,
    antes: async (page) => {
      await page.getByRole("button", { name: "Esperan la constancia · 1" }).click();
      await expect(page.getByText("Negocio sin verificar")).toBeVisible();
      await quieta(page);
    },
  },
  { ruta: "/admin/locales", rol: "admin", vacio: true, tomates: 0, espera: "No hay locales para validar" },
  { ruta: "/admin/support", rol: "admin", espera: "No puedo subir mi CV" },
  { ruta: "/admin/leads", rol: "admin", tomates: 1, espera: "Bar 1" },
  { ruta: "/admin/metricas", rol: "admin", espera: /Período:|contra los 7 días anteriores/ },
  { ruta: "/admin/problemas", rol: "admin", tomates: 0, porqueTomates: "Las cuatro salidas pesan lo mismo: ninguna va en tomate hasta confirmar.", espera: "Avisó quien lo trabajó" },
  { ruta: "/admin/registro", rol: "admin", espera: "Todavía no hay acciones" },
  { ruta: "/admin/servicios", rol: "admin", tomates: 1, espera: "Neon" },
  { ruta: "/admin/herramientas", rol: "admin", espera: "Mis cuentas de prueba" },
  { ruta: "/admin/seguridad", rol: "admin", espera: "recuperación" },
  // --- Estados vacíos (cuenta nueva o lista sin nada) ---
  { ruta: "/feed", rol: "trabajador", vacio: true, espera: /No hay (más )?turnos cerca|Todavía no hay turnos cerca/ },
  { ruta: "/buscar", rol: "trabajador", vacio: true, espera: /No hay turnos/ },
  { ruta: "/my-shifts", rol: "trabajador", vacio: true, tomates: 1, espera: "Todavía no hay turno a tu nombre" },
  { ruta: "/my-shifts", rol: "trabajador", vacio: true, nombre: "· Postulaciones", tomates: 1, espera: "Todavía no hay turno a tu nombre", antes: pestana(/^Postulaciones/, "No tenés postulaciones activas") },
  { ruta: "/my-shifts", rol: "trabajador", vacio: true, nombre: "· Guardados", tomates: 1, espera: "Todavía no hay turno a tu nombre", antes: pestana(/^Guardados/, "No tenés turnos guardados") },
  { ruta: "/chats", rol: "trabajador", vacio: true, tomates: 0, espera: "Acá se arreglan los detalles" },
  { ruta: "/support", rol: "trabajador", vacio: true, tomates: 1, espera: "Todavía no hiciste ninguna consulta" },
  { ruta: "/shifts", rol: "comercio", vacio: true, tomates: 1, espera: /Todavía no publicaste turnos|¿Te falta alguien hoy\?/ },
  { ruta: `/shifts/${ID_TURNO}/candidates`, rol: "comercio", vacio: true, espera: "Todavía nadie se postuló" },
  { ruta: "/favorites", rol: "comercio", vacio: true, tomates: 0, espera: "Tu gente de confianza va acá" },
  { ruta: "/admin/en-vivo", rol: "admin", vacio: true, espera: "Nada esperando" },
  { ruta: "/admin/en-vivo?vista=personas", rol: "admin", vacio: true, espera: "Nadie disponible ahora" },
  { ruta: "/admin/personas", rol: "admin", vacio: true, espera: "No hay nadie con ese criterio" },
  { ruta: "/admin/verificacion", rol: "admin", vacio: true, espera: "No hay identidades por revisar" },
  { ruta: "/admin/support", rol: "admin", vacio: true, espera: "No hay consultas acá" },
  { ruta: "/admin/leads", rol: "admin", vacio: true, espera: "Todavía no cargaste comercios" },
  { ruta: "/admin/problemas", rol: "admin", vacio: true, tomates: 0, espera: "No hay turnos en pausa" },
  { ruta: "/admin/servicios", rol: "admin", vacio: true, tomates: 1, espera: "Todavía no hay vencimientos" },
];

const VIEWPORTS = [
  { ancho: 390, alto: 844 },
  { ancho: 1280, alto: 800 },
] as const;

async function medir(page: Page) {
  return page.evaluate(() => {
    // El tomate se lee del token `--color-primary` (no va fijo): una sonda puesta en `body`
    // con `background-color: var(--color-primary)` devuelve el valor ya resuelto a rgb(). Vale lo
    // que resuelve el token en `body`; si una pantalla lo redefine más adentro, no lo ve.
    const sonda = document.createElement("i");
    sonda.style.cssText = "background-color:var(--color-primary);position:absolute;width:0;height:0";
    document.body.appendChild(sonda);
    const tomate = getComputedStyle(sonda).backgroundColor;
    sonda.remove();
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
        return cs.backgroundColor === tomate || cs.backgroundImage.includes(tomate);
      })
      .map(desc);

    const vw = window.innerWidth;
    const scrollea = (e: Element | null) => {
      for (let n = e; n && n !== document.body; n = n.parentElement) {
        const ox = getComputedStyle(n).overflowX;
        // Limitación: `hidden`/`clip` también se tratan como «a propósito», así que un elemento recortado
        // por un `overflow-x: hidden` no se detecta (sí se detecta si hace scrollear la página).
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

    // 5. Botón principal apagado sin motivo. «Principal» = `.boton-relieve` (el `Button`
    // primary y los botones a mano con su clase). Mientras manda (`aria-busy`) no cuenta: no le
    // falta nada. El motivo es el texto de `aria-describedby`, y tiene que verse; la única
    // excepción es un texto `.sr-only` junto a un campo vacío del mismo formulario (o del bloque
    // `[data-campo-y-enviar]`) cuyo texto de ayuda (placeholder) se ve: el «Enviar» del chat, que
    // no lleva un cartel bajo el campo.
    const apagadosSinMotivo = [...document.querySelectorAll("button.boton-relieve")]
      .filter((e) => {
        const b = e as HTMLButtonElement;
        if (!(b.disabled || b.getAttribute("aria-disabled") === "true") || b.getAttribute("aria-busy") === "true" || !visible(b)) return false;
        const textos = (b.getAttribute("aria-describedby") ?? "")
          .split(/\s+/)
          .map((id) => (id ? document.getElementById(id) : null))
          .filter((t): t is HTMLElement => !!t && (t.textContent ?? "").trim().length > 0);
        const seVe = textos.some((t) =>
          t.matches(".sr-only")
            ? !!b.closest("form, [data-campo-y-enviar]")?.querySelector("textarea:placeholder-shown, input:placeholder-shown")
            : visible(t)
        );
        return !seVe;
      })
      .map(desc);

    // 6. Estado vacío mudo: sin botón ni enlace y con un solo renglón (el título).
    const vaciosMudos = [...document.querySelectorAll("[data-estado-vacio]")]
      .filter((e) => visible(e))
      .filter((e) => !e.querySelector("button, a") && e.querySelectorAll("p").length + e.querySelectorAll("h2").length < 2)
      .map(desc);
    return { tomates, desbordan, scrollW, vw, tomate, apagadosSinMotivo, vaciosMudos };
  });
}

for (const p of PANTALLAS) {
  for (const tema of ["light", "dark"] as const) {
    for (const vp of VIEWPORTS) {
      test(`${p.rol} ${p.ruta}${p.vacio ? " (vacía)" : ""}${p.nombre ? ` ${p.nombre}` : ""} · ${tema} · ${vp.ancho}px`, async ({ page }) => {
        test.skip(!!p.necesitaApiTurno && !PUERTO_TURNO, "necesita un build apuntando a una API simulada (TURNO_API_PORT)");
        const errores: string[] = [];
        page.on("pageerror", (e) => errores.push(e.message));
        await page.setViewportSize({ width: vp.ancho, height: vp.alto });
        await prepararGuardian(page, p.rol, tema, { vacio: p.vacio });
        // El turno simulado tiene fecha fija: se lo mira antes de que empiece.
        if (p.necesitaApiTurno) await page.clock.setFixedTime(ANTES_DEL_TURNO);
        await page.goto(p.ruta);
        await expect(page.locator("html")).toHaveAttribute("data-theme", tema);
        // La pantalla real, ya cargada: su propio texto (no el esqueleto) y las animaciones finitas terminadas.
        await expect(page.getByText(p.espera).locator("visible=true").first()).toBeVisible();
        await quieta(page);
        if (p.antes) await p.antes(page);

        const fallas: string[] = [];
        const ex = p.excepciones ?? {};
        const m = await medir(page);

        // 1. Tomate
        const esperados = vp.ancho < 1024 ? (p.tomatesCelular ?? p.tomates) : p.tomates;
        const rango = typeof esperados === "object" ? esperados : esperados === undefined ? { min: 0, max: 1 } : { min: esperados, max: esperados };
        if (process.env.GUARDIAN_CUENTA) console.log(`CUENTA ${p.rol} ${p.ruta} ${tema} ${vp.ancho} ${m.tomates.length} ${m.tomates.join("|")}`);
        if (!ex.tomate && (m.tomates.length < rango.min || m.tomates.length > rango.max)) {
          fallas.push(`tomates (${m.tomate}): hay ${m.tomates.length} (se esperaban ${rango.min === rango.max ? rango.min : `${rango.min} a ${rango.max}`}): ${m.tomates.join(" | ")}`);
        }
        // 2. Contraste
        if (!ex.contraste) {
          const axe = await new AxeBuilder({ page })
            .withRules(["color-contrast"])
            // La decoración oculta al lector de pantalla no exige contraste (WCAG 1.4.3, «pure decoration»).
            .exclude("[aria-hidden='true']")
            .analyze();
          const datos = (n: { any: { data: unknown }[] }) => n.any[0]?.data as { contrastRatio?: number; messageKey?: string } | undefined;
          // Un texto del mismo color que su fondo (1:1) axe no lo da por malo: lo deja «incompleto».
          const invisibles = axe.incomplete.flatMap((v) => v.nodes).filter((n) => datos(n)?.messageKey === "equalRatio");
          const malos = [...axe.violations.flatMap((v) => v.nodes), ...invisibles].map((n) => `${n.target.join(" ")} (${datos(n)?.contrastRatio ?? "?"})`);
          if (malos.length) fallas.push(`contraste: ${malos.length} elementos: ${malos.slice(0, 5).join(" | ")}`);
        }
        // 3. Desborde
        if (!ex.desborde) {
          if (m.scrollW > m.vw) fallas.push(`desborde: la página scrollea a lo ancho (${m.scrollW} > ${m.vw})`);
          if (m.desbordan.length) fallas.push(`desborde: se salen del ancho: ${m.desbordan.join(" | ")}`);
        }
        // 4. Errores de la app: JavaScript, el «Algo salió mal» atrapado por `app/error.tsx` (no llega
        // como `pageerror`) y el 404 («No encontramos esa página»: la ruta no cargó la pantalla real).
        if (await page.getByRole("heading", { name: "Algo salió mal" }).first().isVisible()) errores.push("se mostró la pantalla «Algo salió mal» (error de render atrapado)");
        if (await page.getByText("No encontramos esa página").first().isVisible()) errores.push("se mostró «No encontramos esa página» (404): la ruta no cargó la pantalla real");
        if (!ex.errores && errores.length) fallas.push(`errores de la app: ${errores.slice(0, 3).join(" | ")}`);
        // 5 y 6. Botones apagados sin motivo y vacíos que no dicen qué hacer.
        if (m.apagadosSinMotivo.length) fallas.push(`botón principal apagado sin motivo (aria-describedby a un texto visible): ${m.apagadosSinMotivo.join(" | ")}`);
        if (m.vaciosMudos.length) fallas.push(`estado vacío sin acción ni «qué hacer»: ${m.vaciosMudos.join(" | ")}`);

        expect(fallas, fallas.join("\n")).toEqual([]);
      });
    }
  }
}

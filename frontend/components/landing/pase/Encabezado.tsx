"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { cn } from "@/lib/cn";
import { PAGINAS_FIJAS } from "@/lib/paginas-publicas";
import { Cruz, Flecha, Menu } from "./iconos";
import { PEDIR_LADO } from "./DosLados";
import Isotipo from "./Isotipo";

const suave = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

/** Las secciones de la página. Los `id` son los de siempre (`/#trabajar`, `/#precios`), para no romper links de afuera. */
const SECCIONES = [
  { nombre: "Cómo funciona", href: "#como" },
  { nombre: "Para trabajar", href: "#trabajar" },
  { nombre: "Precios", href: "#precios" },
  { nombre: "Preguntas", href: "#preguntas" },
];

/** Las páginas públicas que no se llaman igual que una sección: van en el menú, abajo y más chicas. Las otras tres se enlazan desde su sección. */
const OTRAS_PAGINAS = PAGINAS_FIJAS.filter((p) => !SECCIONES.some((s) => s.nombre === p.nombre));

/** El alta sin rol: la pantalla pregunta primero si buscás personal o trabajo. */
const ALTA = "/register";

type Zona = "oscuro" | "claro" | "tomate" | "pie";

/**
 * El encabezado de la landing «Pase»: fijo arriba, sin fondo al abrir y con
 * una franja del color de la sección que tiene debajo al bajar (cada sección
 * dice cuál es con `data-nav`).
 *
 * Arriba van «Ingresar» y «Crear cuenta», como en la mayoría de los
 * sitios (2026-12-14): «Necesito personal» y «Quiero trabajar» ya están en el
 * inicio y a lo largo de la página, y repetidos arriba sobraban. «Crear
 * cuenta» abre el alta sin rol, que pregunta primero quién sos.
 *
 * Las secciones van en el menú, igual en el celular y en la compu (2026-12-14:
 * la pastilla blanca del medio se veía ajena al resto). En el celular el menú
 * ocupa la pantalla; en la compu es un panel que entra por el costado derecho.
 *
 * Sobre la franja tomate «Crear cuenta» va en blanco. En el celular hay lugar
 * para uno solo: arriba de todo «Ingresar» y, pasado el inicio, «Crear
 * cuenta».
 */
export default function Encabezado() {
  const [activa, setActiva] = useState<string | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [zona, setZona] = useState<Zona>("oscuro");
  const [arriba, setArriba] = useState(true);
  // Mientras se ve otro logotipo de la página (el grande del inicio o el blanco del pie), el de la barra se guarda: dos juntos sobraban (2026-12-15).
  const [logoGrande, setLogoGrande] = useState(true);
  const botonMenu = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  // El color de la franja y la solapa activa salen de la sección que está debajo.
  useEffect(() => {
    let cuadro = 0;
    const medir = () => {
      cuadro = 0;
      let debajo: HTMLElement | null = null;
      let enMedio: string | null = null;
      document.querySelectorAll<HTMLElement>("[data-nav]").forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.top <= 40 && r.bottom > 40) debajo = el;
        if (el.id && r.top <= window.innerHeight * 0.4 && r.bottom > window.innerHeight * 0.4) enMedio = el.id;
      });
      setZona(((debajo as HTMLElement | null)?.dataset.nav as Zona | undefined) ?? "oscuro");
      setArriba(window.scrollY < 24);
      // A la vista: debajo de la barra y antes del borde de abajo de la pantalla.
      setLogoGrande(
        [...document.querySelectorAll<HTMLElement>("[data-pase-logo]")].some((el) => {
          const r = el.getBoundingClientRect();
          return r.bottom > 64 && r.top < window.innerHeight;
        })
      );
      setActiva(SECCIONES.find((s) => s.href === `#${enMedio}`)?.nombre ?? null);
    };
    const pedir = () => {
      if (!cuadro) cuadro = requestAnimationFrame(medir);
    };
    medir();
    window.addEventListener("scroll", pedir, { passive: true });
    window.addEventListener("resize", pedir);
    return () => {
      window.removeEventListener("scroll", pedir);
      window.removeEventListener("resize", pedir);
      if (cuadro) cancelAnimationFrame(cuadro);
    };
  }, []);

  // Con el menú abierto, lo de atrás no se toca ni recibe el foco; Esc lo cierra y devuelve el foco al botón.
  useEffect(() => {
    if (!abierto) return;
    const detras = document.querySelectorAll<HTMLElement>("[data-pase-detras]");
    detras.forEach((el) => el.setAttribute("inert", ""));
    document.body.style.overflow = "hidden";
    const foco = setTimeout(() => menu.current?.querySelector<HTMLElement>("a")?.focus(), 80);
    const tecla = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      setAbierto(false);
      botonMenu.current?.focus();
    };
    window.addEventListener("keydown", tecla);
    return () => {
      clearTimeout(foco);
      detras.forEach((el) => el.removeAttribute("inert"));
      document.body.style.overflow = "";
      window.removeEventListener("keydown", tecla);
    };
  }, [abierto]);

  // Baja hasta la sección, deja su nombre en la dirección y lleva ahí el foco del teclado.
  const ir = (href: string, ev: MouseEvent) => {
    const el = document.querySelector<HTMLElement>(href);
    if (!el) return;
    ev.preventDefault();
    setAbierto(false);
    // «Cómo funciona» y «Para trabajar» son los dos lados de un mismo módulo: se le pide el que toca.
    window.dispatchEvent(new CustomEvent(PEDIR_LADO, { detail: href }));
    // Los dos lados comparten el interruptor, que va arriba de ellos: se baja hasta él para que quede a la vista.
    const desde = el.closest<HTMLElement>("[data-pase-lados]") ?? el;
    window.scrollTo({ top: desde.getBoundingClientRect().top + window.scrollY, behavior: suave() });
    window.history.replaceState(null, "", href);
    // Un instante después: si venía del menú del celular, lo de atrás recién deja de estar inerte al cerrarse.
    setTimeout(() => {
      if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      el.style.outline = "none";
      el.focus({ preventScroll: true });
    }, 60);
  };

  // Lo que va suelto sobre la página (isotipo, enlaces, botón del menú) y la franja toman el color de la zona de abajo.
  const z: Zona = abierto ? "oscuro" : zona;
  const sobreClaro = z === "claro";
  const sobreTomate = z === "tomate";
  const suelto = sobreClaro ? "text-black" : "text-white";
  const FRANJAS: Record<Zona, string> = {
    oscuro: "bg-pase-fondo/85",
    claro: "bg-pase-papel/90",
    tomate: "bg-pase-tomate/90",
    pie: "bg-black/85",
  };
  // Arriba de todo va sin fondo; al bajar, una franja para que no pise lo que pasa por detrás.
  const franja = abierto || arriba ? "bg-transparent" : cn(FRANJAS[z], "backdrop-blur-md");
  const sinLogo = logoGrande && !abierto;
  const enlace = "inline-flex h-11 items-center rounded-lg text-sm font-semibold transition-colors duration-300";

  return (
    <>
      <header className={cn("fixed inset-x-0 top-0 z-50 px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] transition-colors duration-300 sm:px-6 lg:px-10", franja)}>
        <nav aria-label="Principal" className="flex items-center justify-between gap-2 lg:gap-4">
          <Link
            href="/"
            aria-label="Oído, inicio"
            aria-hidden={sinLogo || undefined}
            tabIndex={sinLogo ? -1 : undefined}
            className={cn("relative z-50 flex h-11 items-center transition-[opacity,visibility] duration-300", sinLogo && "invisible opacity-0")}
            onClick={(ev) => {
              ev.preventDefault();
              setAbierto(false);
              window.scrollTo({ top: 0, behavior: suave() });
              window.history.replaceState(null, "", window.location.pathname);
            }}
          >
            <Isotipo color={sobreClaro ? "#000" : "#fff"} className="h-7" />
          </Link>

          {/* En la compu, con el menú abierto, los dos enlaces se guardan: están adentro del panel. */}
          <div className={cn("ml-auto hidden items-center gap-1", !abierto && "lg:flex")}>
            <Link href="/login" className={cn(enlace, "px-3", suelto)}>
              Ingresar
            </Link>
            <Link href={ALTA} data-cta="header-crear-cuenta" className={cn(enlace, "px-4", sobreTomate ? "bg-white text-black" : "bg-pase-boton text-white")}>
              Crear cuenta
            </Link>
          </div>

          {/* En el celular: «Ingresar» arriba de todo y, pasado el inicio, «Crear cuenta». */}
          {!abierto &&
            (arriba ? (
              <Link href="/login" className={cn(enlace, "ml-auto whitespace-nowrap px-3 lg:hidden", suelto)}>
                Ingresar
              </Link>
            ) : (
              <Link
                href={ALTA}
                data-cta="header-crear-cuenta"
                className={cn(enlace, "pase-aparece ml-auto whitespace-nowrap px-3 lg:hidden", sobreTomate ? "bg-white text-black" : "bg-pase-boton text-white")}
              >
                Crear cuenta
              </Link>
            ))}

          <button
            ref={botonMenu}
            type="button"
            aria-label={abierto ? "Cerrar menú" : "Abrir menú"}
            aria-expanded={abierto}
            aria-controls="pase-menu"
            onClick={() => setAbierto((v) => !v)}
            className={cn(
              "relative z-50 flex size-11 cursor-pointer items-center justify-center rounded-lg border border-[color-mix(in_srgb,currentColor_22%,transparent)] bg-[color-mix(in_srgb,currentColor_9%,transparent)] transition-colors duration-300 lg:ml-2",
              abierto && "ml-auto",
              suelto
            )}
          >
            <Menu className={cn("absolute size-5 transition-all duration-300 ease-out", abierto && "rotate-90 scale-75 opacity-0")} />
            <Cruz className={cn("absolute size-5 transition-all duration-300 ease-out", !abierto && "-rotate-90 scale-75 opacity-0")} />
          </button>
        </nav>
      </header>

      <div
        ref={menu}
        id="pase-menu"
        role="dialog"
        aria-modal="true"
        aria-label="Menú"
        className={cn(
          "fixed inset-0 z-40 bg-pase-fondo transition-[opacity,visibility] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] lg:bg-black/60",
          abierto ? "visible opacity-100" : "invisible opacity-0"
        )}
      >
        {/* En la compu el fondo es un velo sobre la página: tocarlo cierra el menú. Con teclado se cierra con Esc o con el botón. */}
        <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => setAbierto(false)} className="absolute inset-0 hidden cursor-default lg:block" />
        <div
          className={cn(
            "relative flex h-full flex-col justify-between overflow-y-auto px-6 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-[calc(6rem+env(safe-area-inset-top))]",
            "lg:ml-auto lg:w-[26rem] lg:bg-pase-fondo lg:px-8 lg:transition-[translate] lg:duration-500 lg:ease-[cubic-bezier(0.16,1,0.3,1)]",
            abierto ? "lg:translate-x-0" : "lg:translate-x-full"
          )}
        >
          <div className="flex flex-col">
            <nav aria-label="Secciones" className="flex flex-col gap-1">
              {SECCIONES.map((s, i) => (
                <a
                  key={s.nombre}
                  href={s.href}
                  onClick={(ev) => ir(s.href, ev)}
                  aria-current={activa === s.nombre ? "true" : undefined}
                  style={{ transitionDelay: `${abierto ? 120 + i * 60 : 0}ms` }}
                  className={cn(
                    "flex items-center justify-between rounded-xl px-4 py-4 text-2xl font-semibold transition-[opacity,translate] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
                    abierto ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0",
                    activa === s.nombre ? "bg-white/10 text-white" : "text-white/75"
                  )}
                >
                  {s.nombre}
                  {activa === s.nombre && <Flecha className="size-5" />}
                </a>
              ))}
            </nav>
            {/* Las páginas públicas que no son una sección (2026-12-15: antes iban en el pie): links de verdad aunque el menú esté cerrado, para que Google las siga encontrando. */}
            <nav
              aria-label="Sobre Oído"
              style={{ transitionDelay: `${abierto ? 120 + SECCIONES.length * 60 : 0}ms` }}
              className={cn(
                "mt-6 border-t border-white/15 px-4 pt-5 transition-[opacity,translate] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
                abierto ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"
              )}
            >
              <p className="pase-letra-comanda text-xs uppercase tracking-[0.2em] text-white/50">Más sobre Oído</p>
              <div className="mt-1 flex flex-wrap gap-x-6">
                {OTRAS_PAGINAS.map((p) => (
                  <Link key={p.ruta} href={p.ruta} className="inline-flex min-h-11 items-center text-base font-medium text-white/75 underline-offset-4 hover:text-white hover:underline">
                    {p.nombre}
                  </Link>
                ))}
              </div>
            </nav>
          </div>

          <div
            style={{ transitionDelay: `${abierto ? 180 + SECCIONES.length * 60 : 0}ms` }}
            className={cn(
              "flex flex-col gap-2 pt-8 transition-[opacity,translate] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
              abierto ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"
            )}
          >
            <Link href={ALTA} data-cta="menu-crear-cuenta" className="flex h-14 items-center justify-center gap-2 rounded-xl bg-pase-boton text-lg font-semibold text-white transition-[scale] active:scale-[0.98]">
              Crear cuenta
              <Flecha className="size-5" />
            </Link>
            <Link href="/login" className="flex h-14 items-center justify-center rounded-xl bg-white text-lg font-semibold text-black transition-[scale] active:scale-[0.98]">
              Ingresar
            </Link>
          </div>
        </div>
      </div>
    </>
  );
}

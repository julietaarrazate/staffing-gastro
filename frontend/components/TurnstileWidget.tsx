"use client";

import { useEffect, useRef, useState } from "react";
import { preconnect, preload } from "react-dom";
import { Button } from "@/components/ui";
import {
  TURNSTILE_ORIGIN,
  TURNSTILE_SCRIPT_SRC,
  TURNSTILE_SITE_KEY,
  cargarTurnstile,
  setTurnstileToken,
} from "@/lib/turnstile";

/**
 * Widget de Cloudflare Turnstile para login y registro (ver `lib/turnstile.ts`).
 * Casi siempre se resuelve solo, sin que la persona haga nada; a veces pide
 * un toque. Sin clave configurada no muestra nada.
 *
 * `resetKey`: cambiarlo pide un token nuevo (cada token sirve una vez; la
 * pantalla lo cambia después de un intento fallido).
 *
 * Si el control no carga o no termina (el navegador de adentro de Instagram,
 * una red con filtro), lo dice acá mismo con «Reintentar»: el botón de la
 * pantalla espera el token, y sin este aviso quedaba apagado sin salida.
 */

/** Qué salió mal: el script no bajó, el control dio error, o el navegador no lo soporta. */
type Fallo = "carga" | "control" | "navegador";

const TEXTO_FALLO: Record<Fallo, string> = {
  carga: "No pudimos cargar el control de seguridad.",
  control: "El control de seguridad no pudo terminar.",
  navegador: "Este navegador no deja pasar el control de seguridad.",
};

export default function TurnstileWidget({
  resetKey = 0,
  onTokenChange,
}: {
  resetKey?: number;
  onTokenChange?: (token: string | null) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const onChange = useRef(onTokenChange);
  useEffect(() => {
    onChange.current = onTokenChange;
  });
  const [fallo, setFallo] = useState<Fallo | null>(null);
  // «Reintentar» con el script sin bajar: vuelve a correr la carga.
  const [intento, setIntento] = useState(0);
  // Entre el toque en «Reintentar» y la respuesta: que el toque conteste.
  const [probando, setProbando] = useState(false);

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || !containerRef.current) return;
    let cancelled = false;
    const update = (token: string | null) => {
      setTurnstileToken(token);
      onChange.current?.(token);
    };
    cargarTurnstile()
      .then((api) => {
        if (cancelled || !containerRef.current) return;
        setProbando(false);
        // Si dibujarlo falla (Turnstile tira un error ante un parámetro que no
        // acepta), es un fallo del control y no de la carga: el script está.
        try {
          widgetId.current = api.render(containerRef.current, {
            sitekey: TURNSTILE_SITE_KEY,
            // Tema explícito de la app (lib/theme.tsx), no el del sistema.
            theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
            language: "es",
            size: "flexible",
            callback: (token: string) => {
              setFallo(null);
              update(token);
            },
            "expired-callback": () => update(null),
            // Turnstile sigue reintentando solo; si lo logra, `callback` saca
            // el aviso. Devolver `true` le dice que el error ya se muestra.
            "error-callback": () => {
              update(null);
              setFallo("control");
              return true;
            },
            "unsupported-callback": () => {
              update(null);
              setFallo("navegador");
            },
          });
        } catch {
          update(null);
          setFallo("control");
        }
      })
      .catch(() => {
        if (cancelled) return;
        update(null);
        setProbando(false);
        setFallo("carga");
      });
    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = null;
      update(null);
    };
  }, [intento]);

  useEffect(() => {
    if (resetKey === 0 || !widgetId.current || !window.turnstile) return;
    setTurnstileToken(null);
    onChange.current?.(null);
    window.turnstile.reset(widgetId.current);
  }, [resetKey]);

  // El script puede llegar después del tope de espera (una red muy lenta):
  // sacar el `<script>` no frena la descarga. Si aparece, el control se dibuja
  // solo, sin esperar a que la persona toque «Reintentar».
  useEffect(() => {
    if (fallo !== "carga") return;
    const reloj = setInterval(() => {
      if (!window.turnstile) return;
      clearInterval(reloj);
      setFallo(null);
      setIntento((n) => n + 1);
    }, 1000);
    return () => clearInterval(reloj);
  }, [fallo]);

  function reintentar() {
    setFallo(null);
    if (widgetId.current && window.turnstile) {
      window.turnstile.reset(widgetId.current);
    } else {
      setProbando(true);
      setIntento((n) => n + 1);
    }
  }

  if (!TURNSTILE_SITE_KEY) return null;
  return (
    <div>
      {/* Sin script no hay nada que mostrar: el hueco del control no se guarda. */}
      <div className="relative">
        <div ref={containerRef} className={fallo === "carga" ? "hidden" : "min-h-[65px]"} />
        {/* Encima del hueco, sin esconderlo: el control se dibuja en un lugar que ya está a la vista. */}
        {probando && !fallo && (
          <p role="status" className="absolute inset-0 flex items-center text-sm text-ink-soft">
            Probando de nuevo…
          </p>
        )}
      </div>
      {fallo && (
        <div role="alert" data-testid="control-fallo" className="rounded-xl bg-surface px-4 py-3 text-sm text-ink ring-1 ring-line">
          <p className="font-semibold">{TEXTO_FALLO[fallo]}</p>
          <p className="mt-1 text-ink-soft">
            {fallo === "navegador" ? "Abrí" : "Si sigue sin andar, abrí"} oido.com.ar en Chrome o Safari.
          </p>
          {fallo !== "navegador" && (
            <Button type="button" variant="surface" size="sm" className="mt-3" onClick={reintentar}>
              Reintentar
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Pide el script de Turnstile en cuanto se dibuja la pantalla, antes de que
 * el formulario (que va dentro de un `Suspense`) se monte y lo cargue. En una
 * visita directa sale en el HTML del servidor; al llegar navegando, al
 * dibujar la ruta. Va en `/login` y `/register`, fuera del `Suspense`.
 */
export function TurnstileTemprano() {
  if (!TURNSTILE_SITE_KEY) return null;
  // Si la landing ya lo bajó, no hace falta (y Chrome avisaría que la
  // precarga no se usó).
  if (typeof window !== "undefined" && window.turnstile) return null;
  preconnect(TURNSTILE_ORIGIN);
  preload(TURNSTILE_SCRIPT_SRC, { as: "script" });
  return null;
}

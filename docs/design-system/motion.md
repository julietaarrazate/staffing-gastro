# Movimiento — cuándo anima Oído y cuándo no

> Creado 2026-09-23 con el primer pase de animaciones pedido por Julieta.
> Los **valores** (duraciones, curva, escala de toque) siguen en
> `docs/design/DESIGN_TOKENS.md` §3.7 y `frontend/lib/motion.ts`. Esto
> documenta las **reglas** y las piezas reutilizables.

## La regla

**Una animación confirma una acción o muestra un cambio. Nunca decora.**
Oído es una herramienta de trabajo que se abre diez veces por turno: lo que
se mueve sin motivo, cansa a la tercera vez.

1. **Corta.** Menos de 300 ms para la interfaz. La excepción es la
   confirmación de una acción importante (el check que se dibuja, ~0,5 s),
   porque ahí el tiempo ES el mensaje.
2. **Sólo cuando pasa algo ahora.** Lo que ya estaba hecho al entrar a una
   pantalla aparece quieto (`initial={false}`, `DrawnCheck animate={false}`).
   Festejar algo viejo en cada visita es ruido.
3. **Nada en bucle, salvo una espera.** El único loop permitido es el de un
   loader, porque indica "estoy trabajando". Lo urgente del mapa late porque
   es una alerta, no un adorno.
4. **Sin rebote en la interfaz** (DESIGN_TOKENS §3.7). El mapa es la
   excepción deliberada: sus pines aparecen y se eligen con overshoot.
5. **"Reducir movimiento" siempre gana.** Framer Motion: `useReducedMotion()`
   y cambiar a sólo-opacidad o a nada. CSS: la regla global de `globals.css`
   ya deja cualquier `animation` en 0,01 ms. La información nunca depende de
   la animación: el texto dice lo mismo sin ella.
6. **Una confirmación no se tapa.** Lo que viene después (la invitación a
   notificaciones, una navegación) espera a que se vea el check.

## Piezas (en `frontend/components/ui/`)

| Pieza | Qué hace | Dónde se usa |
|---|---|---|
| `DrawnCheck` | Círculo + tilde que se dibujan. `animate` sólo si la acción acaba de pasar. | Detalle de turno ("Ya te postulaste"), `ConfirmOverlay` |
| `ConfirmOverlay` | Tapa una tarjeta con el check + una palabra (+ un detalle opcional) antes de que la pantalla siga. Padre `relative` con radio propio. | Mapa ("Te postulaste"), postulantes ("Asignado" + nombre) |
| `CountUp` | Número que cuenta de 0 al valor al entrar en pantalla, una vez. Si el valor cambia, sigue desde el anterior. | "Turnos activos" del comercio, "Ganado este mes" |
| `OidoLoader` | La mano de Oído en su tile ámbar, con ondas y un ladeo de "escuchar". Para esperas **largas**; lo corto sigue con el spinner del botón. | Asistente de IA, "Describí el turno", carga del panel de admin |

## El botón contesta (2026-12-27)

Todo `Button` (`components/ui/Button.tsx`) hace lo mismo, así se aprende una vez:

1. **Al tocarlo se hunde** (0,97, 120 ms, sin rebote). En la compu, el cursor lo aclara u
   oscurece antes de tocarlo.
2. **Mientras manda, dice qué hace:** `textoCargando="Guardando…"`. En un botón chico de una
   fila va sin texto: sólo el giro, para que lo de al lado no salte. Nunca se achica.
3. **Cuando salió bien, cambia la palabra** y no sólo el dibujo: `listo="Copiado"`, con un tilde
   y en negro. Se apaga solo con `useListo("Copiado")` (`lib/use-listo.ts`). Un lector de
   pantalla lo escucha.

`listo` va en lo que **se queda en la misma pantalla** (copiar, guardar). Si la acción cierra una
hoja o cambia de pantalla, la confirmación es lo que aparece después: no se suman dos.
Con «reducir movimiento» no se hunde: cambian el color y la palabra.

## Los momentos (2026-09-23)

- **Postularse** (detalle de turno): el botón sale achicándose y entra el
  panel verde con el check dibujándose. La invitación a notificaciones sale
  1,2 s después.
- **Postularse desde el mapa**: la tarjeta se tapa con la confirmación 0,9 s
  y recién ahí sale de la lista (las demás se reacomodan con `layout`).
- **Asignar** (postulantes y recomendados): el elegido sube arriba con
  "Asignado" + su nombre, el resto se atenúa, y a los 1,1 s vuelve al panel.
- **Pin del mapa**: al elegirlo crece con rebote y sale una onda ámbar una
  sola vez (`markerHalo`, se monta con la selección).
- **Números**: cuentan al entrar ("Turnos activos", lo ganado en el mes).
- **Esperas de IA**: `OidoLoader` con "Oído está escuchando…" / "Leyendo tu
  pedido…".

## La landing corta (2026-10-12)

La historia fijada al scroll de abajo se reemplazó por una landing corta
(`frontend/components/landing/`; por qué, en
[`../historial/2026-10-12-landing-corta.md`](../historial/2026-10-12-landing-corta.md)).
Julieta: las animaciones iban muy rápidas y reemplazaban el texto en el mismo
lugar. Reglas nuevas:

- **Una sola animación de scroll:** cada bloque entra suave (0,7 s) una vez,
  al aparecer (`Reveal.tsx`). El HTML sale visible; el estado escondido lo
  pone el navegador sólo a lo que está debajo de la pantalla.
- **Nada se fija ni se reemplaza.** Los títulos están siempre; cambia, como
  mucho, que aparezcan.
- **El hero se mueve una sola vez, en orden** (CSS, antes de hidratar): la
  burbuja de Martín, "sin cubrir", la línea, "cubierto" y la confirmación.
- **Piezas que se arman al entrar** (segunda vuelta del mismo día): clases
  `.anim-pop`, `-ring`, `-rise`, `-drop`, `-shout`, `-fill` y `-bar` dentro
  de un `Reveal`, cada una con su retraso en `--d`. Corren una vez; no hay
  bucles. `.anim-out` es lo que sólo existe durante la animación (quieto no
  se ve: el estado final lo reemplaza).
- Con "reducir movimiento", nada.

## La landing: la excepción (2026-10-06, reemplazada el 2026-10-12)

La landing no es una herramienta que se abre diez veces por turno: se ve
una vez y tiene que contar Oído. Por eso ahí el movimiento **es** el
contenido, con reglas propias (`frontend/components/landing/story/`):

- **El scroll manda.** Cada escena fijada avanza con la posición de la
  página (`useStage`); lo que cambia de estado (una push que cae, un botón
  que se aprieta) pasa al cruzar un umbral, con histéresis. Nunca se
  secuestra el scroll: los botones de la historia lo mueven hasta el paso.
- **Nada aparece de la nada.** Cada elemento sale del anterior (frase →
  tarjeta → pin → celular → "¡Oído!"). Es la diferencia con una animación
  de entrada.
- **Pausas a propósito.** Después de un pico viene un tramo quieto
  (el "¿Y ahora a quién llamás?", el corte "Mientras tanto"). Un solo
  estallido de color en toda la página: el "¡Oído!".
- **Siguen valiendo** la regla 5 (con "reducir movimiento" cada escena es un
  cuadro quieto con la misma información, sin `sticky`) y la 3 (el único
  bucle es el "escribiendo…" de la primera burbuja, una espera).
- **Trampa de motion 13:** `useTransform(progresoDeUnUseScroll, [..], [..])`
  se "acelera" a una animación nativa que dentro de un `sticky` no sigue al
  scroll. En las escenas se usa `useRange` (forma con función).

### El ritmo de la landing, 25% más lento (2026-10-08)

Pedido de Julieta: bajar un 25% la velocidad del scroll y de la animación
automática. Se aplicó en tres lugares, con el mismo factor (×4/3), para que
nada quede desfasado:

- **Scroll por estado** (`--svh-estado` en `[data-landing]`, `globals.css`):
  de 70svh a **93,333svh** en el celular y de 85svh a **113,333svh** en
  escritorio. El asiento de cada escena pasa de 30svh a 6,667svh: lo que
  se scrollea dentro de una escena es su alto menos una pantalla, y así da
  93,333 × (estados − 1)svh contra 70 × (estados − 1)svh de antes, 4/3 justo.
- **Cada duración y retardo de la landing**, también los de CSS
  (`storyBubbleIn`, los bucles de la historia) y las clases de Tailwind
  (`duration-200` → `duration-267`, `duration-300` → `duration-400`…).
- **Los resortes** (`type: "spring"`): rigidez ×0,5625 y amortiguación
  ×0,75. Así el resorte tarda 4/3 más y rebota igual (la amortiguación
  relativa no cambia); bajar sólo la rigidez lo hacía más elástico.

La app no cambia: sus duraciones siguen en `lib/motion.ts`.

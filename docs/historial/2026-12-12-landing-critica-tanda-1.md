# Landing: los arreglos chicos de la crítica de diseño (tanda 1)

**Pedido:** Julieta, 2026-12-12. Una crítica de diseño de la landing (dos
revisiones independientes más un detector automático; puntaje 23 de 32) dejó
cinco problemas y veinte hallazgos. El documento completo queda fuera de este
repo, con el resto de las notas privadas. Esta entrada es la primera de dos
tandas: los arreglos chicos. La segunda (el inicio nuevo y la sección de
quien trabaja) va en otro PR.

**Qué cambió:**

- **El inicio dice qué es Oído y dónde.** Una sola línea bajo el título,
  «Personal gastronómico por turno en Buenos Aires.», sin tiempos (la
  decisión del 2026-11-18 sigue: nada de relojes ni minutos en la landing).
  Debajo de los botones, en el inicio y en el cierre, el aviso «Abrimos
  primero en Palermo. Dejá tu perfil y te avisamos.»
  (`components/landing/AvisoApertura.tsx`, `HeroRueda.tsx`, `Cierre.tsx`;
  `.landing-bajada` y `.landing-aviso` en `globals.css`).
- **Las escenas de ejemplo lo dicen.** El mapa de «va en camino» y la oferta
  de «Turnos cerca tuyo» llevan el rótulo «Así se ve en la app», como
  epígrafe fuera de la pieza (`Rotulo.tsx`, `.landing-rotulo`). La oferta ya
  no dice «Tu bar» (ahí lee quien busca trabajo): dice «Bar El Fileteado»,
  un nombre inventado (`LOCAL_EJEMPLO` en `fixtures.ts`; se buscó y no hay un
  bar con ese nombre en Buenos Aires). El mapa y la comanda siguen con «Tu
  bar»: ahí quien lee es el comercio.
- **La pizarra de precios, sin los palitos** que contaban el tope de turnos:
  repetían la carta y, como cuenta de turnos, sugerían clientes que todavía
  no hay (`Precios.tsx`; se fue `palitos()` con sus estilos y animaciones).
- **«Sugerencia de la casa» ya no se sale de su plato.** Hasta 599 px la nota
  manuscrita del Básico se salía 90 px de su caja y quedaba debajo del óvalo
  del precio (medido a 390 px). Ahora baja a su propio renglón
  (`.landing-plato-nombre` con `display: contents` hasta 599 px).
- **Tamaños.** «Ingresar», «Crear cuenta» y «Necesito personal» del
  encabezado pasan de 40 a 44 px de alto, y los links del pie de 33 a 44.
  Los cuatro textos de 9 y 11 px (crédito del mapa, la etiqueta «Tu bar»,
  el encabezado de la comanda y «A 600 m») pasan a 12.
- **Preguntas frecuentes.** Entran «¿Ya funciona?» y «¿Cuándo abre?», y
  «¿En qué zonas funciona?» deja de decir toda la Ciudad: «Abrimos primero
  en Palermo y después seguimos por el resto de la Ciudad de Buenos Aires.»
  Van también en los datos estructurados, que salen de la misma lista
  (`preguntas.ts`).
- **`/register` sin rol pregunta primero.** «Crear cuenta» del encabezado
  lleva a `/register` sin `rol`, y quedaba «trabajador» elegido por defecto:
  el dueño de un bar caía en el formulario equivocado sin aviso. Ahora, sin
  `?rol=`, la pantalla pregunta «¿Cómo vas a usar Oído?» y el formulario (y
  el botón de Google) aparecen al elegir; con `?rol=` todo sigue igual
  (`app/register/page.tsx`).

**Por qué así:**

- **El registro pregunta, en vez de que el encabezado adivine.** El botón
  del encabezado no sabe quién lo toca; cualquier rol que llevara puesto
  repetía el error para la otra mitad. La pregunta vale también para quien
  llega a `/register` por otro camino (el ingreso, un link con `?next=` o
  `?ref=`): es un toque más para esos casos, y se puede evitar sumando
  `&rol=` al link que se comparte.
- **El rótulo va fuera de la pieza.** Adentro de la tarjeta o del mapa se
  leería como parte de la app y falsearía cómo se ve.
- **`display: contents` y no otra estructura.** El nombre y la nota tienen
  que seguir en el orden en que los lee un buscador o un lector de pantalla
  («Básico, sugerencia de la casa: $…»); así no cambia el HTML. La regla va
  después de las de base del plato porque tienen la misma especificidad (la
  primera vez quedó antes y no hacía nada: lo encontró la prueba).
- **Los avisos y el rótulo van en azul hondo**, no en ámbar: el ámbar es de
  la acción ([`marca-hoy.md`](../design-system/marca-hoy.md), reglas 2 y 5).
- **Sin fecha de apertura**: no hay una confirmada. Cuando la haya, va en
  `AvisoApertura.tsx` y en `preguntas.ts`.

**Cómo se probó:** la landing renderizada a 390×844 y 1440×900 (es siempre
clara) y `/register` en claro y oscuro, antes y después. Pruebas nuevas en
`e2e/landing.spec.ts` (la nota dentro de su plato en nueve anchos, 44 px,
ningún texto de menos de 12 px, los rótulos, las preguntas, nada promete
minutos) y `e2e/registro-pregunta-rol.spec.ts`. Las pruebas que abrían
`/register` para llenar el formulario ahora lo abren con `?rol=trabajador`
o eligen el rol.

**Queda abierto:**

- La **tanda 2**: el inicio nuevo, la sección de quien trabaja más arriba y
  el hueco celeste debajo del inicio en el celular (ítem en
  [`STATUS.md`](../STATUS.md)).
- «Te avisamos»: el aviso promete avisar a quien deja su perfil cuando
  abra. No se revisó si ese envío existe; hoy es un compromiso a cumplir a
  mano o con un envío nuevo.
- «Hoy marcha» en la pizarra, que la crítica marcó como confuso, sigue.

## Agregado, mismo día: letras, relieve y tres textos

Pedido de Julieta sobre dos señales de la medición de Anti Slop («la
tipografía de siempre» e «sombras duras desplazadas») y tres hallazgos de la
segunda crítica de Impeccable (22 de 32):

- **Letras.** Anton queda nombrada una vez en el `@theme` (`--font-titulo`,
  en `inline` porque `--font-cartel` sólo existe dentro de la landing) y todo
  el CSS de la landing la toma de ahí. Pasan a Anton las preguntas
  frecuentes, los precios de la carta y «La carta · planes para el local».
  Inter queda para el texto corrido, los botones y el formulario (Anton en
  15 px no se lee bien en un botón). Medido en la portada a 1440 px: Inter
  bajó del 83% al 74% del texto y Anton subió del 8% al 17%. No se sumó otra
  fuente: Anton ya es la letra con carácter elegida el 2026-12-10.
- **Relieve.** No se sacó: es el sistema de la marca (ADR-0027). Las tres
  piezas que lo escribían a mano con otras medidas (el campo de «Pedilo como
  lo dirías», 4 px; la pizarra, 6 px; la tarjeta de turno, 6 px con el azul
  fijo) pasan a `--shadow-relieve-md` (5 px). En `.landing-noche` esa
  variable va en celeste, como el relieve de sus botones. Queda la escala de
  3, 5 y 8 px. El detector las sigue viendo: mide la forma, no si es sistema.
- **Textos.** Sin «en minutos» en la bajada de `/register` y en las
  descripciones para buscadores de la portada y del registro (dicen que
  abrimos primero en Palermo). «Pedilo como lo dirías» lleva el rótulo «Así
  se ve en la app». La comanda pierde la hora («Comanda · Tu bar»).
- La descripción por defecto del sitio (`app/layout.tsx`) y la del
  manifiesto todavía dicen «en minutos»; no se tocaron.

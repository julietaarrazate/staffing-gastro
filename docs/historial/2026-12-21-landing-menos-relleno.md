# Landing «Pase»: sin cinta, sin «Pronto» como precio y con cinco preguntas en la voz de la casa (sin PR todavía)

**Pedido:** Abril (2026-12-21). Quería usar el recurso Anti Web Slop (un MCP
con reglas de diseño, biblioteca de referencias y un puntaje) para que la
landing se vea más profesional. Va **en la rama `claude/gallant-hopper-4xkenx`,
sin PR**: no pasa a producción hasta que haya una versión final y ella dé el
«sí».

**Qué cambió:** la landing ya medía 8/100 («Hecha a mano»), así que no se
rediseñó nada: se sacó lo que el recurso marcaba como relleno.

- **La cinta de puestos que pasaba en loop** arriba de los dos lados ya no
  está. En el celular estaba oculta (`max-sm:hidden`) y en la computadora
  seguía: ahora las dos se ven igual. Se fue `Cinta` de `pase/Plano.tsx` y
  `.pase-cinta` de `globals.css`.
- **Un botón de alta por lado, debajo del ejemplo**, igual en celular y en
  computadora (`pase/Camino.tsx`, `pase/Turnos.tsx`). En la computadora iba
  en la cabecera, a la vista junto al interruptor, que dice lo mismo.
- **La sección «Precios» sale de la landing** (`pase/Precios.tsx`, borrado):
  mostraba «Pronto» como precio. Lo que se sabe va en la pregunta «¿Cuánto
  cuesta?» y en la página `/precios`, que sigue en el menú.
- **Las preguntas pasan de siete a cinco, en la voz de la casa**
  (`components/landing/preguntas.ts`, que también alimenta el `FAQPage` de
  `app/page.tsx` y `lib/llms.ts`): «el local» y «quien trabaja» en vez de «el
  establecimiento» y «el trabajador». Los barrios van en la primera, y el
  costo y cómo se paga el turno, juntos en «¿Cuánto cuesta?». La primera
  («¿Oído ya está disponible?») se comparte con `/como-funciona` y
  `/para-comercios`, que muestran la respuesta nueva.
- **«Durante la beta no se cobra; después va a haber planes mensuales»**
  reemplaza a «los planes se anuncian más adelante» en «¿Cuánto cuesta?», en
  la página `/precios` (`app/precios/page.tsx`, `lib/paginas-publicas.ts`) y
  en el texto para buscadores con IA (`lib/llms.ts`). Abril propuso anunciar
  los montos o, si no, decir esto; eligió esto. Es la frase que ya usa «Mi
  plan», sin montos (Julieta, 2026-12-12) y sin «gratis» para el local
  (ADR-0020).
- El pie de `/historia` enlazaba a `/#precios`; ahora va a `/precios`
  (`landing/story/LandingFooter.tsx`).
- `e2e/landing.spec.ts` al día: la prueba de las tarjetas de precios pasó a
  ser «la landing no tiene sección de precios ni pide los planes».

**Por qué así:** el recurso pide proponer, no aplicar, lo que toca la
identidad: no se tocaron colores, letras, el hero de dos botones ni el
acordeón. Los puntos medios («a 4 cuadras · 4,9 en 23 turnos») se quedan
porque copian la app real. Los hechos de cada respuesta son los mismos que
antes; cambió el registro. Los textos nuevos pasaron `check_copy` sin
hallazgos. Referencias miradas en la biblioteca: las preguntas de Dessn y de
Arc (filas con un signo a la derecha, sin cajas) y el cierre de Tines (título
gigante y dos botones), que es la forma que la landing ya tiene.

**Probado:** `npm run typecheck`, `npm run lint` (sin errores), las pruebas
unitarias de glosario, `llms` y páginas públicas, `npm run build`,
`e2e/landing.spec.ts` (30), `e2e/paginas-publicas.spec.ts` y el guardián de
diseño sobre «/» y `/precios` (claro y oscuro, 390 y 1280 px). **No se corrió la E2E completa ni lo revisó otro agente:**
va antes de abrir el PR.

**Queda abierto:**

- **Dos decisiones de Julieta que este cambio toca y hay que confirmar con
  ella antes de producción:** la sección de precios sin montos (2026-12-12) y
  que `docs/design-system/voz.md` deja «planes y precios» y «ausencias» fuera
  de la voz nueva (se reescribieron sin humor ni léxico de cocina, sólo el
  registro).
- Las preguntas de las páginas públicas (`lib/paginas-publicas.ts`) siguen
  en el registro formal («establecimiento», «se realiza»).
- Volver a medir con el Slop Score: el cupo de la semana (3) se gastó el
  2026-12-21; la rama no tiene dirección pública hasta que haya PR.

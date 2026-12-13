# La portada sin montos de planes

**Pedido:** Julieta, 2026-12-12: los planes para comercios se anuncian más
adelante, así que la portada no muestra montos todavía.

**Qué cambió:** la sección de precios de la portada sigue siendo la carta
con la pizarra, con el mismo título («Sin comisión por turno»), pero ya no
lista los tres planes ni sus montos. Los tres renglones de la carta son
«Comisión por turno: $0», «Para quien trabaja: gratis» y «Planes para el
local: pronto» (con el óvalo a mano). La pizarra dice «Planes, se anuncian
pronto». El único botón, «Crear la cuenta de mi local», lleva al alta de
comercio sin plan, con «Te avisamos cuando abran los planes» debajo.

- `frontend/components/landing/Precios.tsx`: platos fijos, sin elegir, y
  sin pedir los planes a la API.
- `frontend/app/globals.css`: fuera las reglas de los platos que se elegían
  y de «sugerencia de la casa»; el óvalo marca `data-destacado`.
- `frontend/public/llms.txt`: los planes se anuncian pronto.
- Pruebas: `e2e/landing.spec.ts` fija que no haya montos ni platos para
  elegir y que el botón vaya al alta; `e2e/plan-elegido.spec.ts` arranca el
  alta con `?plan=` en la dirección.

**Por qué así:** la cuenta del comercio hace de lista de espera. Cuando se
anuncien los planes, el aviso les llega por las notificaciones de la app,
igual que el de los puestos nuevos, y no hace falta un formulario ni
backend nuevo. Se descartó una lista de espera aparte con el mail del local.

**Qué no cambió:** «Mi plan» dentro de la app, `lib/plan-elegido.ts` y
`components/landing/planes.ts` (los usa la prueba del plan elegido). La
landing anterior de `/historia`, que no se indexa, sigue con su carta.

**Queda abierto:** volver a mostrar los planes en la portada cuando se
anuncien.

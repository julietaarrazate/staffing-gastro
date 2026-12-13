# Landing: la pizarra de precios en mayúsculas escritas a mano

**Pedido:** Julieta, 2026-12-13. Mostró referencias de letra a mano de
gastronomía (la vidriera de Argot Café, el logo de Amina, la firma de
Anomaly) y, entre cuatro letras gratis aplicadas a la pizarra, eligió
Covered By Your Grace.

**Qué cambió:** la pizarra de la sección de precios («Hoy marcha / Planes /
se anuncian pronto / comisión por turno: $0») va entera en Covered By Your
Grace, en mayúsculas, también «Planes», que antes iba en Anton.
`frontend/components/landing/letras.ts` carga la letra como `--font-tiza`
(sin precarga: la pizarra está lejos del inicio) y deja de cargar Mansalva
en la landing; `.landing-tiza` en `frontend/app/globals.css`. Se borró
`.landing-mano`, que ya no usaba nada. La animación de la tiza no cambia.

**Por qué así:** una sola letra a mano en la landing, así no se suma una
cuarta: en la landing, Mansalva sólo quedaba en la pizarra. La app no se
toca y sigue con Mansalva (`frontend/lib/letras.ts`).

**Queda abierto:** la firma del pie (un «oído» escrito a mano detrás del
©). Julieta duda entre Mrs Saint Delafield y Rock Salt, y entre negro, gris
y blanco.

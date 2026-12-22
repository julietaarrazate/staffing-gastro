# Landing: las tarjetas de los dos lados, derechas y más llenas; el lado de quien trabaja, en blanco (#936)

**Pedido:** Julieta (2026-12-22). Dejar la landing que está en producción (#935, de Abril) y mejorar sólo las
tarjetas que pasan, tomando como vara las de la portada de antiwebslop.com en compu, celular, negro y blanco. El
scroll sigue haciendo pasar las tarjetas; el color cambia al tocar la pastilla y desde ahí se sigue bajando.

**Qué cambió:**

- Las tarjetas van derechas (antes cada una llevaba un giro fijo) y lo de adentro ocupa el 86 % del ancho: la cara de
  cada persona a media tarjeta, la comanda, el mapa, el sello y los turnos con el pago grande.
- El borde que mira a la frase queda siempre a la misma distancia (34 px en compu, 28 en celular) y la tarjeta crece
  hacia afuera. La sección no entra ni se va vacía.
- «Necesito personal» sigue en negro; «Quiero trabajar» pasa a blanco. Lo cambia la pastilla, nunca el scroll: la
  página no se mueve y las tarjetas se dan vuelta en el lugar. El encabezado toma el color nuevo en el momento.
- El recorrido fijo es más corto: 240vh en compu (antes 300) y 210vh en celular (antes 260).
- Con «reducir movimiento», o con el celular acostado (menos de 520 px de alto), no hay recorrido: la frase y debajo
  las tarjetas quietas. Antes las tarjetas quedaban arriba de la frase.
- Los ejemplos son los mismos, salvo que en la tarjeta de cada turno ya no va el nombre del local (sigue
  en la lista que lee el lector de pantalla).
- El foco del teclado en la pastilla se ve también sobre blanco (lo marcó la revisión).
- «¿Cómo se verifican los perfiles?» decía que quien trabaja «puede» verificarse; ahora dice que lo hace antes de su
  primer turno, con DNI y selfie, y que lo revisa alguien del equipo, como en `/terminos` (Julieta).

Archivos: `frontend/components/landing/pase/{DosLados,Pasada,Encabezado}.tsx`, `barra.ts` (`CAMBIO_DE_ZONA`), el
bloque «Los dos lados» de `frontend/app/globals.css`, `frontend/public/landing/pase/riel-tarjeta-{1,2}.webp`
(recortes de `riel-1` y `riel-2`) y `frontend/e2e/landing.spec.ts`.

**Por qué así:**

- Las cuentas salen de medir la referencia: sin giro, dos carriles con el borde de adentro fijo, bandeja apenas más
  clara que el fondo y contenido casi tan ancho como ella. Se tomó la idea, no sus imágenes ni sus textos.
- La primera maqueta cambiaba de negro a blanco sola, a mitad del scroll. Julieta lo descartó: el color es de quien
  toca, no del recorrido.
- Se probó con fotos de oficios de Unsplash y no se usaron: desde la sesión no se pudo confirmar la licencia de cada
  una. Van los retratos, el mapa y el riel que ya eran de Oído.
- La frase del local pasó de «Personal verificado, cerca de tu local» (Abril, 2026-12-21) a «Personal gastronómico
  verificado, cerca de tu local» (Julieta, 2026-12-22): dice el rubro. «Verificado» se sostiene: para que un local
  pueda asignarle un turno, la persona tiene que verificar su identidad (`/terminos`, `VERIFICACION_OBLIGATORIA`).
- Sigue la decisión de Abril del 2026-12-21 de no poner ningún renglón chico alrededor de la frase.

**Queda abierto:**

- Las cuatro fotos del fondo del inicio (`public/landing/pase/oficios/`) siguen siendo las de Square, sin licencia
  confirmada. Hay que reemplazarlas; no entró en este pedido.
- Quien no toca la pastilla ve sólo el lado del local, igual que antes.
- Falta mirarla en un iPhone de verdad: las pruebas corren en Chromium.

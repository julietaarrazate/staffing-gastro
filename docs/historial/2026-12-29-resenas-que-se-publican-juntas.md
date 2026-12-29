# Las reseñas se publican cuando calificaron los dos, o a los 14 días (#993)

**Pedido:** Abril, 2026-12-29, siguiendo la auditoría antes de la beta (S5,
decisiones C5 y C25): que nadie califique mirando lo que le pusieron, como en
las otras apps de dos lados.

**Qué pasaba:** una reseña se le mostraba a quien la recibía en el momento, y
no había plazo para calificar. La persona ponía una estrella; el comercio
recibía el aviso, la leía y recién ahí calificaba con una estrella, cuando
quisiera, incluso meses después.

**Qué cambió:**

- **Plazo para calificar: 14 días** desde el horario de fin del turno
  (`backend/app/modules/review/domain/plazo.py`). Pasado el plazo el servidor
  contesta 409 `plazo_para_calificar_cerrado`, y la caja de calificar dice
  «Quedó sin calificar: el plazo cierra a los 14 días de terminado el turno».
  En la fila compacta del panel del comercio ya no aparece «Calificar».
- **Publicación conjunta.** Una reseña nueva queda guardada sin publicar
  (`reviews.published_at` vacío): quien la recibe no la ve en su perfil, ni en
  el turno, ni en su perfil público, y no le mueve el promedio. Se publica
  cuando la otra parte califica (las dos a la vez) o cuando cierra el plazo.
- **Avisos.** A quien todavía no calificó: «Te dejaron una reseña. Calificá
  vos también para verla. Si no, se publica el 13/7, cuando cierra el plazo»,
  con el enlace adonde se califica (panel o «Mis turnos»), sin la nota ni el
  comentario. Al publicarse: «Ya podés ver tu reseña».
- **Al cierre las publica el planificador**
  (`review/infrastructure/publicacion.py`, registrado en `app/main.py`). La
  misma pasada publica dos reseñas del mismo turno que hayan llegado en el
  mismo instante sin verse.
- **La pantalla lo dice** (`frontend/components/ReviewBox.tsx`,
  `frontend/lib/resenas.ts`): antes de enviar, «La otra parte la ve cuando
  también califique, o el 13/07, cuando cierra el plazo»; después, «Todavía no
  se publicó…» hasta que se publica. En la ficha de una persona la
  administración ve «Sin publicar todavía».
- **Migración 0091** (`reviews.published_at`, `reviews.window_closes_at`): las
  reseñas que ya existían quedan publicadas con su fecha; no se esconde nada
  que ya se veía. Es compatible con la versión anterior de la app (ADR-0052).

- **«Descargar mis datos» no la adelanta.** La exportación traía la nota y
  el comentario de una reseña recibida antes de que la persona calificara
  (lo encontró la revisión). Ahora una reseña recibida entra en la
  exportación recién cuando se publica; las que la persona dejó van siempre
  (`review/infrastructure/account_data.py`).
- **«¿Llegó a horario?» no tiene plazo.** Con el plazo para calificar
  cerrado, la caja dice que el turno quedó sin calificar y deja responder por
  la llegada con «Guardar respuesta»; en la compu, el botón de la fila dice
  «¿Llegó a horario?» en vez de «Calificar».

**Queda abierto:** el plazo se cuenta desde el horario de fin del turno, no
desde que se cerró; un turno que el comercio cierra tarde tiene menos días
(Oído lo cierra solo a los tres días de la salida, así que quedan al menos
diez).

Pruebas: `backend/tests/test_resenas_publicacion.py` (11),
`frontend/components/ReviewBox.test.tsx` (7 nuevas) y
`frontend/lib/resenas.test.ts` (4). Se adaptaron las que daban por hecho que
la reseña se veía al instante (`test_review.py`, `test_resenas_moderadas.py`,
`test_rendimiento_consultas.py`).

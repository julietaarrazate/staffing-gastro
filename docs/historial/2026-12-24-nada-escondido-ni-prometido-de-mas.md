# Que la pantalla no esconda ni prometa de más

**Pedido:** Julieta (2026-12-23), tercera tanda de la auditoría previa a la beta
(puntos 10 a 13 del informe).

## Qué pasaba

- El panel del comercio traía **los últimos 50 turnos creados**. Con un evento de
  50 mozos, un turno confirmado para mañana desapareció, sin ningún cartel.
- Quien no había terminado su perfil leía que fallaba la conexión («Mis turnos»)
  o un error sin salida («Postularme»).
- **Una reseña con insultos o un teléfono se publicaba**, y nadie la podía ocultar.
- La app prometía dos cosas que no eran: chatear antes de elegir, y la identidad
  verificada en todos los perfiles.

## Qué cambió

| Qué | Dónde |
|---|---|
| El panel trae siempre todos los turnos activos; el historial llega de a 50, solo, al ir a semanas anteriores | `GET /shifts/me`, `lib/historial-del-panel.ts` |
| Sin perfil terminado, «Mis turnos», el turno y «Postularme» dicen qué falta, con el botón para completarlo; al terminar se vuelve al turno | `lib/perfil-faltante.ts`, `components/PerfilSinTerminar.tsx` |
| El comentario de una reseña no lleva contacto, documentos, links ni insultos; se explica junto al campo | `core/filtro_de_texto.py` (compartido con el chat), `review/domain/comment_policy.py` |
| «Reportar» en cada comentario recibido, y «Ocultar comentario» en la ficha de administración | `components/ReceivedReviews.tsx`, `components/admin/ResenasDePersona.tsx` |
| Se sacó la promesa del chat, y la de identidad dice «Quien toma tu turno tiene la identidad verificada» | `candidate/GuaranteeCard.tsx`, `landing/pase/DosLados.tsx` |
| En Candidatos, los números de la tarjeta grande entran enteros: «Sin datos», y la distancia, que a 360 y 375 px se leía «38,7 kn» | `candidate/CandidatoDestacado.tsx`, `.cifras-destacada` en `globals.css` |

## Por qué así

- **El historial sin botón «Ver más»** (el informe proponía uno): el panel ya se
  recorre por semanas, y al ir a una que no se trajo, se trae. Un botón al final
  de la lista no habría ayudado a quien usa las flechas.
- **La reseña es más permisiva que el chat** donde hace falta contar qué pasó:
  «avisó por WhatsApp» y «pagó por adelantado» se pueden escribir.
- **Con la discriminación es más estricta que el chat:** queda publicada en el
  perfil de alguien. El filtro del chat decide igual que antes (comparado con
  unos 21.000 mensajes: ninguna diferencia).
- **Primero se guarda la reseña y después «¿Llegó a horario?».** Era al revés:
  con el filtro nuevo, un comentario rechazado dejaba guardada una llegada tarde
  que ya no se podía cambiar.
- **Ocultar no cambia la nota.** Si no, sería una forma de arreglar promedios.
- **En los datos que descarga quien recibió un comentario oculto va el aviso de
  que existe, sin el texto:** puede llevar datos de otra persona.
- **Un 400 del servidor no alcanza para decir «te falta el perfil»:** se confirma
  preguntando por el perfil, para no mandar a nadie a completar algo que ya hizo.

- **Cada columna mide por lo menos lo que mide su número,** en lugar de tres
  iguales con la letra más chica. A 320 px «Sin datos» se pasaba medio píxel:
  acá pasaba y en GitHub falló (#956). La distancia cortada ya estaba de antes.

## Para tener en cuenta

- Los eventos ya terminados del todo dejan de aparecer arriba del panel.
- Las reseñas de antes no se revisaron solas: si hay una que no va, se oculta.
- Suma dos columnas opcionales (migración 0083). Si se vuelve a la versión
  anterior, los comentarios ocultos se ven de nuevo mientras tanto.

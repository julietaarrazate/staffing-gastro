# ADR-0054 — Los avisos llegan, dicen la verdad y «urgente» vuelve a querer decir algo

**Estado:** aceptado · **Fecha:** 2026-12-24 · **Pedido:** Julieta, segunda
tanda de la auditoría previa a la beta (puntos 6 a 9).

Reemplaza a [ADR-0009](./ADR-0009-escalada-automatica-de-urgencia.md) y cambia de
qué depende la espera de [ADR-0015](./ADR-0015-turno-no-cubierto.md), §3.

## Contexto

1. **Nadie cerca, y nadie se enteraba.** Al publicar, el comercio leía que ya le
   habíamos avisado a la gente de la zona, aunque se le hubiera avisado a cero
   personas. La administración tampoco lo sabía.
2. **Todo terminaba siendo urgente.** A los 8 minutos, cualquier turno sin cubrir
   quedaba «urgente» para siempre, también uno para dentro de veinte días. Si todo
   es urgente, nada lo es, y quien recibe diez «¡Urgente!» apaga los avisos.
3. **Lo que no podía esperar, esperaba.** Un «no cobré», una consulta a soporte y
   una identidad que frenaba un turno quedaban en una lista del panel hasta que
   alguien entrara.
4. **El aviso no llevaba a lo que contaba.** Al comercio le abría el panel general.
   «Cambió un turno al que te postulaste» abría «Asignados», donde ese turno no está.

## Decisión

### 1. Se dice a cuánta gente le llegó

- Cada turno guarda a cuántas personas les llegó el aviso (`Shift.notified_count`)
  desde que está libre, en la tanda que más alcanzó. **Cero** es que no había a quién
  avisarle, ni a 40 km. **Vacío** es que no se sabe (los publicados antes, o uno que se
  reabrió y todavía no salió a buscar) o que ya no hace falta decirlo, porque alguien se
  postuló; ahí no se dice nada.
- El comercio lo lee al publicar, en el panel, en Candidatos y al publicar un
  evento: «Le avisamos a 12 personas cerca» o «Todavía no encontramos gente cerca
  para este turno», con «Compartir el turno» a mano. Dice «para este turno», no «para
  este puesto», porque la cuenta deja afuera a quien ya tiene otro turno a esa hora.
- **El número es de cuando salió el aviso**, no de ahora: por eso «no encontramos» y
  no «no hay». Pasado el plazo para invitar, el panel suma «Buscar de nuevo», y en
  Candidatos manda Recomendados, que se calcula en el momento.
- Es un dato del comercio y de la administración: a quien trabaja no se le manda.
- Con cero, la administración recibe un aviso en el momento, «Turnos en vivo» tiene
  el filtro «Sin gente cerca» y Métricas muestra **«Gente por zona»**: cuánta gente
  disponible hay en cada zona y puesto, y cuánta tiene los avisos prendidos.

### 2. Cuándo se avisa (`shift/domain/tandas_de_avisos.py`)

| Tanda | Cuándo | A quiénes |
|---|---|---|
| Primera | al publicar | 25 km, 20 personas y los favoritos |
| Segunda | a los 8 minutos de estar libre y sin nadie | 40 km, 40 personas y los favoritos |
| Último llamado | 6 horas antes de empezar, si sigue sin nadie | igual que la segunda |

- «Sin nadie» es sin que el comercio haya elegido a alguien. Con postulantes también
  salen, para que tenga entre quiénes elegir.
- Si en el círculo chico no hay nadie, el amplio sale en el momento.
- «Libre» es publicado o reabierto. Si quien lo tenía se baja y no queda nadie
  postulado, la tanda sale enseguida.
- Entre dos tandas amplias pasan al menos 2 horas (media hora si se reabrió uno que
  empieza en menos de 6).
- **De 0 a 8, hora argentina, no sale ninguna que pueda esperar.** Espera a las 8 si
  a esa hora todavía quedan 3 horas para organizarse; si no, el último llamado se
  adelanta a las 21 de la noche anterior.
- No le llega a quien ya tiene otro turno que se pisa ni a quien ya contestó sobre
  éste. Se saca antes del tope: el lugar lo ocupa la persona que sigue.
- Si el comercio cambia el puesto o muda el turno a más de 5 km, empieza de cero:
  los avisos que salieron eran para otra gente. **La primera corrección desde que está
  libre avisa en el momento**, y también cualquiera mientras a nadie le haya llegado. Las que siguen
  esperan 8 minutos desde el último cambio y respetan la separación entre tandas: ir y
  volver entre dos puestos no le manda un aviso por cambio a la misma gente.

### 3. Qué es urgente (`shift/domain/urgente.py`)

Lo que marca el comercio, o lo que empieza en menos de 6 horas y sigue sin cubrirse.
Es la misma ventana del carril urgente
([ADR-0031](./ADR-0031-orden-de-postulantes-y-reconfirmacion.md),
[ADR-0034](./ADR-0034-carril-urgente.md)).

- La segunda tanda **ya no marca nada**: dice «Sigue libre» o «Se liberó».
- Si la marca la puso Oído, `Shift.urgent_at` dice cuándo. Se va sola si el turno se
  corre y vuelve a haber tiempo. La que pone o saca el comercio, manda.
- La espera de «no cubierto» ya no mira la marca, sino si se pidió para ya: 30
  minutos si el comercio lo marcó urgente o lo publicó con menos de 6 horas de
  margen; 2 horas si no.

### 4. Lo que no puede esperar le avisa a la administración

Puerto `AdminAlerts`: aviso en la app y en el teléfono a cada cuenta de
administración activa, y mail a `ADMIN_EMAILS`.

| Motivo | Abre |
|---|---|
| Alguien avisó que no cobró | la consulta |
| Una consulta nueva a soporte, o una respuesta | la consulta |
| Una identidad sin revisar de alguien que ya se postuló | Verificación |
| Una tanda que no encontró a quién avisarle: al publicar, al reabrirse o en el último llamado | «En vivo», filtrado |

- Los avisos en la app y en el teléfono salen siempre. **El mail tiene freno**: por
  motivo, uno por hora y hasta 8 por día (3 para «nadie cerca»). El cupo es de 100 por
  día y se comparte con quien espera confirmar su cuenta
  ([ADR-0030](./ADR-0030-cupo-gratis-y-topes-de-gasto.md)).
- **Sin repetir.** De una consulta, uno por hora, salvo que en el medio haya
  contestado la administración: lo que sigue es una respuesta y alguien la tiene que
  leer. De un turno sin nadie cerca, uno por día y por búsqueda: si el comercio cambia
  el puesto y tampoco hay nadie, es otra cosa la que falta. **Con alguien postulado no
  sale**: hay a quién elegir.
- El texto no lleva el nombre de la persona: se ve al abrir el enlace.
- Lo que hace una cuenta de prueba no manda mail
  ([ADR-0049](./ADR-0049-cuentas-de-prueba-y-su-arenero.md)).
- Si el aparato tiene los avisos apagados, la portada de la administración lo dice y
  lleva a prenderlos.

### 5. El aviso abre el turno del que habla

`/shifts?turno=<id>` lleva al día y a la fila, y la marca unos segundos.
`/my-shifts?turno=<id>` abre la pestaña donde está ese turno, también «Postulaciones».
Al crear un aviso de turno el enlace es obligatorio (`_notify_company`, `_notify_worker`).
Dos no abren un turno, a propósito: a quien se postuló y le cancelaron el turno, el aviso lo
lleva a buscar otro (`/feed`), y una reseña recibida, al perfil.

## Consecuencias

- La migración `0082` suma cuatro columnas opcionales (`notified_count`, `urgent_at`,
  `searching_since`, `audience_changed_at`): la versión anterior puede seguir corriendo con esta base
  ([ADR-0052](./ADR-0052-volver-atras-con-la-base-migrada.md)).
- Los turnos que la versión anterior ya marcó urgentes **quedan marcados**: no hay
  registro de quién los marcó, así que cuentan como del comercio.
- El evento de registro `shift.escalated` ya no existe. Ahora son `shift.notified`
  (a cuántos, si fue amplia, si fue de nuevo), `shift.urgent` y `admin.aviso`.
- Sigue sin haber registro de **a quién** se le avisó de qué turno: entre tandas se
  repite gente, y por eso el texto dice que sigue libre.
- Hasta que haya gente en una zona, un comercio puede leer «todavía no encontramos
  gente cerca». Es a propósito: es verdad, y le dice qué hacer mientras.

## Lo que se descartó

- **No avisarle al comercio que no hay nadie.** Se entera igual, más tarde y peor.
- **Avisar a más distancia hasta encontrar a alguien.** «Cerca tuyo» dejaría de ser
  cierto, y a quien le llega un turno a 80 km deja de mirar los avisos.
- **Un mail por cada hecho.** Con cien consultas en un día nadie podría confirmar su
  cuenta.
- **Un registro de a quién se le avisó.** Permite no repetir y medir quién vio qué,
  pero es una tabla que crece con cada tanda. Conviene cuando haya volumen.

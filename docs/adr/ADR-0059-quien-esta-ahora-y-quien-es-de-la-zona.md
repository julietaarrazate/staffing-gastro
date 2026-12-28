# ADR-0059 — De quién se dice a cuántos metros está, y a quién se cuenta: «Disponible ahora» y «De la zona»

**Estado:** aceptado · **Fecha:** 2026-12-28 · **Pedido:** Abril («veo que hay personas que se
registraron y que no están acá y aparecen en el mapa como personas cercanas»; aprobó la
propuesta por escrito el mismo día).

Cambia qué se le muestra al comercio de [ADR-0014](./ADR-0014-ubicacion-en-tiempo-real.md) (la
posición «Disponible ahora» frente a la del perfil) y a quién cuenta el «Le avisamos a N» de
[ADR-0054](./ADR-0054-avisos-que-dicen-la-verdad.md). No cambia cómo se protege el domicilio
(el punto desplazado y la distancia pública siguen igual) ni a quién le llega el aviso.

## Contexto

Quien se registra elige una zona. Ese punto quedaba como su ubicación para siempre, y la app
lo usaba igual que una ubicación de verdad: en «Buscar personas» decía «a 400 m», en el mapa
ponía un pin, en «Recomendados» decía la distancia y al publicar contaba «Le avisamos a 5
personas cerca». Amigas de Abril que se registraron para probar eligieron Palermo o Chacarita,
no estaban ahí, y salían como personas cercanas. Para un producto que promete cubrir un turno
en minutos, decir «cerca» de alguien de quien no se sabe dónde está es prometer de más.

Sólo de una persona se sabe dónde está: la que prendió «Disponible ahora» (ADR-0014), que
manda su ubicación en ese momento y por un rato.

La investigación de cómo lo resuelven otros productos y las opciones que se descartaron están
en el documento privado de crecimiento, no acá.

## Decisión

1. **Dos grupos, y se dice cuál es cuál.** «Disponibles ahora»: avisaron que pueden trabajar
   ya, y su distancia se midió desde donde están. «De la zona»: eligieron esa zona al
   registrarse y no se sabe dónde están ahora.
2. **Los metros se dicen sólo de quien está disponible ahora.** A la gente de la zona se la
   muestra por su zona («Zona: Palermo»). La distancia a su zona se sigue calculando, porque
   corta por radio, ordena y entra al puntaje, pero no sale del servidor: `distance_km` va
   vacía cuando `is_live` es falso, en `/matching/search` y en `/shifts/{id}/candidates`. En
   `/matching/search` tampoco sale su punto (`latitude` y `longitude` van vacíos): con el punto
   desplazado de la zona se sacaba la misma distancia que no se dice. Lo que sigue pudiendo
   saberse es lo que la búsqueda no puede esconder: que su zona cae dentro del radio pedido.
   Quien repita la búsqueda achicando el radio desde varios puntos puede acercarse a ese punto
   de la zona. No es más de lo que ya se veía antes de esta decisión, y sigue siendo el punto
   desplazado (ADR-0014), nunca el domicilio. Si hiciera falta cerrarlo, se redondea el radio
   que acepta la búsqueda.
3. **Primero quien está.** En «Buscar personas» van primero las disponibles ahora, por
   distancia, y después la gente de la zona.
4. **En el mapa, un pin con foto es una persona que está ahí ahora.** La gente de la zona va
   junta, en un círculo con el número de personas por zona. El círculo se pone en el centro
   del barrio, que la pantalla saca del nombre de la zona como lo guarda el selector
   («Palermo, CABA»; también vale «Palermo» a secas). Quien no tiene zona, o la tiene escrita
   de otra forma, queda en la lista y no va al mapa.
5. **Quien no abre la app hace 14 días no sale ni se cuenta** (`SIN_ABRIR_LA_APP`). No aparece
   en «Buscar personas» ni en «Recomendados», y no entra en el «Le avisamos a N». Vuelve sola
   apenas entra: nadie tiene que reactivarla.
6. **El aviso le sigue llegando.** Es lo que la puede traer de vuelta. Pero el cupo de avisos
   es primero de quien está: a la que no abre la app le toca un lugar sólo si sobra. Y si en el
   círculo chico sólo hay gente así, se mira más lejos en el momento, igual que cuando no hay
   nadie. El turno guarda a cuántas de ellas les llegó (`shifts.notified_dormant_count`, que
   no se le muestra a nadie del comercio): si sólo les llegó a ellas el comercio lee «todavía
   no encontramos gente cerca» y la administración recibe su aviso de «no hay gente cerca»,
   que dice a cuántas les llegó igual; pero cambiar la zona o el puesto no les repite el aviso
   en cada edición, como no se le repite a nadie (ADR-0054).
7. **«Le avisamos a 5 personas: 1 disponible ahora y 4 de la zona.»** El turno guarda, junto
   con el total, cuántas de esas personas estaban disponibles ahora
   (`shifts.notified_live_count`, migración 0087, la misma que agrega
   `notified_dormant_count`). Las dos cifras son de la misma tanda, la que más alcanzó. En los turnos de antes queda vacía y la app dice sólo el total.

### Cómo se sabe si alguien abrió la app

No se guarda una «última vez activa». Se lee de lo que el ingreso ya escribe: cada vez que
alguien entra, o vuelve a usar la app después de un rato, nace una fila en `refresh_sessions`
(el pase de acceso dura 15 minutos y se renueva al usarla). Una persona «está» si tiene una
fila de los últimos 14 días o si su cuenta se creó en ese plazo. Cerrar sesión revoca la fila
pero no la borra, y las vencidas se limpian recién a los 30 días, así que para 14 días la fila
más nueva siempre está.

Se eligió así para no tocar el camino del ingreso ni escribir en la base en cada pedido. La
consulta vive en un solo lugar (`_abrio_la_app`, en el repositorio de candidatos de matching).

### Por qué 14 días

Con menos, mientras hay poca actividad la lista se vacía y el comercio ve «nadie por acá» de
gente que entra una vez por semana. Con más, vuelve a salir quien se registró para probar. Es
una constante: se cambia en un lugar.

## Consecuencias

- El comercio ve menos personas que antes, y las que ve son de verdad. Mientras poca gente
  use «Disponible ahora», el primer grupo va a estar casi siempre vacío: es la verdad, y es el
  incentivo para que quien busca trabajo lo prenda.
- La zona que alguien eligió al registrarse no se corrige sola si se mudó. Sigue pendiente
  (tablero privado): ofrecer actualizarla.
- `/admin` sigue viendo el total de avisados; no se le agregó el desglose.
- El número de gente por zona de la administración (`count_people`) cuenta también a quien no
  abre la app: es a cuánta gente le llega un aviso, no cuánta se le muestra a un comercio.
- La versión anterior de la app corre con la base nueva: la columna puede quedar vacía
  ([ADR-0052](./ADR-0052-volver-atras-con-la-base-migrada.md)).

## Cómo se prueba

`backend/tests/test_buscar_personas_dos_grupos.py` (13 pruebas: los dos grupos, los 14 días,
los avisos y el cupo); en el frontend, `lib/alcance.test.ts`, `lib/personas-cerca.test.ts` y
`e2e/buscar-personas-dos-grupos.spec.ts`.

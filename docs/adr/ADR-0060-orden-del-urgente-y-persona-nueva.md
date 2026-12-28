# ADR-0060 — En un turno urgente, primero la gente que el local conoce y quien nunca faltó; y una persona nueva no vale «cero estrellas»

**Estado:** aceptado · **Fecha:** 2026-12-28 · **Pedido:** Abril (aprobó las recomendaciones C37 y
C39 del repaso de la lógica del motor: «si me recomendás eso, sí»).

Completa lo que [ADR-0031](./ADR-0031-orden-de-postulantes-y-reconfirmacion.md) dejó pendiente:
el orden de los postulantes de un turno urgente era «el de antes de P2, hasta que P4 defina el
suyo», y nunca se definió. Cambia además dos números del puntaje (`scoring.py`) que ADR-0031 no
tocó.

## Contexto

Un turno es urgente si el comercio lo marcó o empieza en menos de 6 horas (ADR-0054). En esa
lista, el orden de los postulantes miraba sólo turnos hechos, calificación y puntualidad: no
miraba si el local ya conocía a la persona ni si había faltado sin avisar. En un turno
programado ya se miraban las dos cosas (ADR-0031). El resultado era que la misma lista se daba
vuelta cuando el turno pasaba a urgente: la favorita del local bajaba al final y quien había
faltado, si tenía buena calificación, subía primera. Y es justo en un turno para dentro de una
hora donde una ausencia no tiene arreglo.

En el puntaje con el que se ordena a quién avisarle y a quién recomendar había dos cosas más:

- Quien recién se registraba tenía calificación 0 y eso entraba como «cero estrellas», el peor
  valor posible en un factor que pesa 0,25, sin haber hecho nada mal. El desempeño sin
  historial ya valía neutro; la calificación, no.
- Los años de experiencia que la persona declara al registrarse (nadie los comprueba) pesaban
  0,15: lo mismo que estar 12,5 km más cerca.

La comparación con otros productos, que es de donde sale la propuesta, está en el documento
privado de crecimiento, no acá.

## Decisión

1. **Orden de los postulantes de un turno urgente** (`clave_urgente`): quien tuvo el turno y lo
   dejó, al final (ADR-0026, sin cambios); después, la favorita del local o quien ya trabajó
   ahí; después, quien no tiene ausencias; después, lo que ya había: quien tiene turnos hechos,
   calificación, puntualidad, cantidad de turnos y quién se postuló antes.
2. **Sin datos, la calificación vale neutro (0,5)** en el puntaje (`REPUTACION_SIN_DATOS`): sin
   turnos hechos, o con turnos hechos y todavía sin ninguna calificación. Las estrellas van de 1
   a 5, así que un promedio de 0 es «nadie la calificó». Vale para todo lo que usa el puntaje:
   los avisos y los recomendados. «Buscar personas» no lo usa (ordena por «Disponible ahora» y
   distancia), así que ahí no cambia nada.
3. **En el carril urgente, el 15 % de los años declarados pasa a los turnos terminados en Oído
   en ese puesto** (`URGENTE_WEIGHTS`): distancia 0,30, calificación 0,25, puntualidad 0,15,
   desempeño 0,15, experiencia comprobada 0,15, años declarados 0. Lo usan los recomendados de
   un turno urgente y el orden de a quién avisarle de un turno urgente.

## Lo que no cambia

- El carril programado (orden de postulantes y `PROGRAMADO_WEIGHTS`), donde los años declarados
  siguen pesando 0,15.
- El aviso de un turno programado: sigue con `DEFAULT_WEIGHTS`.
- «Buscar personas», que no usa el puntaje.
- El cupo reservado a gente nueva verificada en los avisos (`cupo_de_avisos.py`).
- Qué se le muestra al comercio de cada persona: la calificación que ve es la misma («sin
  calificaciones todavía» cuando no hay); lo neutro es sólo para ordenar.

## Consecuencias

- La lista de postulantes ya no se da vuelta cuando un turno pasa de programado a urgente: en
  los dos manda primero la confianza del local y después no haber faltado.
- A la misma distancia, una persona nueva empata con quien tiene un solo turno y una reseña de
  1 estrella (antes quedaba 0,125 abajo), y sigue debajo de quien cumplió y está bien
  calificada.
- En un urgente, declarar muchos años ya no adelanta a nadie; haber terminado turnos en ese
  puesto, sí.
- Es condición para prender el carril urgente (`URGENTE_DIRECTO`): con el carril prendido, el
  orden de esa lista decide a quién acepta el comercio.

## Alternativas descartadas

- **Sumar al orden del urgente quién tiene «Disponible ahora» y quién está más cerca.** Tiene
  sentido para cubrir en minutos, pero la lista de postulantes hoy no ordena por distancia en
  ningún carril (ADR-0031) y mostrarla distinto pide su propia decisión. Queda como propuesta.
- **Suavizar la calificación con las primeras reseñas** (que una sola reseña no mueva tanto el
  promedio). Es más fino que «neutro sin datos», pero cambia el valor de todas las personas con
  pocas reseñas, no sólo de las nuevas. Queda como propuesta.

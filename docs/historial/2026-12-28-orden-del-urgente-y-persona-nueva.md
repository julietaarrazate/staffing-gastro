# En un turno urgente, primero la gente del local y quien nunca faltó; y una persona nueva no vale «cero estrellas» (#986)

**Pedido:** Abril (2026-12-28), al aprobar las recomendaciones C37 y C39 del repaso de la lógica
del motor («si me recomendás eso, sí»). Son LOG1 y LOG4 de la lista privada. La decisión quedó
escrita en [ADR-0060](../adr/ADR-0060-orden-del-urgente-y-persona-nueva.md).

**Qué pasaba:**

- La lista de postulantes de un turno urgente no miraba si el local ya conocía a la persona ni si
  había faltado sin avisar. La misma lista se daba vuelta cuando el turno pasaba de programado a
  urgente: la favorita del local bajaba al final y quien había faltado, con buena calificación,
  subía primera.
- Quien recién se registraba valía «cero estrellas» en el puntaje con el que se decide a quién
  avisarle y a quién recomendar, sin haber hecho nada mal.
- Los años de experiencia que la persona declara (nadie los comprueba) pesaban lo mismo que
  estar 12,5 km más cerca.

**Qué cambió:**

- **Orden de los postulantes de un urgente** (`matching/domain/orden_postulantes.py`,
  `clave_urgente`): primero la favorita del local o quien ya trabajó ahí; después quien no tiene
  ausencias; después lo de siempre (turnos hechos, calificación, puntualidad, cantidad).
- **Sin datos, la calificación vale neutro** (`matching/domain/scoring.py`,
  `REPUTACION_SIN_DATOS = 0.5`): sin turnos hechos, o sin ninguna calificación todavía. Vale para
  avisos y recomendados («Buscar personas» no usa el puntaje). Lo que el comercio ve de la
  persona no cambia.
- **En el carril urgente pesan los turnos hechos en el puesto, no los años declarados**
  (`value_objects.py`, `URGENTE_WEIGHTS`): lo usan los recomendados de un turno urgente
  (`matching/application/services.py`) y el orden de a quién avisarle de un turno urgente
  (`shift/application/tandas.py`, que ahora cuenta los turnos terminados en ese puesto).

**Lo que no se tocó:** el carril programado; el aviso de un turno programado (sigue con los
pesos de siempre); «Buscar personas», que no usa el puntaje; el cupo de avisos
reservado a gente nueva verificada; el interruptor del carril urgente (`URGENTE_DIRECTO`), que
sigue apagado hasta que Abril lo confirme.

**Pruebas (fallan con el código de antes):**

- `backend/tests/test_orden_postulantes.py`: el orden nuevo del urgente (confianza del local,
  ausencias, historial), el mismo turno en los dos carriles por la API, y el aviso de un turno
  urgente con lugar para uno solo.
- `backend/tests/test_matching_scoring.py`: la persona nueva vale neutro; una calificación sin
  turnos que la respalden no cuenta; el caso del repaso (una persona nueva ya no queda debajo de
  quien tiene un solo turno y una reseña de 1 estrella); y los pesos del urgente.

**Documentos:** ADR-0060 (nueva), nota en ADR-0031, `docs/reference/MATCHING.md`,
`docs/reference/MAPA_DEL_CODIGO.md`.

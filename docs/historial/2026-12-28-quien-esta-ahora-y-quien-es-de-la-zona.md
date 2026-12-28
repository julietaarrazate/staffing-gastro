# «Buscar personas» en dos grupos: quién está ahora y quién es de la zona (#984)

**Pedido:** Abril (2026-12-28): «veo que hay personas que se registraron y que no están acá y
aparecen en el mapa como personas cercanas». Aprobó por escrito la propuesta y el dibujo «hoy /
propuesta» el mismo día. Es el GEO1 de la lista privada (decisiones C30 y C31).

**Qué pasaba:** la zona que alguien elige al registrarse quedaba como su ubicación para siempre y
la app la usaba como si fuera de verdad. En «Buscar personas» decía «a 400 m», en el mapa ponía
un pin, en «Recomendados» decía la distancia y al publicar contaba «Le avisamos a 5 personas
cerca». Quien se registró para probar y no estaba ahí salía igual, como cercana.

**Qué cambió** ([ADR-0059](../adr/ADR-0059-quien-esta-ahora-y-quien-es-de-la-zona.md)):

- **Dos grupos.** «Disponibles ahora» (avisaron que pueden trabajar ya; la distancia es desde
  donde están) y «De la zona» (eligieron esa zona al registrarse; no se sabe dónde están). El
  título dice cuántas hay de cada una: «1 disponible ahora, 4 de la zona».
- **Los metros, sólo de quien está ahora.** A la gente de la zona se la muestra por su zona
  («Zona: Palermo»), en «Buscar personas» y en «Recomendados». El servidor ya no manda esa
  distancia: la sigue usando para cortar por radio, ordenar y puntuar.
- **El mapa.** Un pin con foto es una persona que está ahí ahora. La gente de la zona va junta,
  en un círculo con cuántas son por zona.
- **14 días sin abrir la app.** Deja de salir en «Buscar personas» y en «Recomendados», y no se
  la cuenta entre los avisados. El aviso le sigue llegando (es lo que la puede traer de vuelta),
  pero el cupo es primero de quien está. Vuelve sola cuando entra.
- **«Le avisamos a 5 personas: 1 disponible ahora y 4 de la zona.»** El turno guarda cuántas de
  las avisadas estaban disponibles ahora (`shifts.notified_live_count`, migración 0087). Los
  turnos de antes siguen diciendo sólo el total.

**Cómo se sabe si alguien abrió la app:** no se guarda nada nuevo. Se lee de las sesiones que el
ingreso ya escribe (`refresh_sessions`): una fila de los últimos 14 días, o una cuenta creada en
ese plazo. Vive en un solo lugar: `_abrio_la_app`, en
`backend/app/modules/matching/infrastructure/repositories.py`.

**Archivos:** servidor, `matching/` (dominio, servicio, repositorio y esquemas),
`shift/application/tandas.py`, `shift/` (entidad, modelo, repositorio, esquemas) y la migración
`0087`. Pantallas, `app/search/page.tsx`, `components/employer/PersonaCerca.tsx`,
`components/WorkerSearchMap.tsx`, `components/map/ZonaMarker.tsx`,
`components/candidate/CandidateSignals.tsx`, `lib/personas-cerca.ts` y `lib/alcance.ts`.

**Lo que encontró el revisor (otro agente) y quedó arreglado en este PR:**

- El círculo del mapa no encontraba el centro del barrio: la app guarda la zona como «Palermo,
  CABA» y se buscaba «Palermo» a secas. Con una sola persona, el círculo caía sobre su punto,
  igual que el pin de antes. Ahora se reconoce la zona con su provincia y «Palermo» y «Palermo,
  CABA» van en el mismo círculo.
- Con sólo gente que no abre la app cerca, el turno quedaba en «0 personas» y cada cambio de zona
  o de puesto les mandaba el aviso de nuevo en el momento. Ahora el turno guarda a cuántas les
  llegó (`shifts.notified_dormant_count`, en la misma migración 0087) y la segunda edición espera
  al reloj, como con cualquiera. El aviso a la administración dice a cuántas les llegó igual.
- De quien no está ahora seguía saliendo su punto (desplazado) en `/matching/search`, y con él
  se sacaba la misma distancia que ya no se dice. Ya no sale: el mapa la ubica por su zona.

Lo que el revisor intentó romper y aguantó: cada renovación de la sesión escribe una fila nueva,
así que quien usa la app todos los días no queda como «no abre la app»; el dato de «disponibles
ahora» no le llega a quien trabaja; la migración sigue a la última de `main` y se puede deshacer.

**Lo que queda pendiente (aprobado, en cola):** llegada sin GPS y margen de error del teléfono;
«Disponible ahora» de dos horas con renovación; «a la vuelta» sólo a menos de 3 km; buscador de
direcciones. Que la dirección exacta sea obligatoria para publicar espera sus dibujos.

**Pruebas:** `backend/tests/test_buscar_personas_dos_grupos.py` (17; quince fallan con el código de
antes y dos cuidan que no se filtre de más); se ajustaron cinco pruebas viejas del servidor que
esperaban ver los metros de la gente de la zona. En el frontend: `lib/personas-cerca.test.ts`,
casos nuevos en `lib/alcance.test.ts` y `components/candidate/CandidateSignals.test.tsx`, y la
prueba de pantalla `e2e/buscar-personas-dos-grupos.spec.ts` (título, los dos grupos, el mapa y
que todo se lea en claro y oscuro). Se ajustaron los títulos y los datos de ejemplo de seis
pruebas de pantalla viejas (`buscar-comercio-suave`, `compu-tarjetas-favoritos-buscar`,
`available-now`, `candidatos-suave`, `search-sheet-overscroll`, `avisos-que-llegan`) y se
regeneró `e2e/contrato/respuestas.json` con los datos nuevos del servidor.

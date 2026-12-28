# ADR-0049 — Cuentas de prueba: una marca de la admin y un arenero que no se cruza con lo real

**Estado:** aceptado e implementado · **Fecha:** 2026-12-20 · **Pedido:**
Julieta · **Amplía** la exclusión por email de las cuentas invitadas y de «Ver
como» (`GUEST_ACCOUNT_EMAILS`, `TEST_ACCOUNT_EMAILS` en
`identity/application/services.py`) y la medición de
[ADR-0044](./ADR-0044-posthog-medicion-y-grabacion.md).

## Contexto

Antes de abrir la beta, las pruebas de Julieta y Abril con sus propias cuentas
ensuciaban todo: las métricas del panel, la puntualidad (un 0 % salió de
turnos de prueba), las reseñas, el uso del plan y PostHog. Y un trabajador
real habría visto turnos de un comercio de prueba (y podría postularse). Lo
único que existía era una lista fija de emails (las invitadas y las dos de
«Ver como»), que sólo se sacaba de algunas métricas.

## Decisión

1. **Una marca en la cuenta** (`users.is_test_account`, migración 0080). La
   pone o la saca **sólo la admin**, desde la ficha de la persona en
   «Personas» (`PUT /admin/users/{id}/test-account`), con confirmación y
   asiento en el registro (`marcar_cuenta_de_prueba`,
   `desmarcar_cuenta_de_prueba`). Sólo trabajadores y comercios: la admin no
   está en ningún arenero. «Personas» tiene el filtro «De prueba». Las dos
   cuentas de «Ver como» nacen marcadas. **Desde el 2026-12-27 también las dos
   invitadas** de «Explorar sin cuenta» (`guest_login`; la migración 0086 marcó
   las que ya existían): sin la marca, lo que publicaba una invitada les llegaba
   a personas reales y entraba al mapa del sitio.
2. **El arenero: lo de prueba sólo se cruza con lo de prueba** (la regla,
   `identity/domain/cuentas_de_prueba.py`: `se_cruzan`). Un trabajador de
   prueba ve en el feed, Buscar y el mapa sólo turnos de comercios de prueba,
   y uno real sólo de reales; los avisos de turno nuevo, la escalada y el
   reofrecimiento salen sólo al arenero del comercio; Buscar trabajadores,
   «Recomendados» e invitar/asignar sólo encuentran al propio arenero. Cruzar
   el arenero da **404** (no-disclosure): el detalle de un turno, postularse,
   asignar e invitar. La admin ve todo. El mapa del sitio no lista turnos de
   prueba, y su página pública (`GET /shifts/{id}/public`, `/turno/[id]`)
   responde 404, como un turno que no existe.
3. **Fuera de los números.** Las métricas y tableros del panel (Hoy, turnos
   en vivo, Métricas, embudo, Inactivos, suscripciones) sacan siempre las
   cuentas marcadas, además de las de la lista de emails
   (`identity/infrastructure/cuentas_de_prueba.py`: `fuera_de_los_numeros`).
   La referencia de pago de los turnos tampoco las usa. Un turno en el que
   participa una cuenta de prueba **no suma al uso del plan**: ni al cerrarse
   ni después, cuando el cierre de un turno real marca de una vez los
   completados sin contar del comercio (ADR-0048; el UPDATE deja afuera los
   de comercio o trabajador de prueba).
4. **La reputación de una cuenta real no carga con lo de una de prueba**
   (`cuenta_en_la_reputacion`): una reseña que deja una cuenta de prueba a
   una real no entra en su promedio ni en sus reseñas públicas (se filtra al
   leer, así que vale también para lo de antes), y llegadas, ausencias,
   cancelaciones, turnos completados y pagos de un turno de prueba no tocan
   los contadores de la parte real. Entre cuentas de prueba da igual. Al
   cambiar la marca se recalculan los promedios de reseñas afectados.
5. **PostHog:** la app no manda eventos ni grabación de una sesión de cuenta
   de prueba: `components/Analitica.tsx` la deja «excluida» en cuanto
   `/auth/me` dice `is_test_account`.
6. **Identidad para probar:** en la ficha de un trabajador de prueba la admin
   puede marcar la identidad verificada **sin documentos**
   (`POST /admin/users/{id}/verify-test-identity`, método de verificación
   `cuenta_de_prueba`, confianza baja, asentado como
   `verificar_identidad_de_prueba`). En una cuenta real responde 409: nunca.
   Así se prueban «Elegir» y «Voy» de punta a punta. **Al sacarle la marca**
   a esa cuenta, esa identidad se revoca en la misma llamada, antes de sacar la marca (vuelve a
   «no presentada», sin nombre verificado; asentado como
   `revocar_identidad_de_prueba`): una cuenta real nunca queda verificada sin
   DNI, y para verificarse presenta el documento como cualquiera. No es una sola
   transacción: si falla guardar la marca, la cuenta queda de prueba y sin esa
   identidad (estado seguro; al reintentar se completa), y puede faltar el
   asiento de la revocación.

## Por qué así

- **Marca en la cuenta y no una lista de emails en el código:** la lista no
  sirve para cuentas de personas (las de Julieta y Abril) y cambiarla pide un
  deploy. La marca la maneja la admin y queda auditada.
- **Filtrar en la consulta** (subconsulta sobre `users`, el mismo patrón que
  «comercio con la cuenta activa» del ADR-0024): la página paginada sale
  entera y no suma viajes a la base.
- **404 y no un mensaje:** para una cuenta real lo de prueba no existe, como
  lo ajeno.
- **Se descartó** un ambiente o una base aparte para probar: duplica la
  infraestructura y no prueba la app real.

## Consecuencias

- Antes de abrir la beta, la admin tiene que marcar en producción las cuentas
  de prueba que ya existen (ver `docs/STATUS.md`).
- Lo que ya quedó guardado en los contadores de una cuenta real por turnos de
  prueba de antes (puntualidad, turnos completados, cancelaciones) **no se
  recalcula**: esos números se guardan sumados y no hay de dónde rehacerlos.
  Las reseñas sí se corrigen solas.
- «Ver como» sigue siendo de sólo lectura para las cuentas marcadas (lo es
  para toda cuenta que no sea de las dos del panel).
- **La marca es mutable**, y no rehace lo que ya pasó: un turno ya asignado
  entre una cuenta real y una de prueba (porque una se marcó o desmarcó
  después de asignar) sigue activo al cambiar la marca. La app no lo cancela
  sola; si hace falta, la admin lo resuelve a mano desde el turno. Los
  turnos de prueba ya cerrados que no sumaron al plan tampoco suman después
  si la cuenta se desmarca.

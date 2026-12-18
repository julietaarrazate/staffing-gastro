# Carga: lo que se frenaba con miles de altas (#PRNUM)

**Pedido:** de quien retomó la revisión previa a la beta el 2026-12-18 (la sesión no dijo si
Abril o Julieta; completar): cerrar lo máximo posible antes de la beta, con todo en plan gratis.

**Qué cambió:** cuatro cosas que no se notan con pocas cuentas y sí con miles.

- **Publicar un turno, ver candidatos y buscar trabajadores ya no traen a todos los del puesto.**
  La base descarta a quien está fuera de una caja alrededor del turno y la distancia exacta se
  sigue midiendo después, igual que antes. Con 5.000 trabajadores de un puesto eran 0,6 s de CPU
  por llamada en el único proceso. `NearArea` y el parámetro `near` en
  `backend/app/modules/matching/domain/repositories.py`; la consulta en
  `matching/infrastructure/repositories.py`; lo piden `shift/application/services.py`
  (`_rank_nearby`) y `matching/application/services.py` (candidatos y mapa).
- **El límite del alta es por red y más holgado:** 30 altas cada 10 minutos (antes 5 por
  minuto: la sexta persona de un mismo wifi esperaba casi un minuto). Y todos los límites por
  IP cuentan IPv6 por bloque /64 (`core/rate_limit.py::network_key`): rotando la dirección dentro
  del bloque propio se salteaban.
- **Índice sobre `lower(email)`** (migración 0070): el alta, el ingreso, Google y recuperar la
  contraseña buscan así y recorrían la tabla entera.
- **La reconexión del chat y de los avisos en vivo lleva azar** (entre la mitad y el total de
  la espera, `frontend/lib/useWebSocket.ts`): tras un deploy todos volvían en el mismo instante.

Pruebas: `backend/tests/test_carga_del_pico.py`, `test_capacidad_del_alta.py` (el límite nuevo)
y `frontend/lib/useWebSocket.test.tsx`.

**Por qué así:**

- **La caja es un superconjunto, nunca un recorte de más.** Entra quien tiene el domicilio o la
  posición de «Disponible ahora» adentro y quien no cargó domicilio (cuenta por ciudad); cuál
  posición vale lo sigue decidiendo el código que ya lo hacía. El margen de 1 km cubre el
  desplazamiento de la distancia pública (ADR-0014). Sin coordenadas o sin radio no se recorta.
  Se descartó ordenar y limitar en SQL: el puntaje es lógica de dominio y no hay PostGIS.
- **30 altas en 10 minutos no abre un abuso nuevo:** los robots los frena Turnstile, la CPU el
  tope de hashes (ADR-0040) y los mails el tope diario (#887). El ritmo sostenido por red baja.
- **El índice no es único:** la unicidad la sigue dando el de `email`; uno único sobre
  `lower(email)` podía fallar al migrar si existieran dos cuentas que difieren en mayúsculas.
- **Rama nueva y no la de la sesión:** la del #887 quedó con historia ya mergeada y el repo no
  admite force-push.

**Queda abierto:** el mapa de trabajadores sin radio sigue trayendo a todos los disponibles
(no hay contra qué recortar). El ingreso con Google sigue validando contra el servicio de
Google en cada ingreso en vez de validar la firma localmente; va con la tanda 6.

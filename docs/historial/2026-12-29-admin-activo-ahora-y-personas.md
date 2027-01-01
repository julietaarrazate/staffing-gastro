# Administración: quién está activo ahora, y «Personas» con color por sector (#998)

**Pedido:** Abril, 2026-12-29. Quería ver desde el panel quién está activo en el
momento (dibujo 11) y que «Personas» dejara de ser «una sola cosa gris hacia abajo»,
con la terminación de «Servicios» (dibujo 13, opción A, tarjeta negra).

**Qué cambió:**

- **«Turnos en vivo»** (`frontend/app/admin/en-vivo/page.tsx`,
  `frontend/components/admin/Disponibles.tsx`) suma la vista «Personas disponibles»:
  quién tiene «Disponible ahora» prendido, sus oficios, su zona, hasta qué hora y si
  tiene la identidad verificada. Cada turno con punto dice cuántas de esas personas
  le quedan cerca (a menos de 3 km) o «Nadie cerca ahora».
- **«Personas»** (`frontend/app/admin/personas/page.tsx`,
  `frontend/components/admin/PiezasPersonas.tsx`): tarjeta negra con los totales y la
  barra por sector, filtros con su cantidad, «Para mirar» primero (cuentas activas
  con el mail sin confirmar) y, en cada fila, el oficio con su color, la zona y la
  última actividad.
- **Color por sector:** salón, cocina y barra tienen cada uno su tono (tokens al final
  de `frontend/app/globals.css`, claro y oscuro). Qué oficio va a qué sector está en
  un solo lugar: `frontend/lib/sector-del-puesto.ts`.
- **Servidor:** `GET /admin/live-shifts` trae `available_now` y, por turno,
  `nearby_available`; `GET /admin/users` trae oficio, rubro, zona, última actividad y
  `needs_attention`, con esas cuentas primero; `GET /admin/stats` suma el resumen por
  oficio (`backend/app/modules/admin/`, `worker/`, `company/`, `identity/`,
  `matching/`; la distancia pública pasó a `backend/app/core/geo.py`). Pruebas:
  `backend/tests/test_admin_disponibles_ahora.py` y `test_admin_personas_lista.py`.

**Por qué así (privacidad):** el tablero dice **qué tan lejos** está cada persona de
un turno, nunca **dónde**: usa la misma distancia aproximada que ya ve un comercio en
«Buscar personas» y no recibe coordenadas (nota del 2026-12-29 en el ADR-0062). Entran
las mismas personas que encuentra un comercio real: ni suspendidas, ni de prueba, ni la
cuenta de «Explorar sin cuenta», ni quien lo apagó. La revisión independiente lo
aprobó; sus dos notas (tres reglas sin prueba y una frase inexacta) quedaron corregidas.

**Queda abierto:** `/privacidad` dice que la posición de «Disponible ahora» se usa
«para dos cosas»; el tablero de administración es un uso más y hay que nombrarlo en la
versión legal que va al final (decisión de Abril: los textos legales, últimos). La barra
por sector cuenta sólo cuentas activas y reales, así que no suma «Trabajan».

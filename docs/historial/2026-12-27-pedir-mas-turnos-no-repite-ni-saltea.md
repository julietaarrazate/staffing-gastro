# Pedir más turnos no repite ni saltea puestos de un evento (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Es la parte del servidor del hallazgo W3 del repaso de «Quien trabaja» (lista privada).

**Qué pasaba:** los puestos de un evento se crean juntos y comparten lugar, urgencia y hora de
creación. El listado de turnos abiertos (`GET /shifts/feed`) ordenaba por esas tres cosas y nada
más: entre iguales, el orden lo decidía la base y podía cambiar de un pedido al siguiente. Al
pedir la página siguiente (`offset`), se repetían puestos de la anterior y se salteaban otros.
Hoy ninguna pantalla pide la segunda página, así que nadie lo vio; es la condición para sumar
«Ver más» en «Buscar turnos», que con dos eventos de 25 puestos ya no muestra todo.

**Qué cambió:** `backend/app/modules/shift/infrastructure/repositories.py`: el `id` desempata en
los tres órdenes del listado (`list_open` con y sin ubicación, y `list_open_unpaged`, sobre el
que «Cerca tuyo» corta la página después de medir).

**Queda abierto:** «Buscar turnos» sigue mostrando como mucho 50 y diciendo «Todos los turnos
abiertos». El «Ver más» va con el rediseño de Buscar con un evento, que espera el ok del dibujo.

**Pruebas:** `backend/tests/test_buscar_pagina_sin_repetir.py` (nuevo, tres casos: Buscar con
ubicación, Buscar sin zona en el perfil y el Inicio). Las tres fallaban con el código de antes.

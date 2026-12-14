# Una admin con los Términos pendientes no podía aceptarlos (#855)

**Pedido:** Abril, 2026-12-14: «intenté entrar como administradora y acepto
los términos pero sale error y no me deja usarlo». Pidió además una revisión
completa del producto.

**Qué cambió:**

- **«Acepto» anda también para la admin.** `POST /auth/terms/accept` pasa a
  una puerta propia, `get_current_user_to_accept_terms`
  (`backend/app/modules/identity/api/dependencies.py`): pide la sesión y la
  verificación en dos pasos, y no aplica el freno de los Términos a ningún
  rol.
- **Pruebas** (`backend/tests/test_freno_terminos_excepciones.py`): una
  nueva reproduce el caso (admin con los Términos viejos: todo frenado,
  acepta, `/auth/me` deja de pedirlo y el panel abre). La lista que falla
  cerrada cambia de lugar la ruta: «aceptar» sale de las excepciones de
  `get_current_user_allow_pending_terms` y entra en las que llegan a la
  sesión sin freno, junto a `/auth/me`. Otra prueba nueva exige que esa
  puerta la use sólo «aceptar».

**Por qué así:**

- **La causa:** desde el freno del servidor (ADR-0035, punto 6; #823),
  «aceptar» compartía dependencia con soporte y el plan
  (`get_current_user_allow_pending_terms`). Esa dependencia le deja el freno
  puesto a la admin, a propósito, para que no atienda tickets ajenos sin
  haber aceptado. El efecto no buscado: a la admin también le frenaba su
  propio «Acepto» (403 `terms_acceptance_required`) y quedaba encerrada en
  el cartel. Las pruebas de «aceptar» cubrían trabajador y comercio, no
  admin.
- **No viene de las pantallas nuevas** (#852, #853): es del servidor y
  estaba desde antes; apareció cuando una admin entró con una versión de
  los Términos anterior a la vigente.
- **Puerta aparte y no un «si es aceptar» en la compartida:** la compartida
  sigue frenando a la admin en soporte, sin casos especiales, y la lista de
  rutas sin freno sigue siendo explícita y con prueba.

**Queda abierto:**

- La revisión completa que pidió Abril (ensayo de punta a punta contra un
  servidor de verdad, los tres roles) sigue aparte.

# La sesión en cookies, parte 1: el servidor acepta lo viejo y lo nuevo (#798)

**Pedido:** la «sesión propia de seguridad» que Julieta había pedido para
antes de abrir la beta (tablero, 2026-12-03). Plan aprobado el 2026-12-08.

**Qué cambió:** para quien usa la app, nada todavía: es el primero de tres
PRs ([ADR-0035](../adr/ADR-0035-sesion-en-cookies.md), «Cómo se publica») y
la app publicada sigue funcionando igual. Del lado del servidor:

- El access token se emite también como cookie `HttpOnly` (`staffya_access`),
  junto a la de renovación, y las dos pasan a `SameSite=Lax`
  (`backend/app/modules/identity/api/session_cookies.py`).
- La puerta de todo pedido autenticado acepta el token de `Authorization`
  (como hasta hoy) o la cookie. La cookie sola no alcanza: el pedido tiene
  que traer la marca de la app (`X-Oido-App`) y un origen permitido
  (`identity/api/dependencies.py::get_authenticated_session`,
  `app/core/origin.py`).
- Si el pedido dice de qué cuenta cree ser (`X-Oido-Cuenta`) y no es la de la
  cookie, 409 `session_account_mismatch`.
- `POST /auth/ws-ticket`: pase de un solo uso (30 segundos) para abrir el
  chat y los avisos en vivo con `?ticket=`. El handshake rechaza un origen
  ajeno. `?token=` sigue andando (`core/security.py::create_ws_ticket`,
  `IdentityService.issue_ws_ticket` y `resolve_ws_ticket`,
  `identity/infrastructure/used_ticket_registry.py`). Los registros de
  uvicorn tapan también `?ticket=` (`core/observability.py`).
- El freno de términos del servidor queda **construido y apagado**
  (`FRENO_TERMINOS_ENABLED`, por defecto `false`): prendido, quien no aceptó
  los términos vigentes recibe 403 `terms_acceptance_required` en todo menos
  `/auth/me`, aceptar y salir (`IdentityService.terms_pending`,
  `get_current_user`). Apagado, frena sólo el cartel, como hasta ahora.
- Las cuentas de prueba del panel no tienen términos que aceptar, como las
  invitadas: `TEST_ACCOUNTS` y `TEST_ACCOUNT_EMAILS` pasaron de
  `admin/application/services.py` a `identity/application/services.py` (admin
  las importa de ahí).
- `/auth/logout` borra las dos cookies también cuando la de renovación ya no
  vale. Sentry tapa `ticket` igual que `token`.
- Se quitó `get_current_user_allow_pending_2fa`, que ninguna ruta usaba y
  salteaba los frenos.
- Tests: `backend/tests/test_sesion_en_cookies.py`.

**Revisión:** otro agente intentó romperlo antes del push. No encontró forma
de falsificar un pedido ni de reusar un pase. Encontró que «Ver como» de las
cuentas de prueba quedaba trabado por el freno de términos (lo mostraba
`test_admin.py::test_ver_como_una_cuenta_de_prueba_si_puede_operar`), que
salir con una cookie de renovación inválida no borraba la de acceso, y que el
pase no se tapaba en Sentry. Los tres están arreglados acá.

**Ensayo general:** la app de hoy contra este servidor, 189 pasos bien y 7
en rojo. Los mismos pasos fallan contra el servidor de `main`: el guion
espera textos y pantallas que cambiaron después de #761 (queda anotado en el
tablero). Ningún ingreso, chat ni «Ver como» falló, y el servidor no devolvió
ningún 401 ni 403 fuera de los que el guion busca.

El ensayo no ejercita el freno de términos del servidor (su guion «cambia
los términos» editando la constancia de una cuenta recién creada, que el
servidor ya recuerda como aceptada), así que se probó aparte, reiniciando el
servidor: la persona con términos pendientes ve el cartel y puede aceptar,
pero la pantalla de atrás queda en «No pudimos cargar» hasta que toca
«Reintentar» o navega. Por eso el freno sale apagado (Julieta,
2026-12-09) y se prende en el PR 3, con la app nueva ya publicada.

**El guion del ensayo, al día (2026-12-09):** lo hizo otro agente, sin
tocar la app. Los siete pasos eran guion viejo, ninguno una falla de la app:
el mail «Te eligieron» (el «Te aceptaron» sólo sale en el carril urgente,
apagado), «Más adelante» en Mis turnos, la ficha de Candidatos (a quien no
verificó ya no se le ofrece «Elegir a…»: ahora se verifica eso), las tarjetas
del panel en la compu, el tope de avisos (20 desde el 2026-11-28) y la
página pública del turno (pasa a lista cerrada de campos, más estricta). Los
pasos de la IA caída fallaban a veces porque Publicar turno restaura el
borrador después de montarse y pisaba lo que el guion acababa de escribir.
Corrida completa: 239 bien, 0 en rojo, 2 sin cubrir.

**Por qué así:** está en el ADR. Lo que importa para este PR: tenía que poder
publicarse sin tocar la app, así que no retira nada.

**Queda abierto:** los otros dos PRs (la app, y el cierre del servidor). Para
decidir antes de prender el freno: si quien no aceptó los términos nuevos
tiene que poder darse de baja, arrepentirse o escribir a soporte (el cartel
no lo ofrece; está en el ADR). La
dirección `oido-frontend.julietaarrazate.workers.dev` sigue en
`CORS_ORIGINS` (`render.yaml`) pero desde ahí ya no se puede ingresar: falta
decidir si se saca de la lista.

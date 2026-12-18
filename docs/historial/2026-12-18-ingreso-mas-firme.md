# Ingreso y recuperación más firmes

**Pedido:** de quien retomó la revisión previa a la beta el 2026-12-18 (la sesión no dijo si
Abril o Julieta; completar): cerrar lo máximo posible antes de la beta, con todo en plan gratis.
Es la tanda 6 de esa revisión.

**Qué cambió:**

- **El tope de intentos por cuenta ahora frena de verdad.** Con 20 contraseñas erradas en 15
  minutos, el ingreso de ese email responde «demasiados intentos» también a la contraseña
  correcta. Antes la correcta entraba igual, así que quien adivinaba seguía teniendo su
  respuesta. **«Olvidé mi contraseña» destraba la cuenta** en el acto.
  `identity/api/routes.py::login` y `reset_password`; `core/rate_limit.py` (`forget`, `hint`).
- **«Olvidé mi contraseña» y «Reenviar verificación» ya no tardan distinto según exista o no la
  cuenta:** el mail sale después de responder
  (`notification/infrastructure/background_email_sender.py`).
- **Nadie se registra con el dominio de las cuentas invitadas y de prueba** (`oido.beta`), ni
  con email ni con Google. Quien lo hacía antes de que la admin creara «la cuenta de prueba» se
  quedaba con ella.
- **Dos altas a la vez con Google, o dos primeras entradas de invitado, ya no dan un error
  interno:** la segunda entra a la cuenta que creó la primera.
- **Verificación en dos pasos:** los códigos errados al cambiar de celular, confirmar o
  regenerar los códigos de recuperación tienen tope por cuenta (10 en 15 minutos), no sólo por
  IP.
- **El ingreso con Google ya no depende de una llamada a Google por cada persona:** el token se
  valida acá con las claves públicas de Google en memoria. El servicio anterior (`tokeninfo`),
  que Google documenta como de depuración, queda de respaldo.
  `identity/infrastructure/google_token_verifier.py` (`GoogleLocalVerifier`).

Pruebas: `backend/tests/test_ingreso_mas_firme.py` y el caso del tope en `test_identity.py`.

**Por qué así:**

- **Se revierte a propósito la decisión del 2026-10-21** (que la contraseña correcta entrara
  siempre, para que nadie le trabara el ingreso a otro). El costo es que alguien puede trabar
  el ingreso de otra persona mientras insista; la salida es el mail de recuperación, y quien ya
  tiene la sesión abierta no se entera. Las admins además tienen los dos pasos.
- **Los topes son en memoria** (un solo proceso): un reinicio los pone en cero. Alcanza para
  frenar un ataque sostenido y no suma consultas a la base en cada ingreso.
- **El alta con email sigue diciendo «ya registrado»** (409): es una decisión de producto, y
  pide Turnstile.
- **Sin paquetes nuevos** para Google: `pyjwt` y `cryptography` ya estaban.

**Queda afuera:** exigir el email confirmado para operar (decisión de producto) y la regla de
contraseña (hoy 8 caracteres).

**Revisión de otro agente:** encontró que, en el choque de dos altas, Google entraba a la
cuenta ganadora sin reclamarla si era un alta con contraseña y email sin confirmar; ahora ese
caso pasa por el mismo camino que cualquier cuenta existente (`_enter_existing_with_google`) y
tiene su prueba. También sumó el mismo arreglo de doble alta a las cuentas de prueba de
«Ver como» (`admin/application/services.py::get_or_create_test_accounts`).

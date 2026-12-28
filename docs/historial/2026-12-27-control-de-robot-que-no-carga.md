# Si el control de robot no carga, la pantalla lo dice y deja reintentar (#982)

**Pedido:** Abril (2026-12-27): seguir la auditoría antes de la beta y arreglar hoy lo que se
pueda. Lo encontró el repaso de Acceso de ese día (hallazgo X6 de la lista privada).

**Qué pasaba:** «Ingresar», «Crear cuenta», «Enviar enlace» y «Reenviar enlace» esperan el
control de robot (Cloudflare Turnstile) para prenderse. Si el control no cargaba (el navegador
de adentro de Instagram, una red con filtro, un bloqueador), el botón quedaba apagado para
siempre con «Esperá a que termine el control de seguridad, arriba», y arriba no había nada.

**Qué cambió:**

- `frontend/components/TurnstileWidget.tsx`: cuando el control no carga, da error o el navegador
  no lo soporta, muestra en su lugar un aviso («No pudimos cargar el control de seguridad. Si
  sigue sin andar, abrí oido.com.ar en Chrome o Safari») con el botón **«Reintentar»**. Reintentar
  baja el control de nuevo, o lo reinicia si ya había bajado. Si el control se resuelve solo
  (Turnstile reintenta por su cuenta), el aviso se va.
- `frontend/lib/turnstile.ts`: la carga del control tiene un tope de 20 segundos
  (`ESPERA_CARGA_MS`). Una red que se queda colgada no avisa que falló, y sin el tope la espera
  no terminaba nunca ni se podía reintentar. Si el control llega después de ese tope (una red
  muy lenta), se dibuja solo y el aviso se va: no hace falta tocar nada.
- Al tocar «Reintentar», mientras baja dice «Probando de nuevo…».
- El texto debajo del botón apagado pasa a «Falta el control de seguridad, arriba»
  (`FALTA_CONTROL`), que vale mientras el control trabaja y también si falló. Lo usan
  `/login`, `/register`, `/recuperar` y `/verificar-email`.

**Pruebas:** `frontend/components/TurnstileWidget.test.tsx` (nueva) y el caso de
`cargarTurnstile` en `frontend/lib/turnstile.test.ts` fallaban con el código de antes. Las
pruebas de pantalla corren sin clave del control, así que el aviso se miró aparte: una
compilación con la clave de prueba pública de Cloudflare y el pedido al control cortado, en
`/login`, `/register` y `/recuperar`, en claro y oscuro.

**Queda abierto:**

- Cuánta gente lo sufre no se sabe: va con el ensayo en teléfonos (abrir el enlace desde
  Instagram y desde WhatsApp).
- El aviso no ofrece copiar la dirección para pegarla en otro navegador; hoy la nombra.

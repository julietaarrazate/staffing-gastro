# Endurecimiento del backend antes de la beta

**Pedido:** de quien lleva la revisión previa a la beta el 2026-12-18 (la sesión no dijo si
Abril o Julieta; completar): «tener mucho cuidado para que no metan nada malintencionado»,
todo dentro del plan gratis.

**Qué cambió** (solo backend):

- **Subidas, topes más bajos** (aprobados por la dueña). CV y constancia: 2 firmas por hora y 4
  por día por cuenta. Fotos (perfil, logo y portada, que comparten contador): 3 por hora y 8 por
  día. La identidad (DNI y selfie) tiene su propio contador: 9 por hora y 18 por día.
- **Fotos, logo y portada solo archivos que subió la app a nuestra cuenta de Cloudinary.** Un
  valor NUEVO tiene que tener exactamente la forma de la dirección que devuelve Cloudinary:
  `https://res.cloudinary.com/<nuestra nube>/image/upload/[v<número>/]oido/(perfiles|portadas)/<nombre>.<jpg|jpeg|png|webp|heic|heif>`,
  sin ninguna transformación en el medio y sin `..`, `%`, `?`, `#`, `\`, `//` ni espacios. El
  frontend guarda la dirección tal cual la devuelve la subida (las transformaciones de tamaño se
  agregan recién al mostrarla), así que no hizo falta admitir ninguna. La regla se aplica al
  cambiar el valor, no al reenviar el que ya estaba guardado: un perfil con una foto anterior
  sigue guardando lo demás (disponibilidad, bio). Sacar la imagen (null) siempre pasa. El schema
  sólo pide `https` (como antes) y la regla fuerte está en los casos de uso de perfil de
  trabajador y de comercio; un valor que no pasa da 422. El link del CV pegado a mano (Drive,
  LinkedIn) sigue aceptando cualquier `https`. Sin nube configurada (desarrollo, pruebas) rige
  solo `https`; en producción eso deja un `CRITICAL` al arrancar.
- **Imágenes de demostración fuera:** el seed ya no pone fotos de pravatar.cc ni loremflickr.com
  (la app muestra el avatar con iniciales), y en cada arranque las cuentas que maneja el seed
  (invitado, prueba y demo) que todavía las tengan quedan con foto, logo y portada en null.
- **WebSocket.** Tamaño máximo de mensaje de 64 KiB (`--ws-max-size` en el arranque del
  `Dockerfile`); un mensaje binario cierra la conexión con código de política en vez de romper el
  manejador; se mantiene el máximo de 8 conexiones de chat por hilo y se suma uno de 12 por persona, en
  todos sus turnos.
- **Límite por red** en `/auth/verify-email` (20 cada 10 minutos) y `/auth/reset-password` (10
  cada 10 minutos); ambas las llama el navegador. La ficha pública de un turno queda sin límite a
  propósito: la pide el servidor de Next, con una sola IP para todas las visitas.
- **Asistente:** tope diario por cuenta de 10 consultas (antes 60, más que el tope global de
  Gemini) y 5 cada 10 minutos, para que una cuenta no gaste el cupo de todos.
- **Alta más liviana:** el costo de bcrypt pasa de 12 a 10 para contraseñas nuevas
  (`BCRYPT_ROUNDS`, mínimo 10). Los hashes de costo 12 ya guardados siguen verificando y, al ingresar con la contraseña
  correcta, se reescriben con el costo nuevo (sólo si el hash guardado no cambió mientras tanto). El
  [ADR-0040](../adr/ADR-0040-alta-con-sesion-y-tope-de-hashes.md) deja el costo «afuera» del
  alcance pero no lo fija como decisión; las cifras de capacidad que cita se midieron con 12. El
  tamaño del pool de conexiones no se tocó; solo se corrigió un comentario que hablaba del
  endpoint `-pooler`.
- **Quitar el rol de admin:** `POST /admin/users/{id}/demote` con motivo obligatorio y el rol
  destino (`worker` o `employer`, porque el rol anterior no se guarda). Queda en el registro de
  acciones (`quitar_admin`) con el mismo criterio estricto que «promover». No se puede aplicar a
  una misma, a una cuenta de `ADMIN_EMAILS` (409: el arranque la volvería a promover) ni dejando
  al sistema sin otra admin activa: la comprobación y el cambio van juntos, con las filas de las
  admins bloqueadas, para que dos admins que se degradan entre sí a la vez no dejen al sistema
  sin ninguna. Revoca las sesiones de la cuenta.
- **Turnos:** el pago tiene que ser de al menos $1 y la moneda, `ARS` (turno suelto y evento); el
  frontend también pide mínimo 1.
- **Configuración:** un `DATABASE_URL` remoto con `ENVIRONMENT` distinto de `production` deja un
  `CRITICAL` en el registro al arrancar. No corta el arranque para no romper los entornos de
  preview ni a quien prueba contra una base de desarrollo en Neon.
- **Contacto de las notificaciones push** (VAPID): por defecto `hola@oido.com.ar`.
- **Una postulación retirada ya no da acceso al link del CV** del trabajador.

**Cómo se probó:** `tests/test_endurecimiento_previo_beta.py` (nuevo), más los de topes de firmas,
URLs, `ws_manager`, CV privado y hash de contraseñas, actualizados. La renovación de sesión con
dos pedidos casi simultáneos con el mismo token ya estaba cubierta
(`tests/test_renovacion_de_sesion.py`): la segunda entra por la ventana de gracia y no cierra las
demás sesiones.

**Queda abierto:**

- La ficha pública del comercio (`GET /companies/{id}`) sigue devolviendo el nombre del titular
  porque `frontend/app/companies/[id]/page.tsx` lo muestra («A cargo de…»); decidir si se saca de
  los dos lados.
- Un comercio que sube logo y portada y reintenta cada una en la primera hora usa 4 firmas de
  foto, y el tope es 3 por hora.

## Segunda revisión (otro agente)

Aprobó con ajustes; aplicados: sin `CLOUDINARY_CLOUD_NAME` en producción la
regla de imágenes rechaza (antes dejaba pasar cualquier `https`), y un rechazo
de conexión de chat ya no deja una entrada vacía en memoria. Queda aceptado y
sin cubrir: quitarle el rol a una admin mientras otra suspende a la única
admin activa restante puede dejar cero admins activas (se recupera con
`ADMIN_EMAILS`).

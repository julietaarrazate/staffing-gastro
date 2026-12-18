# Endurecimiento del backend antes de la beta

**Pedido:** de quien lleva la revisión previa a la beta el 2026-12-18 (la sesión no dijo si
Abril o Julieta; completar): «tener mucho cuidado para que no metan nada malintencionado»,
todo dentro del plan gratis.

**Qué cambió** (solo backend):

- **Subidas, topes más bajos.** CV y constancia: 3 firmas por hora y 6 por día por cuenta. Fotos
  (perfil, logo y portada): 6 por hora y 15 por día. La identidad (DNI y selfie) tiene su propio
  contador: 9 por hora y 18 por día.
- **Fotos, logo y portada solo de nuestra cuenta de Cloudinary.** Al guardar, la dirección tiene
  que ser `https://res.cloudinary.com/<nuestra nube>/…` (host exacto, sin usuario ni puerto). El
  link del CV pegado a mano (Drive, LinkedIn) sigue aceptando cualquier `https`, como antes. Solo
  se valida al escribir; lo ya guardado no se toca. Sin nube configurada (desarrollo, pruebas)
  rige solo `https`.
- **WebSocket.** Tamaño máximo de mensaje de 64 KiB (`--ws-max-size` en el arranque del
  `Dockerfile`); un mensaje binario cierra la conexión con código de política en vez de romper el
  manejador; el máximo de 8 conexiones de chat ahora cuenta también por persona, en todos sus
  turnos.
- **Límite por red** en la ficha pública de un turno (60 por minuto), `/auth/verify-email` (20
  cada 10 minutos) y `/auth/reset-password` (10 cada 10 minutos).
- **Asistente:** tope diario por cuenta de 10 consultas (antes 60, más que el tope global de
  Gemini) y 5 cada 10 minutos, para que una cuenta no gaste el cupo de todos.
- **Alta más liviana:** el costo de bcrypt pasa de 12 a 10 para contraseñas nuevas
  (`BCRYPT_ROUNDS`, mínimo 10). Los hashes de costo 12 ya guardados siguen verificando. El
  [ADR-0040](../adr/ADR-0040-alta-con-sesion-y-tope-de-hashes.md) deja el costo «afuera» del
  alcance pero no lo fija como decisión; las cifras de capacidad que cita se midieron con 12. El
  tamaño del pool de conexiones no se tocó; solo se corrigió un comentario que hablaba del
  endpoint `-pooler`.
- **Quitar el rol de admin:** `POST /admin/users/{id}/demote` con motivo obligatorio y el rol
  destino (`worker` o `employer`, porque el rol anterior no se guarda). Queda en el registro de
  acciones (`quitar_admin`) con el mismo criterio estricto que «promover». No se puede aplicar a
  una misma, a una cuenta de `ADMIN_EMAILS` (409: el arranque la volvería a promover) ni dejando
  al sistema sin otra admin activa. Revoca las sesiones de la cuenta.
- **Turnos:** el pago tiene que ser de al menos $1 y la moneda, `ARS` (turno suelto y evento).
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

- El frontend no sabe mostrar la acción `quitar_admin` en `app/admin/registro/page.tsx` (agregar
  su texto) ni tiene botón para degradar.
- La ficha pública del comercio (`GET /companies/{id}`) sigue devolviendo el nombre del titular
  porque `frontend/app/companies/[id]/page.tsx` lo muestra («A cargo de…»); decidir si se saca de
  los dos lados.
- Una persona que ya tenía guardada una foto que no es de nuestra nube la verá rechazada si el
  formulario la reenvía al editar el perfil; hoy no hay datos reales de ese tipo.

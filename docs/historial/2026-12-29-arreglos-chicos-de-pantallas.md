# Arreglos chicos de pantallas: mail, reseña, admin, asistente y cierre de sesión (#998)

**Pedido:** Abril, 2026-12-29, siguiendo la auditoría antes de la beta.

**Qué cambió (antes → después):**

- **Confirmar el mail.** Había dos botones que llevaban al mismo lugar → queda
  uno (`frontend/app/verificar-email/page.tsx`).
- **«¿Llegó a horario?»** Si se cortaba la conexión al contestar y se recargaba,
  la pregunta no volvía → con la calificación ya enviada se puede contestar
  mientras el turno la siga pidiendo (`frontend/components/ReviewBox.tsx`).
- **Administración.** Al pie podía asomar otro color → `body` usa el de la
  página, en todos los anchos, también en la compu (`frontend/app/globals.css`).
- **Soporte, «Sugerir».** Pisaba lo escrito → la sugerencia va debajo; si no
  entra, avisa y no toca nada (`frontend/app/support/[id]/page.tsx`).
- **Asistente y versión nueva.** La recarga podía caer justo al abrir el
  formulario y perder lo pedido → ahí no se recarga, queda para la pantalla
  siguiente (`frontend/components/ActualizadorVersion.tsx`).
- **Cargar un vencimiento (Administración).** Reintentar tras un corte podía
  cargarlo dos veces → antes de repetir se mira la lista y, si ya está, se le
  pone lo último escrito. Sólo cuenta como repetición el mismo borrador o
  exactamente lo mismo; otro con igual nombre y fecha se carga aparte
  (`frontend/app/admin/servicios/page.tsx`).
- **Cerrar sesión sin conexión.** El servidor no se enteraba → la salida queda
  pendiente y se manda cuando vuelve la señal; si antes se vuelve a ingresar, se
  descarta (`frontend/lib/auth-context.tsx`).

**Queda abierto:**

- Después de confirmar el mail no se vuelve al turno que la persona miraba: el
  enlace del correo sólo trae la clave y la app no guarda a dónde volver.
- El aviso «El comercio marcó tu llegada» sigue diciendo «Si marcás tu llegada
  vos al entrar, queda registrada tu hora», y ya no se puede: el texto sale del
  servidor (`backend/app/modules/shift/application/services.py`,
  `company_check_in`). Por eso no se tocó acá.
- Cerrar sesión: si el reintento sale justo cuando otra pestaña está
  ingresando, su respuesta puede borrar las cookies nuevas. Se aceptó en la
  revisión: el daño es volver a ingresar.
- El servidor no reconoce un alta de vencimiento repetida (sin
  `Idempotency-Key`): la guarda de la pantalla se pierde si se recarga.

## Biblioteca actualizada para destrabar «Security» (2027-01-01)

**Pedido:** Abril (tanda junta; «lo que sea mejor para el sistema»).

El 1/1 salió un aviso de severidad alta para `js-yaml` 4.x anterior a la 4.3.3
(GHSA-2xrw-5p2q-h55j, consumo de recursos sin tope). El control de bibliotecas
de «Security» empezó a fallar en este PR y fallaría en cualquier otro: no lo
trajo ningún cambio de acá. Se subió el `override` de `frontend/package.json`
a `^4.3.3` y la entrada del `package-lock.json` (sólo esa: versión, dirección
y huella, la misma que publica el registro).

`js-yaml` sólo la usa la revisión de estilo (ESLint): no entra en lo que se
publica. Comprobado en la sesión: `npm ci`, la revisión de estilo y el mismo
script que corre GitHub (`.github/scripts/npm-audit.mjs`), que vuelve a dar
«sin avisos de severidad alta o crítica».

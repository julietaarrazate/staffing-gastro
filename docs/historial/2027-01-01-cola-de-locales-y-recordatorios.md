# La cola de locales no deja validar sin constancia, y recordatorios de verificación

**Pedido:** Abril (2027-01-01: «Sí, programá la cola y los recordatorios así»).

**Qué cambió:**

- **No se valida el local de un negocio sin verificar** (el servidor contesta 409). Rechazar
  sí se puede.
- **«Para validar»** muestra los listos; los demás van en la fila «Esperan la constancia», sin
  «Validar». El número del menú cuenta sólo los listos.
- **«Tus locales»** dice «Falta subir tu constancia» (con enlace) o «Estamos revisando tu
  constancia».
- **Recordatorios:** el comercio sin constancia recibe aviso y mail a los 3 y a los 7 días,
  dentro del tope diario (el mail, apagado por ahora). La ficha de quien trabaja sin identidad verificada tiene
  «Recordarle», como mucho una vez cada 3 días.

Técnico: `company/application/locations.py`; `verification/domain/reminders.py`,
`application/reminders.py`, `infrastructure/reminder_queue.py` y `business_reminder_job.py`;
migración `0094` (dos columnas en `users`); tipo de aviso `verification_reminder`. Pruebas:
`tests/test_locales_validados.py`, `tests/test_recordatorios_de_verificacion.py`,
`e2e/locales-admin.spec.ts`, `e2e/recordatorios-verificacion.spec.ts`.

**Por qué así:** [ADR-0063](../adr/ADR-0063-locales-validados.md) (actualización) y
[ADR-0065](../adr/ADR-0065-recordatorios-de-verificacion.md). Se descartó un mail a todas las
personas sin DNI, esconder de la cola a los que esperan y dejarlo a la memoria de quien revisa.

**Queda abierto:**

- Los mails de recordatorio entran **apagados** (`VERIFICATION_REMINDER_EMAILS_ENABLED`):
  se prenden cuando `/privacidad` los nombre.
- Con la cuenta de quien trabaja suspendida no se le puede recordar.
- Cuando entre el cambio del Panel: la fila «Esperan la constancia» está armada a mano en
  `frontend/app/admin/locales/page.tsx` y hay que pasarla a `components/ui/FilaQueSeAbre`,
  que llega con ese cambio.

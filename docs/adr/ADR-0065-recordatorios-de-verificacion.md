# ADR-0065 — Recordatorios de verificación: al comercio sin constancia solo, a la persona sin DNI a mano

**Estado:** aceptado · **Fecha:** 2027-01-01 · **Pedido:** Abril («Sí, programá la cola y los
recordatorios así»).

Completa [ADR-0063](./ADR-0063-locales-validados.md) (un local no se valida sin constancia) y
usa el tope de mails del [ADR-0030](./ADR-0030-cupo-gratis-y-topes-de-gasto.md).

## Contexto

Con la regla de ADR-0063, un comercio que no sube su constancia queda con sus locales en
revisión y no se entera de por qué salvo que entre a mirar. Quien trabaja, en cambio, ya
recibe el pedido de verificar su identidad al postularse.

## Decisión

4. **Comercio sin constancia: dos recordatorios automáticos**, a los 3 y a los 7 días, al
   comercio con el perfil creado y sin negocio verificado ni constancia en revisión (nunca la
   mandó, se la rechazaron o venció). Cada uno es un aviso en
   la app y un mail; entre uno y otro pasan al menos 4 días. Salen en la pasada diaria de las
   9:00, después de las confirmaciones de cuenta.
   Si administración rechazó la constancia hace menos de 3 días no sale ninguno: el aviso
   del rechazo ya le dijo qué hacer.
5. **Persona sin identidad verificada: «Recordarle» a mano**, desde su ficha en
   administración, como mucho una vez cada 3 días. Aviso en la app y mail.
   Queda en el registro de administración (quién y a quién).
6. **No hay recordatorio automático de DNI:** la app ya lo pide al postularse.

**Los mails nacen apagados** (`VERIFICATION_REMINDER_EMAILS_ENABLED`): los mails se prenden
cuando `/privacidad` los nombre. Apagado, los dos recordatorios dejan sólo el aviso en la app
y cuentan como hechos (un comercio que ya recibió los suyos no recibe después el mail).

Prendidos, los mails usan la prioridad más baja del tope diario y nunca lo pasan. Sin cupo, o sin el mail
confirmado, queda el aviso en la app. En cada pasada, los recordatorios a comercios se llevan
como mucho lo que dejaron libre las confirmaciones.

## Lo que se descartó

- **Un mail masivo a todas las personas sin DNI:** se come el cupo gratis y le escribe a gente
  que todavía no quiere postularse.
- **Esconder de la cola a los que esperan** o **dejarlo a la memoria de quien revisa.**

## Consecuencias

- Dos columnas nuevas en `users` (migración `0094`) para no repetir.
- Un comercio puede recibir como mucho dos recordatorios automáticos.
- El texto de `/privacidad` enumera para qué se mandan mails y no nombra estos recordatorios:
  por eso el interruptor está apagado. El texto lo deciden Abril y Julieta, con el resto de lo
  legal.

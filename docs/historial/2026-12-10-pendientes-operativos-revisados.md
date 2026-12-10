# Pendientes operativos de la beta: lo que se miró el 10/12

**Pedido:** Julieta fue haciendo con Claude in Chrome los pedidos de sólo
lectura de la lista operativa y pidió que lo resuelto quede anotado, para que
no siga figurando como pendiente.

**Qué cambió:** sólo documentación, en
[`planning/BETA_TABLERO.md`](../planning/BETA_TABLERO.md) («El día que abre»)
y en [`STATUS.md`](../STATUS.md).

- **Sentry:** el error viejo `STAFFYA-BACKEND-7` ya no existe (comprobado
  desde la sesión con el conector de Sentry) y no hay ninguno con
  `generativelanguage`. Queda cerrado ese medio ítem; la rotación de la clave
  de Gemini sigue abierta.
- **Copia diaria:** 7 corridas en verde desde el 1/12, la última el 9/12; sin
  corrida el 7/12. Sigue abierto el ensayo de restauración con esa copia.
- **Restauración en Neon: ensayada.** Rama nueva a un punto de 3 horas
  antes; los conteos de `users` y `shifts` coinciden con la principal
  (comparado desde la sesión con el conector de Neon). Queda cerrado.
- **Alertas de Dependabot: activadas.** Ya listan 4 alertas, todas en
  `marketing/remotion` (no se despliega); la app no está afectada.
- **TLS mínimo 1.2** en Cloudflare para `oido.com.ar`.
- **Search Console:** la cuenta personal quedó como segunda propietaria.
- **Perfil de empresa en Google:** horario «Abierto las 24 horas» cargado.
- **AAIP:** requisitos de los dos trámites anotados en el tablero.
- **Dominio de la API en Render:** sigue «Waiting for DNS»; `/health`
  responde 200 por `api.oido.com.ar` (comprobado desde la sesión).

**Por qué así:** la copia diaria, la AAIP y el estado de Render salen del
informe de Claude in Chrome que pasó Julieta; lo de Sentry y el `/health` se
comprobó además desde la sesión. Nada se marca como hecho si falta un paso.

**Queda abierto:** rotar la clave de Gemini, ensayar una restauración con
la copia diaria (distinta del ensayo en Neon), verificar el perfil de empresa en Google (lo hace Julieta desde el
celular), cerrar las 4 alertas de `marketing/remotion`, Render Starter el 20/12 y vaciar `GUEST_ACCESS_PIN` el día que abre.

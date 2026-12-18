# Avisos de cupo: un mail a la admin antes de que un servicio llegue a su tope

**Pedido:** de quien lleva la revisión previa a la beta el 2026-12-18 (la sesión no dijo si
Abril o Julieta; completar): «todo tiene que tener una alerta cuando esté llegando al tope,
para no generar extras y ver recién ahí si se sube de plan». Ese día también confirmó que
Cloudflare ya es pago (unos USD 5 por mes) y que Render pasa a Starter el 2026-12-31.

**Qué cambió:** hasta hoy sólo los mails avisaban antes del tope. Ahora un chequeo del
planificador (`backend/app/modules/notification/infrastructure/quota_watch.py`) mira el uso
de Gemini, Cloudinary y Neon y le manda un mail a la admin (`ADMIN_EMAILS`) al pasar el 80 %
y otro al pasar el 95 %, una sola vez por servicio y por período (el día para Gemini, el mes
para los demás). La marca de «ya avisé» vive en `daily_notices`, así que un reinicio del
backend no repite el mail. Si varios servicios cruzan a la vez, van en un mismo mail.

- **Gemini:** llamadas de hoy contra el tope propio de cada función. Se mira en cada pasada
  del planificador, y Gemini lo despierta al cruzar el umbral.
- **Cloudinary:** porcentaje de créditos del mes, de su API de uso, con las credenciales que
  el backend ya tenía.
- **Neon, espacio:** tamaño de la base contra 1 GB.
- **Neon, cómputo:** horas del mes, de la API de Neon. Necesita `NEON_API_KEY` en Render.

Cloudinary y Neon se miran cada 6 horas, que es el latido del planificador: no se agregan
despertares de la base. El mail diario de la cola de identidad suma una línea con el último
uso leído. Un servicio que no contesta no frena a los otros ni al planificador.

El ADR-0030 suma la regla y la tabla de quién avisa por cada servicio, y su fila de
Cloudflare pasa de «a verificar» a pago.

**Cómo se probó:** `tests/test_avisos_de_cupo.py` (umbrales, un solo aviso por período,
reinicio, período siguiente, varios servicios en un mail, lector que falla, frecuencia,
lectores de Gemini, Cloudinary y Neon con respuestas simuladas).

**Queda abierto:**

- **Sin probar contra los servicios reales.** Las respuestas de Cloudinary y de Neon están
  simuladas en las pruebas; el formato de la de Neon se cotejó ese día con los datos del
  proyecto. Si el formato de Cloudinary difiere, el chequeo deja `cupos.cloudinary.sin_dato`
  en el registro y no avisa.
- **Lo que se configura a mano** (`docs/reference/PENDIENTE_OPERATIVO.md` → «Avisos de cupo»):
  la clave de Neon en Render y las alertas de Cloudflare, GitHub Actions y Sentry.
- **Gemini cuenta en memoria:** tras un reinicio del backend la cuenta del día arranca de
  cero y el aviso puede llegar tarde o no llegar.
- **Cloudinary** se cuenta por mes calendario; si su ciclo arranca otro día, un segundo cruce
  dentro del mismo mes no avisa. Neon usa el período que informa su API.
- **Render** no tiene aviso: en Free se mira a mano hasta el 2026-12-31.
- El tope de 100 horas de cómputo de Neon es el del plan gratis según lo que se sabía ese
  día; confirmarlo en el panel y ajustar `NEON_COMPUTE_LIMIT_CU_HOURS` si es otro.

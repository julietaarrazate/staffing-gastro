# Las redes de Oído en los datos que leen Google y los asistentes

**Pedido:** Julieta, 2026-12-13: Oído abrió cuentas con el mismo nombre en
TikTok, X y LinkedIn, y la web sólo nombraba a Instagram.

**Qué cambió:** no se ve nada en pantalla.
- `frontend/lib/seo.ts`: `sameAs` de la organización lista Instagram,
  TikTok (`@oidoapp`), X (`@oidoapp`) y LinkedIn (`company/oidoapp`).
- `frontend/lib/seo.test.ts`: la prueba espera esas cuatro.
- `frontend/public/llms.txt`: las cuatro en Contacto, junto al mail.

**Por qué así:** antes de sumarlas se comprobó que cada dirección abre su
perfil. La de LinkedIn no responde a pedidos automáticos: la confirmó
Julieta copiando el enlace de la página.

**Queda abierto:** íconos de
redes en el pie: lo decide Julieta (hoy sobre las nubes del cierre va sólo
lo legal y el ©).

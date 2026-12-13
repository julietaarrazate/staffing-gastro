# Las redes de Oído en los datos que leen Google y los asistentes

**Pedido:** Julieta, 2026-12-13: Oído abrió cuentas con el mismo nombre en
TikTok, X y LinkedIn, y la web sólo nombraba a Instagram.

**Qué cambió:** no se ve nada en pantalla.
- `frontend/lib/seo.ts`: `sameAs` de la organización lista Instagram,
  TikTok (`@oidoapp`) y X (`@oidoapp`).
- `frontend/lib/seo.test.ts`: la prueba espera esas tres.
- `frontend/public/llms.txt`: las tres en Contacto, junto al mail.

**Por qué así:** antes de sumarlas se comprobó que cada dirección abre su
perfil. La de LinkedIn no se pudo comprobar (la página no responde a pedidos
automáticos), así que no entra hasta que Julieta confirme la dirección.

**Queda abierto:** sumar LinkedIn con la dirección confirmada. Íconos de
redes en el pie: lo decide Julieta (hoy sobre las nubes del cierre va sólo
lo legal y el ©).

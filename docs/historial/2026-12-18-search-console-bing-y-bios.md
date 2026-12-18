# Search Console, Bing y bios de las redes: hecho

**Pedido:** Julieta (2026-12-18): anotar el resultado de los tres pedidos con Claude in Chrome
que dejó el #885.

**Qué se hizo (fuera del repo, lo hizo Julieta):**

- *Search Console:* el mapa del sitio ya figuraba «Correcto». Se pidió la indexación de la
  home, `/para-trabajar`, `/puestos/mozo` y `/puestos/bartender`. Bartender no estaba
  indexada porque Google leyó el mapa del sitio el 2026-12-17, antes del #884; en producción
  está en el mapa del sitio y la enlazan `/para-trabajar`, `/puestos`, `/buenos-aires` y los
  otros puestos de barra. `/puestos/cocinero` ya estaba indexada.
- *Bing Webmaster Tools:* alta de `oido.com.ar` importando desde Search Console, a nivel
  dominio (cubre el `www`). Mapa del sitio: «Success», 29 URLs.
- *Bios:* Instagram, TikTok, X y LinkedIn pasan a decir lo mismo que el sitio: «Turnos
  gastronómicos en CABA», gratis para trabajar, sin comisión para los locales, y el enlace a
  `https://www.oido.com.ar` (Instagram tenía `http://` y X no tenía sitio web). Se sacó
  Palermo: el sitio no lo nombra.

**Qué cambió en el repo:** se borra el ítem de los pedidos de «Pendiente de Julieta» en
`docs/STATUS.md`, y la sección de Search Console de `reference/PENDIENTE_OPERATIVO.md` pasa a
hecha, con Bing.

**Queda abierto:** los pendientes de código de SEO del ítem 3 de «Qué sigue».

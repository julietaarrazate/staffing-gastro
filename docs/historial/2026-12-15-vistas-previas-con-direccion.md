# Las vistas previas de Cloudflare vuelven a tener dirección

**Pedido:** Abril quería un enlace para mostrarle al diseñador la prueba de
la landing (#866) antes de decidir si va a producción.

**Qué cambió:** `frontend/wrangler.jsonc` pasa `preview_urls` de `false` a
`true`. Workers Builds ya armaba una vista previa por rama, pero en cada PR
comentaba «No Preview URL was reported. This is likely because workers.dev
previews are disabled»: sin ese ajuste Cloudflare no le da dirección. Se
corrigió la nota de `docs/reference/DEPLOY.md`, que decía que las vistas
previas no dependían de él.

**Por qué así:** es el camino que indica la documentación de Cloudflare
(«Enable workers.dev Preview URLs»). El ajuste es del Worker y se aplica al
publicar producción, por eso va en un PR aparte y chico: no cambia nada de lo
que se ve. Se descartó Vercel (los deploys de este proyecto salen bloqueados
desde octubre) y prenderlo sólo desde el panel (se apagaría en el próximo
merge a `main`, que vuelve a aplicar lo que dice el archivo).

**Queda abierto:** las direcciones de vista previa son públicas para quien
tenga el enlace (con `noindex`) y el login no anda en ellas; si algún día se
quiere pedir ingreso, Cloudflare Access sobre el Worker.

# ADR-0038 — Las pantallas de acceso llevan la estética de la landing «Pase»

**Estado:** aceptado (Abril, 2026-12-14) · **Fecha:** 2026-12-14 ·
**Sigue a** [ADR-0037](./ADR-0037-landing-pase.md) (la landing «Pase») y
cambia, sólo en el acceso, la dirección suave de
[ADR-0028](./ADR-0028-direccion-suave.md). La grilla de tarjetas de la compu
([ADR-0033](./ADR-0033-la-compu-en-tarjetas.md)) se mantiene.

## Contexto

- Desde el 2026-12-13 la landing es negra, con tomate y tiza, y la app sigue
  celeste con ámbar. Quien toca «Ingresar» o uno de los dos botones de la
  landing pasaba, en un toque, de una marca a la otra.
- Abril, que lleva la identidad visual de la app con autorización de Julieta
  (`CLAUDE.md` → «Quién autoriza»), pidió empezar a acercar la app a la
  landing por «Ingresar» y «Crear cuenta», «que es como un intermedio», y
  seguir después por adentro de la app y por los mails.
- Se maquetó aparte, en dos opciones (hoja clara y todo oscuro), y la maqueta
  pasó por la crítica de Impeccable y los revisores de Hallmark antes de
  tocar la app. Abril aprobó la maqueta corregida.

## Decisión

Las cinco pantallas de acceso sin sesión (`/login`, `/register`,
`/recuperar`, `/restablecer`, `/verificar-email`) usan
`frontend/components/acceso/pase/PantallaAccesoPase.tsx`:

- **Arriba, el negro de la landing** (`#0a0a0a`) con la foto del riel de
  comandas apagada hacia la izquierda, el «oído» en blanco y el título en
  tiza (Covered By Your Grace) con la raya tomate debajo de la última
  palabra. *Desde el 2026-12-22 (pedido de Julieta) la foto es la de la mano
  que elige una comanda, de la misma serie que las del inicio.*
- **Debajo, la hoja:** de día es el papel de la landing (`#f0eded`) con los
  campos blancos; de noche es oscura (`#161616`). Las dos opciones de la
  maqueta quedaron como tema claro y tema oscuro.
- **Un solo acento, el tomate**, y un solo relleno tomate por pantalla: el
  botón principal (`#b8321c`, letra blanca, 5,98:1), con la flecha en su
  cuadro como los de la landing. Los enlaces van en la tinta con la raya
  tomate. Lo elegido (el rol, la casilla) va lleno en la tinta.
- **Letra:** Archivo en todo lo demás, como la landing.
- **En la compu:** la misma grilla de tarjetas. La barra de arriba es negra,
  con la pantalla en la que estás subrayada en tomate
  (`BarraAccesoPase.tsx`); el título va en tiza (desde 2026-12-20; antes Archivo 800) sobre el lienzo claro
  de la landing (`#e8e5e9`); la tarjeta de al lado es negra, con la foto y
  «Turnos de gastronomía en CABA». Los tres puntos que explican Oído quedan
  sólo en «Crear cuenta».
- **El rol** se elige con los nombres de los botones de la landing:
  «Quiero trabajar» y «Necesito personal» (antes «Soy trabajador/a» y «Soy
  comercio»).
- **Lo que marcó la revisión y entró:** los campos tienen un borde que se ve
  (3:1); los textos de ejemplo ya no repiten la etiqueta, y «Mínimo 8
  caracteres» queda fijo debajo de la contraseña; el título se achica para
  entrar en un renglón a 360 px.

**Cómo está hecho.** No se viste pieza por pieza: adentro de `.acceso-pase`
(`app/globals.css`) cambian los mismos tokens que usa la app (`--color-ink`,
`--color-card`, `--suave-campo`, `--focus-ring`…), así que `TextField`,
`Button`, las teclas y la casilla compartidos toman la estética solos. Las
letras y la foto son las de la landing (`components/landing/pase/`).

**Lo que no cambia:** qué hace cada pantalla, los textos legales y sus
enlaces, los mensajes de error, Google, el paso del código, «Explorar sin
cuenta», el anti-robots y a dónde se va después de ingresar.

> **2026-12-29 (pedido de Abril): la hoja pasa a blanca.** De día, la hoja es
> blanca en el teléfono y en la compu (ahí también la página; la tarjeta del
> formulario queda con una línea fina, `#e4e1df`). Las piezas pasan a gris con
> relieve, con el mismo criterio que Administración en la compu (`--fino-*`):
> lo que se aprieta (las teclas del rol y los botones secundarios) va en
> `#f4f3f2`, se oscurece con el cursor encima (sólo donde hay cursor) y se
> hunde al apretarlo; donde se escribe va gris, hundido y con un borde de 3:1
> (tinta al 45 %). Lo elegido sigue negro y el botón principal, tomate. De
> noche, la misma lógica sobre `#161616`, con las piezas en `#2b2b2b` (con el
> cursor encima se aclaran). Reemplaza lo que dice arriba del papel `#f0eded`,
> los campos blancos y el lienzo `#e8e5e9`.

## Lo que queda celeste, a propósito

- **La bienvenida** (`/bienvenida`) y **«Confirmá tu email» con sesión**
  (se ve adentro de la app, entre sus barras): siguen con
  `components/acceso/PantallaAcceso.tsx`. Son «adentro» y cambian con el
  resto de la app.
- **Todo el resto de la app**, la encuesta y los mails.

## Cómo se vuelve

Las cinco páginas importan la cáscara en una línea. Para volver a la
celeste, esa línea vuelve a ser
`import PantallaAcceso from "@/components/acceso/PantallaAcceso";`, `Navbar`
vuelve a poner su barra de visitante en la compu y las pruebas vuelven a
`acceso-suave` (las de antes de este cambio).

## Consecuencias

- Hasta que cambie el adentro, hay un salto de marca nuevo: de «Crear
  cuenta» (negra) a la bienvenida (celeste). Antes el salto estaba entre la
  landing y el acceso.
- La regla «celeste, blanco y un solo ámbar» de `CLAUDE.md` ya no vale para
  el acceso: ahí el único acento es el tomate.
- Las letras de «Pase» se cargan también en estas cinco páginas (no en el
  resto de la app: `Navbar` no las importa).
- Lo que sigue, en este orden: maquetar dos o tres pantallas de adentro de
  la app antes de tocarla, pasarla por etapas, y los mails aparte.

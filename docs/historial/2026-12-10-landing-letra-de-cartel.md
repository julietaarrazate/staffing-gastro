# La landing cambia la brocha por una letra de cartel y el cierre va sin filete (#799)

**Pedido:** Julieta (2026-12-10), mirando el cierre de la landing junto a una
demo nueva: «en esos colores creo que quedaría mejor y con la nueva letra, sin
cambiar los textos»; después, «sin el filete y cambiaría la brocha de toda la
landing».

**Qué cambió:** los títulos que iban en brocha (el inicio, el cierre, los
nombres de la carta y el plan en la pizarra) van en Anton, en mayúsculas. En
el cierre, «Necesito personal» pasa de negro a ámbar, el cielo de ese panel es
un poco más intenso y la palabra «oído» va sola, sin las volutas ni las
flores. Los textos no cambian.

- `frontend/components/landing/letras.ts`: suma Anton (`--font-cartel`). La
  brocha queda en el contenedor porque es de la app (`lib/letras.ts`).
- `frontend/app/globals.css`: `.landing-cartel`, `.landing-plato-nombre` y
  `.landing-tiza-nombre` usan `--font-cartel`; `.landing-btn-ambar` nuevo;
  `.landing-cierre` y `.landing-firma` con el cielo más intenso;
  `.landing-firma-palabra` más angosta y con `overflow: visible`.
- `frontend/components/landing/Cierre.tsx`: el botón principal usa
  `landing-btn-ambar`.
- `frontend/components/landing/LandingFooter.tsx`: `Filete` en tamaño `marca`.
- `docs/design-system/typography.md` y `marca-hoy.md`: al día.

**Por qué así:** la brocha no le terminaba de convencer a Julieta. El ámbar del
cierre respeta «un solo ámbar por pantalla»: en el inicio sigue siendo la
palabra que cambia y los botones siguen en tinta. El dibujo `firma` de
`Filete.tsx` (con adornos) sigue en la pantalla de bienvenida.

**Queda abierto:** el plan en la pizarra era «tiza» y ahora va en la letra de
cartel: mirar si conviene que vuelva a una letra a mano. La app sigue con la
brocha; no se tocó.

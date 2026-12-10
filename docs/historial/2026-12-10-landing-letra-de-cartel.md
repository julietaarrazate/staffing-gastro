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

**Después, el mismo día, «Pedilo como lo dirías»:** Julieta, sobre una
captura de la demo nueva: «podría mejorar a estos colores y esa letra también
pero con efecto»; vio la muestra
(https://claude.ai/artifact/3oCrGFPfxANKZXweba7KMY) y dijo «sí, sumalo». El
panel pasa del celeste plano al cielo intenso del cierre, con un banco de
nubes abajo. El título va en Anton, blanco con relieve azul hondo, y sus
letras suben de a una cuando el título llega al 70 % de la pantalla (en el
celular asoma abajo del inicio: si entraran al cargar no se verían). La
comanda sale de la impresora como antes, sin volutas, orla ni guarda: el
puesto en grande, el día y el horario separados por un punto, la cinta roja
«¡Oído!» que cae y, ya impresa, el papel queda inclinado y se mece. El campo
lleva relieve.

- `frontend/components/landing/Comanda.tsx`: título letra por letra (con
  `aria-label`), banco de nubes, comanda nueva. Los rótulos «Puesto»,
  «Cuándo» y «Paga» quedan sólo para lectores de pantalla; lo que falta dice
  «Horario a coordinar» o «Paga a coordinar».
- `frontend/app/globals.css`: `.landing-pedilo*`, `.landing-comanda*`,
  `.landing-cinta`, `--l-cinta` y `--l-crema`. Las letras esperan escondidas
  por CSS sólo con JavaScript y sin «reducir movimiento»; si el JavaScript no
  monta, entran solas a los 8 s.
- `frontend/e2e/landing.spec.ts`: el horario esperado lleva el punto.
- `marca-hoy.md`: la cinta roja es la única excepción a «rojo sólo en las
  flores del filete».

El blanco sobre el cielo no llega a 3:1 por sí solo; lo sostiene el relieve
azul hondo. Si se ve flojo, la alternativa es el azul de la marca, como en el
cierre.

**Queda abierto:** el plan en la pizarra era «tiza» y ahora va en la letra de
cartel: mirar si conviene que vuelva a una letra a mano. La app sigue con la
brocha; no se tocó.

# Landing: el cierre se mueve, con una animación para la compu y otra para el celular (#939)

**Pedido:** Julieta. Le gustó cómo termina la página de inicio de Square y mandó dos videos,
uno de la compu y otro del celular, porque «no resuelve lo mismo en mobile que en web». Aprobó la
prueba en una página privada y pidió mergearlo.

**Qué cambió:** el cierre («¿Te falta alguien hoy?») deja de apoyarse en la foto fija del fondo.
Ahora es negro y detrás del título se mueven catorce tarjetas: diez fotos y cuatro dibujos en tiza
(campana, copa, comanda y delantal).

- **Compu (mouse):** quieta, hay una tarjeta grande (480 px) al 30 % que cambia cada 2,4 s. Al mover
  el mouse se va, y cada 120 px sale una chica (160 px) que aparece en 0,1 s, queda 0,3 s y se achica
  en 0,4 s. Al parar queda negro; a los 3 s vuelve la grande.
- **Celular y tablet:** las catorce forman un aro alrededor del título. Avanza una tarjeta cada 78 px
  de scroll y una franja apagada lo recorre. No hay que tocar nada.
- El título llega palabra por palabra. Con «reducir movimiento» queda todo quieto; sin JavaScript,
  el título y los botones solos.

Técnico: `frontend/components/landing/pase/Cierre.tsx` y `rastroDelCierre.ts` (nuevo), estilos
`.pase-cierre*` en `globals.css`, imágenes en `public/landing/pase/cierre/`. `Fondo.tsx` ya no
escucha al cierre (se fue `data-cierre`).

**Por qué así:** los números salen de medir los videos cuadro por cuadro. El único a ojo es cuánto
tarda en volver la tarjeta grande, que en el video no se llega a ver. El radio del aro se calcula con
lo que ocupan el título y los botones, para que no los pise en pantallas bajas (celular acostado).
De Square se tomó la idea del movimiento: ninguna imagen, texto ni color. Las fotos son las que la
landing ya usaba; los dibujos se hicieron para Oído.

**Queda abierto:** las cuatro fotos del **inicio** siguen siendo las de squareup.com
(`docs/design-system/fotos-landing.md`); el cierre ya no usa ninguna. Falta mirarlo en un iPhone.

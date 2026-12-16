# El pin del «oido» gigante del pie cae, rebota y hace una onda

**Pedido:** Abril: darle un efecto al pin de geolocalización del logotipo, el del «oido» gigante del final: que rebote y que en el rebote haga una onda de geolocalización. Se probó en una rama, Abril la vio en la vista previa, pidió el rebote más fuerte, el toque y que no se cortara al saltar, y dio el sí para producción.

**Qué cambió:** cuando el pie entra en pantalla, el pin cae desde arriba, se aplasta al tocar la «i», rebota dos veces (la primera, fuerte) y se asienta; en el golpe salen dos anillos desde su punta y después queda quieto. Si se toca el pin, salta en el lugar y repite las ondas (segundo pedido de Abril, el mismo día: rebote más fuerte, que quede estático al terminar y que se pueda volver a animar tocándolo). Las letras no se mueven.

- `frontend/components/landing/pase/PinVivo.tsx` (nuevo): avisa cuándo se ve la caja (`data-pin`), con `IntersectionObserver`, y reinicia la animación cuando se toca el pin.
- `Isotipo.tsx`: el pin lleva la clase `pase-pin` y, con `ondas`, dibuja los dos anillos en la punta y una zona de toque invisible, más grande que el pin, para el dedo.
- `Pie.tsx`: el recorte del gigante pasa de `overflow-hidden` a `clip-path`, que corta abajo y a los lados pero deja aire arriba para que el pin caiga y salte sin cortarse; el alto visible del «oido» es el mismo de antes. La caja no recibe toques, salvo la zona del pin.
- `globals.css`: `.pase-pin*` y sus tres `@keyframes` (caída, salto al tocar y onda); con «reducir movimiento» no se anima nada. Sin JavaScript el pin se ve quieto.

**Por qué así:** nada en bucle: cansa y le saca peso al cierre; el que quiere verlo de nuevo lo toca. Las ondas en negro, para no sumar un color sobre el tomate. Referencias del catálogo de MotionSites (repo privado): un pin que cae sobre su punto, el anillo del golpe y los anillos de radar que se repiten; acá sólo quedó la idea, el código es propio.

**Queda abierto:** si se lleva también al pin del logotipo grande del inicio.

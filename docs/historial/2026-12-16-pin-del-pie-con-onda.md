# El pin del «oido» gigante del pie cae, rebota y hace una onda (a prueba)

**Pedido:** Abril: darle un efecto al pin de geolocalización del logotipo, el del «oido» gigante del final: que rebote y que en el rebote haga una onda de geolocalización. **Es una prueba: no va a producción hasta que la vea y diga que sí.**

**Qué cambió:** cuando el pie entra en pantalla, el pin cae desde arriba, se aplasta al tocar la «i», rebota una vez y se asienta (menos de un segundo); en el golpe salen dos anillos desde su punta y, después, uno suave cada 5,6 s. Las letras no se mueven.

- `frontend/components/landing/pase/PinVivo.tsx` (nuevo): avisa cuándo se ve la caja (`data-pin`), con `IntersectionObserver`.
- `Isotipo.tsx`: el pin lleva la clase `pase-pin` y, con `ondas`, dibuja los tres anillos en la punta.
- `Pie.tsx`: la caja del gigante deja aire arriba (40 de los 720 del dibujo, montado sobre el margen) para que el pin no se corte al caer, y no recibe toques.
- `globals.css`: `.pase-pin*` y sus tres `@keyframes`; con «reducir movimiento» no se anima nada. Sin JavaScript el pin se ve quieto.

**Por qué así:** un rebote y después sólo la onda: un rebote en bucle cansa y le saca peso al cierre. Las ondas en negro, para no sumar un color sobre el tomate. Referencias del catálogo de MotionSites (repo privado): un pin que cae sobre su punto, el anillo del golpe y los anillos de radar que se repiten; acá sólo quedó la idea, el código es propio.

**Queda abierto:** si se lleva también al pin del logotipo grande del inicio.

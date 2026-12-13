# En el título de la landing, «mozo» dura lo mismo que los demás puestos (#850)

**Pedido:** Abril, 2026-12-13: «cuando dice mozo tarda más segundos que
cuando va el siguiente oficio» y «queda como si fuera estático al
comienzo».

**Qué cambió:**

- `frontend/components/landing/pase/PuestoQueCambia.tsx`: el primer cambio
  de puesto ya no espera al sello de la comanda. Antes «mozo» quedaba unos
  7 segundos a la vista en la compu y unos 4 en el celular, contra 2,6 de
  cada puesto siguiente; ahora todos duran 2,6 segundos, en las dos
  pantallas.
- `frontend/e2e/landing.spec.ts`: prueba nueva que fija ese ritmo.

**Por qué así:** la espera estaba puesta para que el título dijera «mozo»
mientras la comanda de al lado se imprimía con «Mozo». Pero la comanda
responde al pedido que se escribe arriba de ella («Necesito un mozo
hoy…»), no al título, y el título quieto tanto tiempo se leía como fijo.

**Queda abierto:** nada.

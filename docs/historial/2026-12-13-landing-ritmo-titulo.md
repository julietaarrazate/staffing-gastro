# El título de la landing: en el celular arranca enseguida; en la compu acompaña a la comanda (#850)

**Pedido:** Abril, 2026-12-13: «cuando dice mozo tarda más segundos que
cuando va el siguiente oficio» y «queda como si fuera estático al
comienzo».

Y después: «al menos en la versión del
celular estaría bueno que se mueva más rápido. En la computadora sí puede
estar coordinado. En el celular la comanda no se ve hasta abajo».

**Qué cambió:**

- `frontend/components/landing/pase/PuestoQueCambia.tsx`: cuándo arranca la
  vuelta de puestos depende de si la comanda del inicio se ve al lado del
  título.
  - **Celular** (la comanda va más abajo): «mozo» ya no espera nada y dura
    lo mismo que los demás, 2,6 segundos. Antes quedaba unos 4.
  - **Compu** (la comanda al lado): sigue acompañándola, y el primer cambio
    llega un segundo después de que cae el sello «¡Oído!». Antes eso salía
    de un número de segundos fijo; ahora lo avisa la comanda, así el título
    no se le puede adelantar.
- `frontend/components/landing/pase/Comandera.tsx` e `Inicio.tsx`: la
  comanda avisa cuando recibe el sello.
- `frontend/e2e/landing.spec.ts`: dos pruebas nuevas, una por pantalla.

**Por qué así:** en el celular la comanda no está a la vista junto al
título, así que la espera sólo dejaba el título quieto y se leía como fijo.
En la compu la espera tiene sentido: el título dice «mozo» mientras al lado
se escribe y se imprime la comanda de un mozo.

**Queda abierto:** nada.

# Landing: en el celular, el título cambia de oficio más rápido

**Pedido:** Julieta (2026-12-23): en el celular «mozo» tarda mucho en pasar a
«bartender», parece quieto y quien entra sigue de largo; en la compu está bien
porque se ve la comanda al lado.

**Causa:** el celular ya no esperaba a la comanda (2026-12-13), pero usaba el
ritmo de la compu, pensado para acompañarla: 2,6 s por oficio.

**Qué cambió** (`PuestoQueCambia.tsx`): si la comanda no se ve junto al título,
el primer cambio llega a 1,4 s de que se lee «mozo» (antes 2,9) y los demás cada
1,7 s (antes 2,6). En los primeros 5 s se ven cuatro oficios en vez de dos. Vale
también para el celular acostado. Con la comanda a la vista (compu y tablet) no
cambia nada: espera el sello y sigue cada 2,6 s.

**Por qué no más rápido:** las letras tardan 0,7 s en armarse; con 1,7 s, cada
oficio se lee durante un segundo. Al terminar la vuelta se queda en «mozo», como
antes.

**Pruebas:** dos de ritmo en el celular (390×844 y 844×390) y dos que cuidan que
con la comanda a la vista siga igual (768×1024 y 1280×800). Medido en seis
pantallas de 320 a 1440, sin errores.

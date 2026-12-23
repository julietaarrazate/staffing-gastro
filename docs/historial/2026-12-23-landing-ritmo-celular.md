# Landing: en el celular, el título cambia de oficio más rápido

**Pedido:** Julieta (2026-12-23): en el celular «mozo» tarda mucho en pasar a
«bartender», parece quieto y quien entra sigue de largo; en la compu está bien
porque se ve la comanda al lado.

**Causa:** el celular ya no esperaba a la comanda (2026-12-13), pero usaba el
ritmo de la compu, pensado para acompañarla: 2,6 s por oficio.

**Qué cambió** (`PuestoQueCambia.tsx`): en el celular, parado o acostado, el
primer cambio llega a 1,9 s de que aparece el título (antes 2,9) y los demás cada
2,2 s (antes 2,6). En los primeros 5 s se ven tres oficios en vez de dos. En la
compu y la tablet no cambia nada, y la apertura tampoco. Los tiempos los eligió
Julieta probando en su celular: con 1,7 s por oficio le pareció muy veloz.

**«Mozo» también se arma letra por letra** cuando entra el título. Antes el efecto
corría al cargar la página, tapado por la apertura, y no se veía: por eso el
primero parecía trabado.

**Lo que encontró la revisión:** la primera versión elegía el ritmo sólo por si
la comanda se veía, y las tablets y ventanas bajas (800×600) también quedaban
rápidas. Ahora mira además el tamaño de la pantalla. La segunda pasada encontró
que, si alguien tocaba durante la apertura o las fotos tardaban, «mozo» se veía
quieto un instante y después saltaba a letras al azar: ahora se arma cuando
empieza de verdad la animación del título, no con un reloj aparte.

Las letras tardan 0,7 s en armarse: con 2,2 s, cada oficio se lee durante 1,5 s. Al
terminar la vuelta se queda en «mozo», como antes.

**Pruebas:** dos en el celular (390×844 y 844×390), del ritmo y de que «mozo» se
arma a la vista; una de quien toca durante la apertura; y tres que cuidan que en
la tablet y la compu siga igual (768×1024, 800×600 y 1280×800).

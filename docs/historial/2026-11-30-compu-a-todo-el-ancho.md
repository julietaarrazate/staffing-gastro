# La app en la compu, a todo el ancho: ADR-0032 propuesto y maquetas

**Pedido:** Julieta, 2026-11-30: «en la compu, Oído se ve como una app de celular estirada».
Todas las pantallas de los tres roles tienen que aprovechar el ancho (1024 a 1920 px y más) como
una aplicación web de escritorio; el celular no cambia. Primero el sistema en un ADR y maquetas;
se programa recién con su «sí».

**Qué cambió:** todavía nada en la app. Se escribió
[ADR-0032](../adr/ADR-0032-la-app-en-la-compu-a-todo-el-ancho.md) (propuesto): la barra y el
cielo de borde a borde con «Publicar turno» adentro de la barra, una grilla de 12 columnas con
márgenes de 24 a 64 px según el corte (768, 1024, 1280, 1440, 1920), un ancho máximo de 1792 px y
cinco patrones (mapa a pantalla completa con la lista de 460 px, lista y detalle, tablero 8 + 4,
grilla de tarjetas de 296 a 400 px, formulario de 640 px con algo al costado). Maquetas del Panel
(con turnos y sin turnos), Buscar turnos, Buscar del comercio e Inicio a 1440 y 1920 px en claro
y oscuro, más el «antes» capturado de `main` y la lámina del sistema:
https://claude.ai/artifact/MjFkBMeue2JP9tdCbrJsFk (privado).

**Por qué así:** la regla de la fase K («el contenido no pasa del header») sigue siendo buena; lo
que falla es que el header mida 1024. Se cambia el valor por token (`--app-frame` pasa a depender
del margen y del máximo) y no pantalla por pantalla. Los rubros de Buscar pasan a un desplegable
para que los filtros entren en un renglón dentro de los 460 px; el mapa deja de llevar el degradé
del cielo en la compu porque el título ya no va encima del mapa sino en el panel.

**Queda abierto:** el «sí» de Julieta sobre las maquetas; después, los cinco PRs del ADR, empezando
por la cáscara y las tres pantallas con mapa.

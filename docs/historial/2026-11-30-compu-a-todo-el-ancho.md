# La app en la compu, a todo el ancho: ADR-0032, la cáscara y las pantallas con mapa (#772)

**Pedido:** Julieta, 2026-11-30: «en la compu, Oído se ve como una app de celular estirada».
Todas las pantallas de los tres roles tienen que aprovechar el ancho (1024 a 1920 px y más) como
una aplicación web de escritorio; el celular no cambia. Primero el sistema en un ADR y maquetas;
se programa recién con su «sí».

**Qué cambió en la app (grupo 1 del ADR):**

- **La barra de arriba** (`components/Navbar.tsx`, `.barra-compu` en `globals.css`): de píldora
  flotante de 1024 px a franja de borde a borde de 64 px, con la raya de `--color-line` abajo,
  «Publicar turno» adentro (40 px, el «+» solo en tablet) y el contenido alineado a la grilla
  (`.app-ancho`). Las pestañas tienen hover. Sin sesión, el encabezado también usa la grilla.
- **Tokens y cortes** (`globals.css`): `2xl` pasa a 1440 y se suma `3xl` a 1920 en el `@theme`;
  `--app-margen` (16 → 64 px), `--app-ancho-max` (1792 px) y `--app-lista-mapa` (460 px).
- **`/map` y `/search`:** el panel pasa a 460 px desde `lg` (380 en tablet) y abre con el cielo
  (título y desde dónde se mide); los filtros, en la hoja que sube. El mapa va hasta el borde sin
  el cielo encima (`.mapa-pantalla` apaga la máscara del lienzo desde `md`).
- **`/buscar`:** desde `lg`, el mapa de borde a borde con la lista fija de 460 px a la izquierda
  (antes, media hoja de lista y el mapa en una tarjeta cortada). Los diez rubros pasan a un
  desplegable «Puesto» en el renglón de «Urgentes» y «Mejores pagos»; se borraron las reglas que
  los hacían bajar de renglón. En celular y tablet no cambia nada.
- Se borró `.conmutador-hoja` (el panel del mapa ya no tiene conmutador sobre blanco).

**El diseño:** se escribió
[ADR-0032](../adr/ADR-0032-la-app-en-la-compu-a-todo-el-ancho.md) (aceptado por Julieta sobre las maquetas): la barra y el
cielo de borde a borde con «Publicar turno» adentro de la barra, una grilla de 12 columnas con
márgenes de 24 a 64 px según el corte (768, 1024, 1280, 1440, 1920), un ancho máximo de 1792 px y
cinco patrones (mapa a pantalla completa con la lista de 460 px, lista y detalle, tablero 8 + 4,
grilla de tarjetas de 296 a 400 px, formulario de 640 px con algo al costado). Maquetas del Panel
(con turnos y sin turnos), Buscar turnos, Buscar del comercio e Inicio a 1440 y 1920 px en claro
y oscuro, más el «antes» capturado de `main` y la lámina del sistema:
https://claude.ai/artifact/MjFkBMeue2JP9tdCbrJsFk (privado).

**Por qué así:** la regla de la fase K («el contenido no pasa del header») sigue siendo buena; lo
que falla es que el header mida 1024. La medida nueva va por token (`--app-margen`,
`--app-ancho-max`), pero las pantallas se pasan de a grupos y no ensanchando `--app-frame` para
todas de una: ensanchar sin rediseñar es justo lo que se ve como «un celular estirado». Los rubros de Buscar pasan a un desplegable
para que los filtros entren en un renglón dentro de los 460 px; el mapa deja de llevar el degradé
del cielo en la compu porque el título ya no va encima del mapa sino en el panel.

**Queda abierto:** los grupos 2 a 5 del ADR (Panel, Candidatos y Mis turnos; Inicio, perfiles y
fichas; Chats, Publicar, Mi plan, Favoritos, Soporte y Ajustes; la admin). Hasta su PR, cada
pantalla sigue en su marco de 1024 centrada bajo la barra nueva. De la maqueta quedó afuera el menú
de la cuenta: «Salir» sigue a la vista.

# 2026-12-13 — La landing pasa a la paleta «tinta»

**Qué:** la landing deja el celeste y blanco con nubes por azul tinta,
blanco de mesa de mármol, tomate, azul lapicera y tinta casi negra, con el
isotipo escrito a mano arriba y en el pie, y Archivo para el texto corrido.
Decisión y valores: [ADR-0036](../adr/ADR-0036-landing-paleta-tinta.md).

**Por qué:** el ícono de la app ya era el isotipo nuevo (PR #843) y Julieta
quiso ver la landing «sin celeste». Se armó una vista previa con su paleta
y se la comparó con la actual usando la crítica de Impeccable (otro agente):
la celeste 26 de 36, con 15 avisos del detector; la tinta, después de dos
rondas de arreglos, 0 avisos y unos 28 de 36 (el techo sin cambiar textos).
Julieta: «termina la landing acá».

**Cómo:**
- `components/landing/paleta.ts` elige la paleta (`PALETA_LANDING`).
  `LandingCorta` la pone en `data-palette`. Volver a la celeste es cambiar
  esa palabra: sus estilos no se tocaron.
- `globals.css`: bloque «Paleta "tinta" de la landing». Redeclara los tokens
  de la landing (`--l-*`, tinta, línea, primario, relieve, letra) con un
  selector que pesa más que `.estilo-relieve…[data-theme="light"]`, y pinta
  cada sección: inicio, precios y cierre en azul tinta; «Pedilo» en azulejo;
  «Turnos cerca tuyo» en tomate; pie en tinta casi negra. Sin sombras
  corridas, sin nubes. El encabezado va siempre sobre mármol (transparente,
  la tinta se perdía sobre el azul del inicio).
- Las secciones van de borde a borde, sin margen ni esquinas redondas
  (Julieta: los paneles con reborde «los usa mucho la IA»); sólo con la
  paleta tinta.
- La pizarra de los planes pasa a papelito blanco con birome azul lapicera.
- `LandingHeader` y `LandingFooter` muestran el isotipo
  (`public/landing/isotipo-tinta.webp`, 15 KB, e `isotipo-crema.webp`,
  36 KB, hechos del PNG de `docs/design-system/marca/`).
- `letras.ts` carga Archivo (`--font-archivo`).
- La animación de las letras de «Pedilo como lo dirías» ya no rebota (la
  curva pasaba de 1); vale para las dos paletas.
- El aviso de campo vacío que se había propuesto no hizo falta: «Pedir» con
  el campo vacío ya escribe el ejemplo y lo imprime, y el campo lo muestra
  de pista.

**Revisión (otro agente que intentó romperla):** el anillo de foco tinta no
se veía sobre el azul y el pie (pasa a crema ahí), el encabezado se veía
gris arriba de todo (mármol pleno hasta que se baja) y la luz de la
impresora seguía ámbar (tomate). Contrastes medidos en 119 textos: ninguno
normal por debajo de 4,5:1; el más bajo, crema sobre tomate (4,14:1), es
letra grande. Sin desborde en 320, 390, 768, 1024 y 1440; el tema oscuro de
la app y «reducir movimiento» no la cambian; `/encuesta` y `/historia`
siguen celestes.

**Pruebas:** `e2e/landing.spec.ts` (la del tema oscuro ahora espera el
mármol, y una nueva comprueba la paleta, los dos isotipos y el inicio en
tinta) y `candidatos-suave.spec.ts`: 49 pasan. Revisado renderizado en
390×844 y 1440×900, sin desborde horizontal ni errores en consola.

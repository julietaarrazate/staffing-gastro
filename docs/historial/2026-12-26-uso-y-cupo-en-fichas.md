# «Uso y cupo», en fichas en el teléfono

**Pedido:** Julieta (2026-12-26). Sobre «Uso y cupo» y «Se miran a mano»: «es como una planilla
enorme, larga hacia abajo, y la idea es que se sienta más como app».

**Qué cambió, para quien administra (sólo por debajo de 768 px):**

- Arriba, una frase dice qué mirar («2 para mirar: Resend al 96 % y Gemini al 82 %», o «Todo en
  orden»), y cuántos no se pudieron leer.
- Cada servicio es una ficha, en dos columnas, ordenadas por urgencia: rojo, amarillo, sin
  lectura y verde. Las de «Se miran a mano» no llevan medidor.
- Al tocar una ficha sube una hoja con todo lo que antes estaba en la lista: para qué, plan,
  estado, cada medición con sus números, «Si llega al tope…», qué mirar y el enlace al panel.
- Con los datos de ejemplo, a 390 px la sección pasa de 2159 a 721 px de alto.

De 768 px para arriba sigue la lista de siempre.

**Lo técnico:**

- `components/admin/FichasDeUso.tsx`; el orden y la frase son funciones puras en
  `lib/servicios.ts`. La hoja es `components/ui/Sheet.tsx` (suma `etiqueta`, el nombre del diálogo
  cuando no lleva título visible) y el ícono es el del almanaque.
- El servidor manda dos textos cortos nuevos y opcionales: `rotulo` por medición y
  `que_mirar_corto` por servicio a mano. Con un servidor anterior, la ficha usa el texto largo
  cortado.
- Pruebas en `e2e/admin-servicios.spec.ts`, `lib/servicios.test.ts` y
  `backend/tests/test_servicios_admin.py`.

**Ajustes de la revisión:**

- El estado no va sólo en el color: cada ficha con medidor dice «Bien», «Cerca del tope», «Al
  límite» o «Sin lectura», y la leyenda del pie habla de lo mismo en vez de nombrar colores.
- Si algo no se pudo leer, la frase no dice «Todo en orden»: dice «Lo que se pudo leer está en
  orden» y, si no se leyó ninguno, «No se pudo leer ninguno. Miralos en su panel.».
- La hoja de cada servicio usa las mismas palabras que su ficha («Sin lectura», «Cerca del tope»,
  «Al límite»). La pastilla y la leyenda de la lista de la compu pasaron a las mismas palabras, sin
  cambiar la disposición.

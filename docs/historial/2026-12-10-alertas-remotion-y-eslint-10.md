# Alertas de `marketing/remotion` cerradas y eslint 10 en pausa

**Pedido:** Julieta quiere las dependencias al día para no tener
vulnerabilidades. Quedaban 4 alertas de Dependabot y un PR automático
(eslint 10, #695) que fallaba en CI desde el 4/12.

**Qué cambió:**

- `marketing/remotion/package.json` y `package-lock.json`: Remotion de
  4.0.545 a 4.0.549 (los cuatro paquetes van siempre en la misma versión),
  que trae `ws` 8.23.0; `cross-spawn` sube a 7.1.2 dentro del lockfile.
- `.github/dependabot.yml`: regla para que no proponga versiones mayores de
  `eslint` en `/frontend`.
- [`planning/BETA_TABLERO.md`](../planning/BETA_TABLERO.md): los dos ítems
  marcados.

**Por qué así:** `ws` no se podía subir solo: lo fija `@remotion/renderer`,
y la primera versión de Remotion que trae la corregida es la 4.0.549. Es una
versión de parche. Eslint 10 no se puede adoptar todavía:
`eslint-plugin-jsx-a11y`, `eslint-plugin-react` y `eslint-plugin-import`
piden eslint 9. La regla frena sólo las versiones mayores; las alertas de
seguridad no dependen de ella.

**Cómo se probó:** `npm audit --package-lock-only` en `marketing/remotion`
pasó de 7 hallazgos (6 altos, 1 crítico) a 0; `npm ci` y `npm run tipos` en
verde; `node scripts/cuadros.mjs que-resuelve-oido 30,200,400` genera los
tres cuadros y se ven bien. No se volvió a renderizar ningún video completo
ni las piezas que usan capturas de la app.

**Queda abierto:** las «Dependabot security updates» (PRs automáticos para
las alertas) siguen apagadas en GitHub; prenderlas es un cambio de panel.

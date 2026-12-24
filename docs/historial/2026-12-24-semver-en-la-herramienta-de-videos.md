# `semver` corregido en la herramienta de los videos (#958)

**Pedido:** cerrar la alerta #5 de Dependabot (GHSA-rfgr-cjwv-66j6, gravedad
media: `semver` de 7.0.0 a 7.8.5 se cuelga con ciertos rangos), subiendo sólo
`semver`. Lo pidió y autorizó quien abrió la sesión (cuenta de Oído).

**Qué cambió:** nada en la app. `marketing/remotion/package.json` suma un
`overrides` que lleva a 7.8.6 el `semver` 7.5.3 que pide Remotion, y
`package-lock.json` queda regenerado: una sola copia 7.x (7.8.6) y salen
`lru-cache` 6.0.0 y `yallist` 4.0.0, que sólo usaba la versión vieja. Las
copias 6.3.2 de Babel no están afectadas y quedan igual.

**Por qué así:** Remotion 4.0.549 fija `semver` en 7.5.3 exacto, así que
`npm update` no lo mueve. Remotion 4.0.551 ya pide 7.8.6, pero subirlo cambia
muchos paquetes más. La regla nombra sólo la 7.5.3: al subir Remotion a
4.0.551 o posterior deja de hacer efecto y se puede borrar.

**Cómo se probó:** `npm ci`, `npm ls semver`, `npm audit` (0 hallazgos) y
`npm run tipos` bien; Remotion lista las 22 piezas y genera un cuadro de
`que-resuelve-oido`. No se renderizó ningún video completo.

**Queda abierto:** la alerta se cierra sola cuando esto llegue a `main`.

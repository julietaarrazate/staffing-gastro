// Corre `npm audit` y falla con avisos de severidad alta o crítica, igual que
// `npm audit --audit-level=high`, salvo los de EXCEPCIONES. Cada excepción
// tiene motivo y fecha de vencimiento: pasada la fecha, el control vuelve a
// fallar aunque el aviso siga, para obligar a revisarla. Decisión y detalle en
// docs/reference/SECURITY.md («Excepciones del control de dependencias»).
import { execFileSync } from "node:child_process";

const EXCEPCIONES = {};

const GRAVES = new Set(["high", "critical"]);
const hoy = new Date().toISOString().slice(0, 10);

let salida;
try {
  // Sobre el lock y no sobre lo instalado: da lo mismo y no hace falta `npm ci`.
  salida = execFileSync("npm", ["audit", "--package-lock-only", "--json"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
} catch (error) {
  // npm audit sale con código 1 cuando encuentra avisos: el JSON viene igual.
  salida = error.stdout;
}
const reporte = JSON.parse(salida);
// Sin red, sin `package-lock.json` o con el archivo roto, npm contesta un JSON
// con el error y ningún aviso. Eso no es «sin avisos»: no se miró nada.
if (reporte.error || !reporte.vulnerabilities || !reporte.metadata) {
  const motivo = reporte.message || reporte.error?.summary || "npm audit no devolvió su informe";
  console.error(`No se pudieron controlar las librerías: ${motivo}`);
  process.exit(1);
}

const avisos = new Map();
for (const vuln of Object.values(reporte.vulnerabilities ?? {})) {
  for (const via of vuln.via ?? []) {
    if (typeof via !== "object" || !via.url) continue;
    const id = via.url.split("/").pop();
    avisos.set(id, { id, severidad: via.severity, paquete: via.name, titulo: via.title });
  }
}

const bloqueantes = [];
for (const aviso of avisos.values()) {
  if (!GRAVES.has(aviso.severidad)) continue;
  const excepcion = EXCEPCIONES[aviso.id];
  if (excepcion && hoy <= excepcion.vence) {
    console.log(`Exceptuado hasta ${excepcion.vence}: ${aviso.id} (${aviso.paquete}) · ${excepcion.motivo}`);
    continue;
  }
  if (excepcion) console.log(`La excepción de ${aviso.id} venció el ${excepcion.vence}: hay que revisarla.`);
  bloqueantes.push(aviso);
}

for (const [id, excepcion] of Object.entries(EXCEPCIONES)) {
  if (!avisos.has(id)) console.log(`La excepción de ${id} ya no hace falta: sacala de .github/scripts/npm-audit.mjs.`);
}

if (bloqueantes.length > 0) {
  console.error(`\n${bloqueantes.length} aviso(s) de severidad alta o crítica:`);
  for (const a of bloqueantes) console.error(`- ${a.id} [${a.severidad}] ${a.paquete}: ${a.titulo}`);
  process.exit(1);
}
console.log(`\nSin avisos de severidad alta o crítica fuera de las excepciones (${avisos.size} avisos en total).`);

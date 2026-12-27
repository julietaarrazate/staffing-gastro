// «Servicios» del panel de admin: uso y cupo de cada servicio externo y lo
// que vence (ADR-0030). Los cortes del semáforo los decide el backend
// (`admin/domain/servicios.py`); acá sólo se les pone texto.

export type Semaforo = "verde" | "amarillo" | "rojo" | "sin_dato" | "a_mano";

export type Medicion = {
  nombre: string;
  porcentaje: number;
  detalle: string;
  al_tope: string;
  semaforo: Semaforo;
  /** Nombre corto para la ficha del teléfono; un backend anterior no lo manda. */
  rotulo?: string | null;
};

export type Servicio = {
  clave: string;
  nombre: string;
  para_que: string;
  plan: string;
  panel_url: string;
  medido: boolean;
  que_mirar: string;
  que_mirar_corto?: string | null;
  semaforo: Semaforo;
  mediciones: Medicion[];
};

export type Moneda = "ARS" | "USD";
export type Repite = "no" | "mensual" | "anual";

export type Vencimiento = {
  id: string;
  servicio: string;
  concepto: string;
  /** `AAAA-MM-DD`, día de Argentina: la primera fecha (la que se carga y se edita). */
  vence: string;
  nota: string | null;
  /** Con dos decimales (`"7.50"`), o `null`: un recordatorio sin importe. */
  importe: string | null;
  moneda: Moneda;
  repite: Repite;
  /** La próxima vez que vence, de hoy en adelante: contra ésta van `dias` y `semaforo`. */
  proximo: string;
  dias: number;
  semaforo: Semaforo;
  /** Cada día en que cae dentro del almanaque. La pantalla no calcula
   *  repeticiones: usa esto. */
  fechas: string[];
};

export type Servicios = {
  aviso_porcentaje: number;
  critico_porcentaje: number;
  servicios: Servicio[];
  /** Ya vienen ordenados por `proximo`. */
  vencimientos: Vencimiento[];
  /** El día de hoy en Argentina. La pantalla usa éste, no el reloj del navegador. */
  hoy: string;
  /** El almanaque se mueve sólo entre estos dos días. */
  almanaque_desde: string;
  almanaque_hasta: string;
};

/** El semáforo nunca va sólo en color: siempre con estas palabras. */
export function textoDeUso(semaforo: Semaforo): string {
  switch (semaforo) {
    case "verde":
      return "Bien";
    case "amarillo":
      return "Cerca del tope";
    case "rojo":
      return "Al límite";
    case "a_mano":
      return "Se mira a mano";
    default:
      return "Sin lectura";
  }
}

// ── «Uso y cupo» en fichas, en el teléfono ────────────────────────────────

const URGENCIA: Record<Semaforo, number> = { rojo: 0, amarillo: 1, sin_dato: 2, verde: 3, a_mano: 4 };

/** Rojo, amarillo, sin lectura y verde; dentro de cada grupo, como vienen (el orden del catálogo). */
export function porUrgencia(servicios: Servicio[]): Servicio[] {
  // `sort` es estable.
  return [...servicios].sort((a, b) => URGENCIA[a.semaforo] - URGENCIA[b.semaforo]);
}

/** La medición más cerca de su tope: la que muestra la ficha. */
export function peorMedicion(servicio: Servicio): Medicion | undefined {
  return servicio.mediciones.reduce<Medicion | undefined>(
    (peor, m) => (!peor || m.porcentaje > peor.porcentaje ? m : peor),
    undefined
  );
}

const enLista = (textos: string[]) =>
  textos.length < 2 ? textos.join("") : `${textos.slice(0, -1).join(", ")} y ${textos[textos.length - 1]}`;

/** La frase de arriba: qué hay que mirar, dicho con palabras. */
export function fraseDeUso(servicios: Servicio[]): string {
  const medidos = porUrgencia(servicios.filter((s) => s.medido));
  const paraMirar = medidos.filter((s) => s.semaforo === "rojo" || s.semaforo === "amarillo");
  const sinLectura = medidos.filter((s) => s.semaforo === "sin_dato").length;
  // Lo que no se leyó no está «en orden»: no se sabe.
  if (sinLectura && sinLectura === medidos.length) return "No se pudo leer ninguno. Miralos en su panel.";
  const nombres = paraMirar.map((s) =>
    paraMirar.length > 2 ? s.nombre : `${s.nombre} al ${Math.round(peorMedicion(s)?.porcentaje ?? 0)} %`
  );
  const enOrden = sinLectura ? "Lo que se pudo leer está en orden" : "Todo en orden";
  const frase = paraMirar.length ? `${paraMirar.length} para mirar: ${enLista(nombres)}` : enOrden;
  return sinLectura ? `${frase} · ${sinLectura} sin lectura` : frase;
}

export function cuandoVence(dias: number): string {
  if (dias < -1) return `Venció hace ${-dias} días`;
  if (dias === -1) return "Venció ayer";
  if (dias === 0) return "Vence hoy";
  if (dias === 1) return "Vence mañana";
  return `Vence en ${dias} días`;
}

/** `2027-01-18` → `18/01/2027`, sin pasar por `Date` (no hay hora ni zona). */
export function fechaCorta(vence: string): string {
  const [anio, mes, dia] = vence.split("-");
  return `${dia}/${mes}/${anio}`;
}

/** El ancho de la barra: 100 como máximo, y un mínimo que se vea. */
export function anchoDeBarra(porcentaje: number): number {
  if (porcentaje <= 0) return 0;
  return Math.min(100, Math.max(2, porcentaje));
}

// ── El almanaque de vencimientos ──────────────────────────────────────────
// Todo con fechas `AAAA-MM-DD` y meses `AAAA-MM` como texto, sin `Date`: no hay
// hora ni zona que puedan correr un día. Qué día vence cada cosa lo decide el
// backend (`fechas`); acá sólo se acomoda para dibujarlo.

const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];
/** La semana empieza en lunes. */
export const DIAS_DE_LA_SEMANA = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

const dos = (n: number) => String(n).padStart(2, "0");
const mayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);
const partes = (fecha: string) => fecha.split("-").map(Number);
/** Meses contados desde el año 0, para comparar y restar meses. */
const cuentaDeMeses = (mes: string) => {
  const [anio, m] = partes(mes);
  return anio * 12 + (m - 1);
};

/** `2026-12-26` → `2026-12`. */
export function mesDe(fecha: string): string {
  return fecha.slice(0, 7);
}

/** El mes que queda `cuantos` meses después (o antes, con un número negativo). */
export function mesMas(mes: string, cuantos: number): string {
  const total = cuentaDeMeses(mes) + cuantos;
  return `${Math.floor(total / 12)}-${dos((total % 12) + 1)}`;
}

/** `2026-12` → `diciembre`. */
export function nombreDelMes(mes: string): string {
  return MESES[partes(mes)[1] - 1];
}

function diasDelMes(anio: number, mes: number): number {
  if (mes === 2) return (anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(mes) ? 30 : 31;
}

/** 0 = lunes … 6 = domingo (la cuenta de Sakamoto, que da 0 = domingo, corrida un lugar). */
function diaDeLaSemana(anio: number, mes: number, dia: number): number {
  const corrimiento = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
  const a = mes < 3 ? anio - 1 : anio;
  const domingoPrimero = (a + Math.floor(a / 4) - Math.floor(a / 100) + Math.floor(a / 400) + corrimiento[mes - 1] + dia) % 7;
  return (domingoPrimero + 6) % 7;
}

export type DiaDeGrilla = {
  fecha: string;
  dia: number;
  /** Es del mes anterior o del siguiente: sólo completa la semana. */
  fuera: boolean;
};

/** La grilla de un mes: semanas enteras de lunes a domingo, con los días del
 *  mes anterior y del siguiente que hagan falta para completarlas. */
export function grillaDelMes(mes: string): DiaDeGrilla[] {
  const [anio, m] = partes(mes);
  const huecos = diaDeLaSemana(anio, m, 1);
  const cuantos = diasDelMes(anio, m);
  const anterior = mesMas(mes, -1);
  const siguiente = mesMas(mes, 1);
  const [anioAnterior, mAnterior] = partes(anterior);
  const ultimoDelAnterior = diasDelMes(anioAnterior, mAnterior);
  const celdas = Math.ceil((huecos + cuantos) / 7) * 7;
  const grilla: DiaDeGrilla[] = [];
  for (let i = 0; i < celdas; i++) {
    const dia = i - huecos + 1;
    if (dia < 1) {
      const d = ultimoDelAnterior + dia;
      grilla.push({ fecha: `${anterior}-${dos(d)}`, dia: d, fuera: true });
    } else if (dia > cuantos) {
      grilla.push({ fecha: `${siguiente}-${dos(dia - cuantos)}`, dia: dia - cuantos, fuera: true });
    } else {
      grilla.push({ fecha: `${mes}-${dos(dia)}`, dia, fuera: false });
    }
  }
  return grilla;
}

/** Qué vencimientos caen cada día de un mes, según sus `fechas`. Cada día
 *  conserva el orden en que vinieron. */
export function vencimientosDelMes(vencimientos: Vencimiento[], mes: string): Record<string, Vencimiento[]> {
  const porDia: Record<string, Vencimiento[]> = {};
  for (const vencimiento of vencimientos) {
    for (const fecha of vencimiento.fechas) {
      if (mesDe(fecha) !== mes) continue;
      (porDia[fecha] ??= []).push(vencimiento);
    }
  }
  return porDia;
}

/** Un importe de la API (`"7.50"`, `"12500.00"`) en centavos enteros. `null`
 *  si no hay importe o no se puede leer. Sin pasar por decimales: 7,20 + 5 +
 *  6,20 tiene que dar 18,40 justo. */
export function enCentavos(importe: string | null): number | null {
  if (importe === null) return null;
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(importe).trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

/**
 * Lo que se escribió en el campo «Importe», como lo espera el backend
 * (`"7.50"`). Vacío es `""` (un recordatorio, sin importe) y lo que no es un
 * importe es `null` (el formulario no deja guardar).
 *
 * La coma es decimal y el punto separa miles **sólo** si deja grupos de tres
 * cifras («12.500» son doce mil quinientos); con una o dos cifras detrás, el
 * punto es decimal («7.50», como viene en la factura de un servicio en
 * dólares). Hasta dos decimales y diez cifras enteras, lo que guarda la base.
 */
export function leerImporte(texto: string): string | null {
  const limpio = texto.replace(/[\s$]|USD|US\$/gi, "");
  if (limpio === "") return "";
  const conMiles = /^(\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/.exec(limpio);
  const simple = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(limpio);
  const m = conMiles ?? simple;
  if (!m) return null;
  const enteros = m[1].replace(/\./g, "").replace(/^0+(?=\d)/, "");
  if (enteros.length > 10) return null;
  return `${enteros}.${(m[2] ?? "").padEnd(2, "0")}`;
}

/** El importe guardado (`"7.50"`, `"12500.00"`) como se escribe en el campo:
 *  `7,50`, `12500`. Sin importe, vacío. */
export function importeParaEditar(importe: string | null): string {
  const centavos = enCentavos(importe);
  if (centavos === null) return "";
  const resto = centavos % 100;
  return `${Math.floor(centavos / 100)}${resto ? `,${dos(resto)}` : ""}`;
}

export type Total = { moneda: Moneda; centavos: number };

/** Lo que suman, **por moneda**: nunca se suman pesos con dólares. Primero
 *  los dólares, después los pesos; la moneda que no suma nada no aparece. */
export function totalesPorMoneda(items: Pick<Vencimiento, "importe" | "moneda">[]): Total[] {
  const suma: Record<Moneda, number> = { USD: 0, ARS: 0 };
  for (const item of items) suma[item.moneda] += enCentavos(item.importe) ?? 0;
  return (["USD", "ARS"] as const).filter((moneda) => suma[moneda] > 0).map((moneda) => ({ moneda, centavos: suma[moneda] }));
}

/** `USD 7`, `USD 7,50`, `$ 12.500`: como se escribe acá, con punto de miles,
 *  coma decimal y los centavos sólo si los hay. */
export function textoImporte(centavos: number, moneda: Moneda): string {
  const enteros = String(Math.floor(centavos / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const resto = centavos % 100;
  return `${moneda === "USD" ? "USD" : "$"} ${enteros}${resto ? `,${dos(resto)}` : ""}`;
}

/** Varios totales en un renglón: `USD 18,20 + $ 9.800`. Vacío si no hay ninguno. */
export function textoTotales(totales: Total[]): string {
  return totales.map((t) => textoImporte(t.centavos, t.moneda)).join(" + ");
}

/** `Mensual`, `Anual`, o `null` si vence una sola vez. */
export function cadaCuanto(repite: Repite): string | null {
  if (repite === "mensual") return "Mensual";
  if (repite === "anual") return "Anual";
  return null;
}

/** `2026-12-28` → `Lunes 28 de diciembre`. */
export function diaLargo(fecha: string): string {
  const [anio, mes, dia] = partes(fecha);
  return `${DIAS_DE_LA_SEMANA[diaDeLaSemana(anio, mes, dia)]} ${dia} de ${MESES[mes - 1]}`;
}

/** `2026-12-31` → `jue 31 dic`: la de los renglones en el teléfono. */
export function diaCorto(fecha: string): string {
  const [anio, mes, dia] = partes(fecha);
  return `${DIAS_DE_LA_SEMANA[diaDeLaSemana(anio, mes, dia)].slice(0, 3).toLowerCase()} ${dia} ${MESES[mes - 1].slice(0, 3)}`;
}

/** El nombre de un día con vencimientos, para quien no lo ve:
 *  `Jueves 31 de diciembre, 2 vencimientos`. */
export function nombreDelDia(fecha: string, cuantos: number): string {
  return `${diaLargo(fecha)}, ${cuantos === 1 ? "1 vencimiento" : `${cuantos} vencimientos`}`;
}

export type ResumenDelMes = {
  /** El mes ya pasó, es el de hoy o todavía no llegó. */
  cuando: "pasado" | "este" | "futuro";
  /** Cuántos vencimientos cuenta: en el mes de hoy, sólo los que faltan (de
   *  hoy en adelante); en los demás, todos. */
  cuantos: number;
  /** De ésos, cuántos son recordatorios sin importe. */
  sinImporte: number;
  totales: Total[];
};

/** Lo que se dice arriba del almanaque: cuántos vencimientos tiene el mes y
 *  cuánto suman, por moneda. */
export function resumenDelMes(vencimientos: Vencimiento[], mes: string, hoy: string): ResumenDelMes {
  const esteMes = mesDe(hoy);
  const cuando = mes < esteMes ? "pasado" : mes === esteMes ? "este" : "futuro";
  const cuentan: Vencimiento[] = [];
  for (const [fecha, delDia] of Object.entries(vencimientosDelMes(vencimientos, mes))) {
    if (cuando === "este" && fecha < hoy) continue;
    cuentan.push(...delDia);
  }
  return {
    cuando,
    cuantos: cuentan.length,
    sinImporte: cuentan.filter((v) => v.importe === null).length,
    totales: totalesPorMoneda(cuentan),
  };
}

export type GrupoDeProximos = { mes: string; titulo: string; vencimientos: Vencimiento[] };

/** «Próximos»: cada vencimiento una vez, en su próxima fecha, agrupados por
 *  mes y en el orden en que vienen (el que vence antes, primero). El mes de
 *  hoy es «Este mes»; lleva el año el mes que ya pasó y el que queda a un año
 *  o más, para que no se confunda con el del mismo nombre que está más cerca. */
export function proximosPorMes(vencimientos: Vencimiento[], hoy: string): GrupoDeProximos[] {
  const esteMes = mesDe(hoy);
  const grupos: GrupoDeProximos[] = [];
  for (const vencimiento of vencimientos) {
    const mes = mesDe(vencimiento.proximo);
    let grupo = grupos.find((g) => g.mes === mes);
    if (!grupo) {
      const lejos = cuentaDeMeses(mes) - cuentaDeMeses(esteMes);
      const nombre = mayuscula(nombreDelMes(mes));
      const titulo = lejos === 0 ? "Este mes" : lejos < 0 || lejos >= 12 ? `${nombre} ${mes.slice(0, 4)}` : nombre;
      grupo = { mes, titulo, vencimientos: [] };
      grupos.push(grupo);
    }
    grupo.vencimientos.push(vencimiento);
  }
  return grupos;
}

/** Sin mayúsculas, acentos ni espacios de más: para reconocer un servicio escrito a mano. */
const sinAdornos = (texto: string) =>
  texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Marcas con ícono que el catálogo del backend no tiene: se cargan a mano («Google Workspace»). */
export const MARCAS_SUELTAS = [
  { clave: "google", nombre: "Google" },
  { clave: "linear", nombre: "Linear" },
  { clave: "claude", nombre: "Claude" },
];

/**
 * Nombre del servicio → su clave del catálogo (de ahí sale el ícono). Suma cada
 * texto de `escritos` que sea el nombre o la clave de un servicio, o que
 * empiece así y siga con algo que no sea letra ni número («github actions»,
 * «Render (backend)»; «Renderizado» no es Render).
 */
export function clavesDeServicios(
  catalogo: Pick<Servicio, "clave" | "nombre">[],
  escritos: string[],
): Record<string, string> {
  const claves: Record<string, string> = Object.fromEntries(catalogo.map((s) => [s.nombre, s.clave]));
  for (const escrito of escritos) {
    const texto = sinAdornos(escrito);
    const servicio = [...catalogo, ...MARCAS_SUELTAS].find((s) =>
      [s.nombre, s.clave].map(sinAdornos).some((n) => texto.startsWith(n) && !/^[\p{L}\p{N}]/u.test(texto.slice(n.length))),
    );
    if (servicio) claves[escrito] = servicio.clave;
  }
  return claves;
}

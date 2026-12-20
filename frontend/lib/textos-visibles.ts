import ts from "typescript";

/**
 * Saca de un archivo .ts/.tsx los textos que puede llegar a leer una persona:
 * el texto entre etiquetas JSX y los literales de texto que parecen frases.
 * Lo usa la prueba del glosario (`glosario.test.ts`); corre sólo en Node, no
 * va al navegador.
 *
 * Deja afuera, a propósito: comentarios (no están en el árbol), imports y
 * exports, claves de objetos, comparaciones (`estado === "check_in"`), tipos,
 * directivas (`"use client"`), atributos que no se ven (`className`, `href`,
 * `id`, `data-*`…), argumentos de `cn()`/`console.*`/`fetch()`, rutas y URLs,
 * y las listas de clases de Tailwind.
 */

export type TextoVisible = { texto: string; linea: number };

const ATRIBUTOS_INVISIBLES = new Set([
  "className",
  "class",
  "href",
  "src",
  "srcSet",
  "id",
  "key",
  "type",
  "name",
  "role",
  "rel",
  "target",
  "htmlFor",
  "autoComplete",
  "inputMode",
  "enterKeyHint",
  "method",
  "action",
  "accept",
  "capture",
  "pattern",
  "lang",
  "dir",
  "style",
  "sizes",
  "fill",
  "stroke",
  "d",
  "viewBox",
  "xmlns",
  "transform",
  "points",
  "variant",
  "tone",
  "size",
  "icon",
  "as",
  "mode",
  "form",
  "prefetch",
  "loading",
  "decoding",
  "fetchPriority",
  "referrerPolicy",
  "crossOrigin",
  "media",
  "property",
  "content",
  "charSet",
  "httpEquiv",
  "testId",
]);

/** Llamadas cuyos argumentos nunca se muestran. */
const LLAMADAS_INVISIBLES = new Set([
  "cn",
  "clsx",
  "cva",
  "twMerge",
  "require",
  "fetch",
  "apiFetch",
  "getItem",
  "setItem",
  "removeItem",
  "querySelector",
  "querySelectorAll",
  "getElementById",
  "addEventListener",
  "removeEventListener",
  "matchMedia",
  "prefetch",
  "redirect",
  "notFound",
  "getPropertyValue",
  "setProperty",
  "track",
  "capture",
  "captureException",
  "captureMessage",
  "describe",
  "it",
  "test",
]);

/** Palabras sueltas de Tailwind que no llevan guion ni dos puntos. */
const CLASES_SUELTAS = new Set(
  (
    "flex grid hidden block inline contents table relative absolute fixed sticky static " +
    "truncate italic underline uppercase lowercase capitalize border rounded shadow " +
    "transition grow shrink outline ring invisible visible isolate antialiased group peer " +
    "container prose shrink-0 grow-0 flow-root list-item collapse sr-only not-sr-only " +
    "ordinal tabular-nums overline line-through no-underline normal-case"
  ).split(" "),
);

const PATRON_CLASE = /[-:[\]/]|^[a-z]+\d+$/;

function pareceListaDeClases(texto: string): boolean {
  const tokens = texto.trim().split(/\s+/);
  // Mayoría de clases de Tailwind: las propias (`boton`, `campo`) son palabras
  // sueltas en minúscula y no alcanzan para que parezca una frase.
  const clases = tokens.filter(
    (t) => CLASES_SUELTAS.has(t) || (/^[!a-z0-9@&*>~.[\]:/%#_()=,'"+-]+$/.test(t) && PATRON_CLASE.test(t)),
  );
  return clases.length > 0 && clases.length * 2 > tokens.length;
}

/** ¿Parece algo que lee una persona y no una clave, una ruta o una clase? */
export function pareceFrase(texto: string): boolean {
  // Los huecos de un template (`${}`) llegan como «…»: no cuentan como palabra.
  const t = texto.replace(/…/g, " ").replace(/\s+/g, " ").trim();
  if (!/\p{L}/u.test(t)) return false;
  if (/^(https?:|mailto:|tel:|data:|url\(|\/|#|\?|&|\.\/|\.\.\/|@\/|<)/.test(t)) return false;
  // Una palabra sola en minúscula, sin acentos: clave, estado, nombre de campo,
  // parámetro (`shift_id=`).
  if (!/\s/.test(t) && !/[A-ZÁÉÍÓÚÑáéíóúñ¿¡]/.test(t)) return false;
  // Selectores de CSS (`a[href^="/login"]`).
  if (/\[[a-z-]+[\^$*~|]?=/.test(t)) return false;
  // camelCase / snake_case / SCREAMING_CASE sueltos.
  if (!/\s/.test(t) && /^[A-Za-z0-9_$]+$/.test(t) && /[a-z][A-Z]|_|^[A-Z0-9_]+$/.test(t)) return false;
  if (pareceListaDeClases(t)) return false;
  return true;
}

function nombreDeLlamada(expr: ts.Expression): string | undefined {
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr)) {
    if (ts.isIdentifier(expr.expression) && expr.expression.text === "console") return "console";
    return expr.name.text;
  }
  return undefined;
}

function nombreDeAtributo(attr: ts.JsxAttribute): string {
  return attr.name.getText();
}

/** ¿El literal está en un lugar donde nunca se muestra? */
function contextoInvisible(nodo: ts.Node): boolean {
  let hijo: ts.Node = nodo;
  let padre: ts.Node | undefined = nodo.parent;
  while (padre) {
    if (
      ts.isImportDeclaration(padre) ||
      ts.isExportDeclaration(padre) ||
      ts.isImportTypeNode(padre) ||
      ts.isExternalModuleReference(padre) ||
      ts.isLiteralTypeNode(padre) ||
      ts.isTypeNode(padre) ||
      ts.isCaseClause(padre) ||
      ts.isElementAccessExpression(padre) ||
      ts.isEnumMember(padre)
    ) {
      return true;
    }
    if (ts.isPropertyAssignment(padre) && padre.name === hijo) return true;
    if (ts.isComputedPropertyName(padre)) return true;
    if (
      ts.isBinaryExpression(padre) &&
      [
        ts.SyntaxKind.EqualsEqualsEqualsToken,
        ts.SyntaxKind.ExclamationEqualsEqualsToken,
        ts.SyntaxKind.EqualsEqualsToken,
        ts.SyntaxKind.ExclamationEqualsToken,
        ts.SyntaxKind.InKeyword,
      ].includes(padre.operatorToken.kind)
    ) {
      return true;
    }
    if (ts.isExpressionStatement(padre) && padre.expression === hijo) return true; // "use client"
    if (ts.isJsxAttribute(padre)) {
      const nombre = nombreDeAtributo(padre);
      return ATRIBUTOS_INVISIBLES.has(nombre) || nombre.startsWith("data-") || /ClassName$/.test(nombre);
    }
    if (ts.isCallExpression(padre) || ts.isNewExpression(padre)) {
      if (ts.isCallExpression(padre) && padre.expression.kind === ts.SyntaxKind.ImportKeyword) return true;
      const nombre = nombreDeLlamada(padre.expression);
      if (nombre && (LLAMADAS_INVISIBLES.has(nombre) || nombre === "console")) return true;
      // Una llamada cualquiera: su resultado puede verse; seguir subiendo no
      // aporta (ya no es el mismo literal).
      return false;
    }
    // Cortar en los límites de una sentencia o un elemento JSX.
    if (ts.isJsxElement(padre) || ts.isJsxSelfClosingElement(padre) || ts.isStatement(padre)) return false;
    hijo = padre;
    padre = padre.parent;
  }
  return false;
}

export function textosVisibles(codigo: string, nombreArchivo = "archivo.tsx"): TextoVisible[] {
  const tipo = nombreArchivo.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const fuente = ts.createSourceFile(nombreArchivo, codigo, ts.ScriptTarget.Latest, true, tipo);
  const salida: TextoVisible[] = [];
  const agregar = (texto: string, pos: number) => {
    const limpio = texto.replace(/\s+/g, " ").trim();
    if (!limpio) return;
    salida.push({ texto: limpio, linea: fuente.getLineAndCharacterOfPosition(pos).line + 1 });
  };

  const visitar = (nodo: ts.Node) => {
    if (ts.isJsxText(nodo)) {
      if (/\p{L}/u.test(nodo.text)) agregar(nodo.text, nodo.getStart(fuente) + nodo.text.search(/\S/));
    } else if (ts.isStringLiteral(nodo) || ts.isNoSubstitutionTemplateLiteral(nodo)) {
      if (pareceFrase(nodo.text) && !contextoInvisible(nodo)) agregar(nodo.text, nodo.getStart(fuente));
    } else if (ts.isTemplateExpression(nodo)) {
      // Las partes fijas de un template, unidas, como si los `${}` fueran un hueco.
      const partes = [nodo.head.text, ...nodo.templateSpans.map((s) => s.literal.text)].join(" … ");
      if (pareceFrase(partes) && !contextoInvisible(nodo)) agregar(partes, nodo.getStart(fuente));
    }
    ts.forEachChild(nodo, visitar);
  };
  visitar(fuente);
  return salida;
}

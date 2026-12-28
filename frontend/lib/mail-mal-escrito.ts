/**
 * «¿Quisiste decir …@gmail.com?»: los dominios de mail que más se escriben
 * mal al registrarse (auditoría antes de la beta, X1). Quien escribía
 * `gmial.com` creaba la cuenta, el mail de confirmación salía a una dirección
 * que no existe y no podía publicar ni postularse.
 *
 * Es una lista corta y fija: sólo errores de tipeo de los servicios de mail
 * más usados, donde la intención no se discute. No consulta a nadie (ningún
 * servicio externo ve la dirección) y **avisa, nunca frena**: un dominio que
 * no está acá, aunque sea raro, pasa sin comentarios.
 */
const CORRECCIONES: Record<string, string> = {
  // Gmail
  "gmial.com": "gmail.com",
  "gmai.com": "gmail.com",
  "gmal.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gnail.com": "gmail.com",
  "gmaill.com": "gmail.com",
  "gmali.com": "gmail.com",
  "gmail.con": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.cm": "gmail.com",
  "gmail.om": "gmail.com",
  "gmail.comm": "gmail.com",
  "gmail.com.ar": "gmail.com",
  // Hotmail
  "hotmial.com": "hotmail.com",
  "hotmal.com": "hotmail.com",
  "hotmai.com": "hotmail.com",
  "hotmil.com": "hotmail.com",
  "hotamil.com": "hotmail.com",
  "homail.com": "hotmail.com",
  "hormail.com": "hotmail.com",
  "hotnail.com": "hotmail.com",
  "hotmail.con": "hotmail.com",
  "hotmail.cm": "hotmail.com",
  "hotmail.comm": "hotmail.com",
  // Yahoo
  "yaho.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
  "yhaoo.com": "yahoo.com",
  "yahoo.con": "yahoo.com",
  "yaho.com.ar": "yahoo.com.ar",
  "yahoo.con.ar": "yahoo.com.ar",
  // Outlook y Live
  "outlok.com": "outlook.com",
  "outloo.com": "outlook.com",
  "outllok.com": "outlook.com",
  "oulook.com": "outlook.com",
  "outlook.con": "outlook.com",
  "live.con": "live.com",
  // iCloud
  "iclod.com": "icloud.com",
  "icoud.com": "icloud.com",
  "icloud.con": "icloud.com",
};

/**
 * La dirección corregida si su dominio es uno de los mal escritos de la
 * lista; `null` si no hay nada que sugerir. La parte de antes de la arroba
 * queda como se escribió.
 */
export function sugerenciaDeMail(email: string): string | null {
  const limpio = email.trim();
  const arroba = limpio.lastIndexOf("@");
  if (arroba <= 0) return null;
  const dominio = limpio.slice(arroba + 1).toLowerCase();
  const corregido = CORRECCIONES[dominio];
  return corregido ? `${limpio.slice(0, arroba)}@${corregido}` : null;
}

/** La sugerencia en dos partes, para mostrar el dominio resaltado. */
export function partesDeLaSugerencia(sugerencia: string): { antes: string; dominio: string } {
  const arroba = sugerencia.lastIndexOf("@");
  return { antes: sugerencia.slice(0, arroba + 1), dominio: sugerencia.slice(arroba + 1) };
}

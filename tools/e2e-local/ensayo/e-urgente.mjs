// E. Urgente: marca desde la publicación, qué es urgente y cuándo se vuelve a avisar (ADR-0054,
// 2026-12-24), y «no cubierto».
//
// Hasta el 24/12, a los 8 minutos todo turno sin cubrir pasaba a «urgente». Desde entonces son dos
// cosas: urgente es lo que marca el comercio o lo que empieza en menos de 6 horas; a los 8 minutos de
// estar libre y sin nadie sale una segunda tanda de avisos, a más gente y más lejos, que no marca
// nada. De 0 a 8 (hora argentina) no sale ninguna tanda que pueda esperar.
import { kit, afirmar, igual, estado, contiene, turno, postular, esperar, avisos, texto, cuenta, tokenAdmin, verificarPorApi, leerTurno, despertarScheduler } from "./lib.mjs";

export const letra = "E";
export const titulo = "Urgente y no cubierto";

const avisosDelTurno = (tipo, id) => Number(kit.db(`select count(*)::int as n from notifications where type = '${tipo}' and link = '/turno/${id}'`)[0].n);
// Avisos de «turno cerca» de un turno, de los dos tipos.
const avisosCerca = (id) => Number(kit.db(`select count(*)::int as n from notifications where type in ('new_shift_nearby', 'urgent_shift_nearby') and link = '/turno/${id}'`)[0].n);
// Cómo quedó el turno en la base: `db()` devuelve todo como texto («t» / «f»).
const marcas = (id) => {
  const f = kit.db(`select urgent, (urgent_at is not null) as por_oido, (escalated_at is not null) as amplia from shifts where id = '${id}'`)[0];
  return { urgente: f.urgent === "t", porOido: f.por_oido === "t", amplia: f.amplia === "t" };
};
// Hace cuántos minutos está libre: el reloj mira `searching_since` y, si falta, `published_at`.
const libreHace = (id, min) => kit.db(`update shifts set published_at = now() - interval '${min} minutes', searching_since = now() - interval '${min} minutes' where id = '${id}'`);
const horaArgentina = () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", hourCycle: "h23" }).format(new Date()));

export async function correr(ctx) {
  const marca = Math.random().toString(36).slice(2, 6);
  const nombre = `Bar Urgente ${marca}`;
  const com = await cuenta("employer", "e-bar", { fullName: "Dueño Ensayo E", profile: { name: nombre } });
  const w = await cuenta("worker", "e-mozo", { fullName: "Eva Cercana" });

  // ── Urgente desde la publicación ──
  let tu;
  // Desde el 24/12 (#955) el turno que nace urgente avisa con el aviso urgente
  // (`urgent_shift_nearby`, «¡Urgente! Mozo/a…»), no con el de turno cercano.
  await ctx.paso("Un turno marcado «urgente» al publicar sale con el aviso urgente («¡Urgente! …») a personas cercanas, y no con el de turno común", async () => {
    tu = await turno(com, { inicioH: 1.5, urgent: true });
    afirmar((await leerTurno(com.token, tu.id)).urgent === true, "el turno no quedó urgente");
    const n = await esperar(async () => avisosDelTurno("urgent_shift_nearby", tu.id) || null, "avisos del turno urgente", 15000);
    afirmar(n >= 1 && n <= 20, `esperaba entre 1 y 20 avisos y hay ${n}`);
    const titulos = kit.db(`select distinct title from notifications where type = 'urgent_shift_nearby' and link = '/turno/${tu.id}'`).map((r) => r.title);
    afirmar(titulos.every((t) => /Urgente/.test(t)), `el aviso de un turno urgente no dice «Urgente»: ${JSON.stringify(titulos)}`);
    igual(avisosDelTurno("new_shift_nearby", tu.id), 0, "avisos de turno común para un turno que nació urgente");
  }, { critico: true });

  const sw = await ctx.sesion({ name: "ens-e-persona", viewport: "mobile", theme: "light", geo: { lat: -34.5775, lng: -58.4256 } });
  await ctx.paso("UI · En el Inicio de la persona el turno urgente aparece en «Urgentes» con su cuenta regresiva «Empieza en…»", async () => {
    await kit.loginAs(sw.page, w);
    await sw.page.goto("/feed");
    await sw.page.waitForLoadState("networkidle").catch(() => {});
    const tarjeta = sw.page.getByText(nombre).first();
    await tarjeta.waitFor({ timeout: 20000 });
    const t = await texto(sw.page);
    contiene(t, /Urgente/, "no hay marca de urgente");
    contiene(t, /Empieza en/, "no hay cuenta regresiva");
    await sw.shot("e-inicio-urgente");
  });
  await ctx.pantallaLimpia(sw, "Inicio con un turno urgente");

  // ── Qué es urgente y cuándo se vuelve a avisar (ADR-0054) ──
  // Dos turnos que empiezan en 2 horas (no pueden esperar a la mañana) y dos para dentro de 3 días.
  const pronto9 = await turno(com, { inicioH: 2 });
  const pronto7 = await turno(com, { inicioH: 2 });
  const lejos9 = await turno(com, { inicioH: 72 });
  const lejos7 = await turno(com, { inicioH: 72 });
  const todos = [pronto9, pronto7, lejos9, lejos7];
  const antes = {};
  await ctx.paso("La primera tanda sale al publicar, a quienes están más cerca, y todavía no salió la amplia", async () => {
    for (const t of todos) {
      antes[t.id] = await esperar(async () => avisosCerca(t.id) || null, "la primera tanda de avisos", 15000);
      afirmar(!marcas(t.id).amplia, "el arnés no tiene a nadie en el círculo chico: la tanda amplia salió al publicar y este escenario no puede medir la espera de 8 minutos");
    }
  }, { critico: true });
  await ctx.paso("Urgente es lo que empieza en menos de 6 horas (lo marca Oído y anota cuándo), no lo que lleva minutos publicado: uno para dentro de 3 días no lo es", async () => {
    await esperar(async () => marcas(pronto9.id).urgente && marcas(pronto7.id).urgente, "la marca de urgente de los que empiezan en 2 horas", 100000);
    afirmar(marcas(pronto9.id).porOido && marcas(pronto7.id).porOido, "la marca la puso Oído y no quedó anotado cuándo (urgent_at)");
    igual(marcas(lejos9.id).urgente, false, "el turno para dentro de 3 días");
    igual(marcas(lejos7.id).urgente, false, "el otro turno para dentro de 3 días");
  });
  await ctx.paso("Reloj adelantado (db(), turnos propios): unos están libres hace 9 min y otros hace 7; se despierta al scheduler", async () => {
    libreHace(pronto9.id, 9);
    libreHace(lejos9.id, 9);
    libreHace(pronto7.id, 7);
    libreHace(lejos7.id, 7);
    await despertarScheduler(com);
  });
  await ctx.paso("A los 9 minutos de estar libre y sin nadie sale la segunda tanda, a más gente y más lejos; como el turno es urgente, el aviso dice «¡Urgente!» y que todavía busca a alguien", async () => {
    await esperar(async () => marcas(pronto9.id).amplia, "la segunda tanda del turno libre hace 9 min", 100000);
    const n = await esperar(async () => (avisosCerca(pronto9.id) > antes[pronto9.id] ? avisosCerca(pronto9.id) : null), "los avisos de la segunda tanda", 15000);
    afirmar(n - antes[pronto9.id] <= 40, `la segunda tanda avisó a ${n - antes[pronto9.id]} personas y el tope es 40`);
    const ultimo = kit.db(`select title, message from notifications where link = '/turno/${pronto9.id}' and type in ('new_shift_nearby', 'urgent_shift_nearby') order by created_at desc limit 1`)[0];
    contiene(ultimo.title, /^¡Urgente!/, "el aviso de la segunda tanda de un turno urgente no dice «¡Urgente!»");
    contiene(ultimo.message, /todavía busca a alguien/i, "el aviso de la segunda tanda de un turno urgente no dice que todavía busca a alguien");
  });
  await ctx.paso("A los 7 minutos todavía NO: no hay segunda tanda ni avisos nuevos", async () => {
    igual(marcas(pronto7.id).amplia, false, "segunda tanda del turno libre hace 7 min");
    igual(avisosCerca(pronto7.id), antes[pronto7.id], "avisos del turno libre hace 7 min");
  });
  // La misma pasada del scheduler que avisó del de 2 horas ya miró a los de 3 días.
  const deMadrugada = horaArgentina() < 8;
  if (deMadrugada) {
    await ctx.paso("De madrugada (0 a 8, hora argentina) la segunda tanda de un turno que puede esperar NO sale: espera a las 8. La del que empieza en 2 horas salió igual", async () => {
      igual(marcas(lejos9.id).amplia, false, "segunda tanda de madrugada del turno para dentro de 3 días");
      igual(avisosCerca(lejos9.id), antes[lejos9.id], "avisos de madrugada del turno para dentro de 3 días");
      afirmar(marcas(pronto9.id).amplia, "el turno que empieza en 2 horas no puede esperar a las 8 y no avisó");
    });
    ctx.noCubierto?.("De día, un turno para dentro de 3 días recibe su segunda tanda a los 9 minutos", "el ensayo se corrió entre las 0 y las 8 de Argentina: a esa hora esa tanda espera a las 8. Correrlo de día para cubrirlo.");
  } else {
    await ctx.paso("De día, un turno para dentro de 3 días también recibe su segunda tanda a los 9 minutos, y no a los 7; como no es urgente, el aviso dice «Sigue libre»", async () => {
      await esperar(async () => marcas(lejos9.id).amplia, "la segunda tanda del turno para dentro de 3 días", 100000);
      await esperar(async () => avisosCerca(lejos9.id) > antes[lejos9.id], "los avisos de la segunda tanda del turno para dentro de 3 días", 15000);
      const ultimo = kit.db(`select title from notifications where link = '/turno/${lejos9.id}' and type in ('new_shift_nearby', 'urgent_shift_nearby') order by created_at desc limit 1`)[0];
      contiene(ultimo.title, /^Sigue libre/, "el aviso de la segunda tanda de un turno que no es urgente no dice «Sigue libre»");
      igual(marcas(lejos7.id).amplia, false, "segunda tanda del turno libre hace 7 min");
    });
    ctx.noCubierto?.("De madrugada (0 a 8) la segunda tanda de un turno que puede esperar no sale", "el ensayo se corrió de día. Lo cubre la prueba del servidor de las tandas de avisos.");
  }
  await ctx.paso("La segunda tanda no marca nada: el turno para dentro de 3 días sigue sin ser urgente", async () => {
    igual(marcas(lejos9.id).urgente, false, "el turno para dentro de 3 días, libre hace 9 min");
    igual(marcas(lejos7.id).urgente, false, "el turno para dentro de 3 días, libre hace 7 min");
    igual(avisosDelTurno("urgent_shift_nearby", lejos9.id), 0, "avisos urgentes de un turno que no es urgente");
  });
  await ctx.paso("En el feed de las personas, el que empieza en 2 horas figura urgente y el de dentro de 3 días no", async () => {
    const enFeed = {};
    for (let off = 0; off < 300; off += 50) {
      const f = estado(await kit.api("GET", `/shifts/feed?scope=all&limit=50&offset=${off}&position=mozo`, { token: w.token }), 200, "feed");
      for (const s of f) enFeed[s.id] = s;
      if (f.length < 50) break;
    }
    afirmar(enFeed[pronto9.id], "el turno que empieza en 2 horas no aparece en el feed de «mozo»");
    afirmar(enFeed[lejos9.id], "el turno para dentro de 3 días no aparece en el feed de «mozo»");
    igual(enFeed[pronto9.id].urgent, true, "marca urgente en el feed del que empieza en 2 horas");
    igual(enFeed[lejos9.id].urgent, false, "marca urgente en el feed del de dentro de 3 días");
  });
  await ctx.paso("Una tanda no se repite: en la pasada siguiente el turno no vuelve a avisar (entre dos amplias pasan al menos 2 horas)", async () => {
    const habia = avisosCerca(pronto9.id);
    await despertarScheduler(com);
    await kit.sleep(35000);
    igual(avisosCerca(pronto9.id), habia, "avisos tras otra pasada del scheduler");
  });

  // ── No cubierto ──
  const tuU = await turno(com, { inicioH: 3, urgent: true, position: "cajero" });
  const tuN = await turno(com, { inicioH: 3, position: "recepcionista" });
  const tuAun = await turno(com, { inicioH: 3, position: "runner" });
  await ctx.paso("Reloj adelantado: el urgente empezó hace 31 min, el normal hace 2 h 5 min y otro normal hace 1 h; nadie fue elegido", async () => {
    const mover = (id, min) => kit.db(`update shifts set start_at = now() - interval '${min} minutes', end_at = now() - interval '${min} minutes' + interval '5 hours', published_at = now() - interval '1 day', escalated_at = now() - interval '1 day' where id = '${id}'`);
    mover(tuU.id, 31);
    mover(tuN.id, 125);
    mover(tuAun.id, 60);
    await despertarScheduler(com);
  });
  await ctx.paso("El turno urgente sin cubrir pasa a «no cubierto» a los 30 minutos y el comercio recibe el aviso", async () => {
    await esperar(async () => (await leerTurno(com.token, tuU.id)).status === "no_cubierto", "no cubierto del urgente", 100000);
    afirmar((await avisos(com, "shift_not_covered")).length >= 1, "el comercio no recibió el aviso de no cubierto");
  });
  await ctx.paso("El turno normal sin cubrir pasa a «no cubierto» recién a las 2 horas", async () => {
    await esperar(async () => (await leerTurno(com.token, tuN.id)).status === "no_cubierto", "no cubierto del normal", 100000);
  });
  await ctx.paso("El turno normal que empezó hace 1 hora todavía NO está «no cubierto» (la gracia es de 2 h) y ya no se ofrece en el feed", async () => {
    const t = await leerTurno(com.token, tuAun.id);
    afirmar(["publicado", "buscando_personal"].includes(t.status), `estado ${t.status}`);
    const f = estado(await kit.api("GET", `/shifts/feed?scope=all&limit=50&position=runner`, { token: w.token }), 200, "feed");
    afirmar(!f.some((s) => s.id === tuAun.id), "el feed ofrece un turno cuyo horario ya pasó");
  });
  await ctx.paso("«No cubierto» no castiga: el comercio no suma cancelaciones tardías y nadie suma ausencias", async () => {
    const f = kit.db(`select late_cancellations from company_profiles where id = '${com.profile.id}'`)[0];
    igual(Number(f.late_cancellations), 0, "cancelaciones tardías del comercio");
    igual(Number(kit.db(`select no_shows from worker_profiles where id = '${w.profile.id}'`)[0].no_shows), 0, "ausencias de la persona");
  });
  const sc = await ctx.sesion({ name: "ens-e-comercio", viewport: "mobile", theme: "light" });
  await ctx.paso("UI · El panel del comercio muestra el turno como «No cubierto» en Terminados", async () => {
    await kit.loginAs(sc.page, com);
    await sc.page.goto("/shifts");
    await sc.page.waitForLoadState("networkidle").catch(() => {});
    await sc.page.waitForTimeout(1200);
    contiene(await texto(sc.page), /No cubierto/i, "el panel no menciona «No cubierto»");
    await sc.shot("e-panel-no-cubierto");
  });
  await ctx.pantallaLimpia(sc, "panel con turnos no cubiertos");
}

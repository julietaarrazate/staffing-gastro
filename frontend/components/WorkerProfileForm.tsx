"use client";

/**
 * «Editar perfil» de quien trabaja: su ficha, por partes. Cada tarjeta dice lo
 * que ya está cargado (o invita a sumar lo que falta) y al tocarla se abre esa
 * parte sola, con su «Guardar». «Disponible» y la foto se guardan al tocarlos.
 * Qué campos tiene cada parte y qué se manda: `lib/perfil-partes.ts`.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { api, NetworkError, TIMEOUT_MESSAGE } from "@/lib/api";
import { getErrorMessage, isNotFound } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import type { WorkerProfile, WorkerSkill } from "@/lib/types";
import ElegirZona from "@/components/ElegirZona";
import { parseSavedCity, type LocationSelection } from "@/components/LocationPicker";
import { PROVINCES } from "@/lib/locations";
import CvUpload, { CvValue } from "@/components/CvUpload";
import { openCv } from "@/lib/cv";
import { saveProfilePart, toWorkerProfileInput, WorkerProfileInput } from "@/lib/worker-profile";
import { Button, ErrorBanner, Skeleton, TextField } from "@/components/ui";
import BotonPaso from "@/components/ui/BotonPaso";
import ParteAbierta from "@/components/profile/ParteAbierta";
import { BloquePerfil, TarjetaDisponible, TarjetaParte } from "@/components/profile/FichaPropia";
import estilos from "@/components/profile/perfil.module.css";
import SelectorPuestos from "@/components/worker/SelectorPuestos";
import { normalizeUserLink } from "@/lib/safe-url";
import { LIMITES } from "@/lib/limites";
import { plural } from "@/lib/format";
import { useAlgoSinEnviar } from "@/lib/sin-enviar";
import {
  guardarBorradoresPerfil,
  leerBorradoresPerfil,
  olvidarGuardado,
  sinLosYaGuardados,
  type BorradoresPerfil,
} from "@/lib/borrador-perfil";
import {
  PARTES,
  TITULO_PARTE,
  abrirBorrador,
  cambiosDe,
  camposDe,
  cvDe,
  despuesDeGuardar,
  sameCv,
  valoresDe,
  type Parte,
  type ParteDeTexto,
  parseYears,
  type Valores,
} from "@/lib/perfil-partes";

export { changedFields, parseYears } from "@/lib/perfil-partes";

/** El CV elegido y todavía sin guardar, con el que había al elegirlo. */
type BorradorCv = { cv: CvValue; base: CvValue };

/** El orden de las tarjetas. */
const TARJETAS: readonly Parte[] = ["oficio", "zona", "sobre", "idiomas", "cv"];

/** El título en tiza de cada parte abierta. */
const TIZA: Record<Parte, string> = {
  zona: "Tu zona",
  oficio: "Tu oficio",
  sobre: "Sobre mí",
  idiomas: "Idiomas y cursos",
  cv: "Tu CV",
};

/** El tope de cada pedido: el mismo que usa `lib/api.ts` para el pase del socket. */
const TOPE_MS = 12_000;
/** Cuánto espera la pantalla, al abrirse, un guardado que sigue en camino. */
const ESPERA_FILA_MS = 3_000;

/**
 * Los guardados van de a uno: cada uno relee el perfil antes de escribir, y dos
 * a la vez se pisarían. La fila es del módulo, no de la pantalla (quien sale y
 * vuelve con un guardado en camino lo espera antes de releer) y de cada cuenta:
 * quien entra con otra no hereda la espera.
 */
const filas = new Map<string, Promise<unknown>>();

/** Partes de texto cuyo último guardado falló, para avisarlo aunque la persona
 *  se haya ido de la pantalla. El CV no: lo elegido queda sólo en memoria y al
 *  volver no hay nada que reintentar. */
const fallas = new Map<string, string>();
const claveFalla = (owner: string | null, parte: Parte) => `${owner ?? ""}:${parte}`;

/** Las fallas que siguen teniendo algo escrito sin guardar. */
function fallasDe(owner: string | null, borradores: BorradoresPerfil): Partial<Record<Parte, string>> {
  const vigentes: Partial<Record<Parte, string>> = {};
  for (const parte of PARTES) {
    const mensaje = fallas.get(claveFalla(owner, parte));
    if (!mensaje || parte === "cv") continue;
    if (Object.keys(cambiosDe(borradores[parte])).length > 0) vigentes[parte] = mensaje;
    else fallas.delete(claveFalla(owner, parte));
  }
  return vigentes;
}

/** ¿El servidor ya tiene lo que se mandó? */
function yaEsta(p: WorkerProfile, cambios: Partial<WorkerProfileInput>): boolean {
  const tiene = toWorkerProfileInput(p);
  return (Object.keys(cambios) as (keyof WorkerProfileInput)[]).every(
    (campo) => JSON.stringify(tiene[campo]) === JSON.stringify(cambios[campo])
  );
}

export default function WorkerProfileForm() {
  const { token, user } = useAuth();
  const nombre = user?.full_name ?? "";
  const owner = user?.id ?? null;
  // `null` después de cargar = todavía no hay perfil (404).
  const [perfil, setPerfil] = useState<WorkerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<Parte | null>(null);
  const [textos, setTextos] = useState<BorradoresPerfil>(() => leerBorradoresPerfil(owner));
  const [borradorCv, setBorradorCv] = useState<BorradorCv | null>(null);
  const [errores, setErrores] = useState<Partial<Record<Parte, string>>>({});
  const [guardando, setGuardando] = useState<Parte | null>(null);
  const [subiendoCv, setSubiendoCv] = useState(false);
  const [errorSubida, setErrorSubida] = useState<string | null>(null);
  const [guardado, setGuardado] = useState(false);
  // Sin perfil todavía, «Disponible» viaja con la primera parte que se guarde.
  // `null` = no lo tocó (queda disponible).
  const [disponibleSinPerfil, setDisponibleSinPerfil] = useState<boolean | null>(null);
  const [disponibleEnViaje, setDisponibleEnViaje] = useState<boolean | null>(null);
  const [errorDisponible, setErrorDisponible] = useState<string | null>(null);
  const [guardandoFoto, setGuardandoFoto] = useState(false);
  const [errorFoto, setErrorFoto] = useState<string | null>(null);
  // La última foto elegida: las anteriores ya no avisan nada.
  const ultimaFoto = useRef(0);
  const existe = useRef(false);
  // El primer guardado puede haber creado el perfil aunque no llegó la respuesta.
  const altaSinRespuesta = useRef(false);

  const recibir = useCallback((p: WorkerProfile) => {
    existe.current = true;
    setPerfil(p);
  }, []);

  const load = useCallback(() => {
    if (!token) return;
    setLoading(true);
    setLoadError(null);
    const fila = filas.get(owner ?? "") ?? Promise.resolve();
    const leer = () => api.get<WorkerProfile>("/workers/me/profile", token, TOPE_MS);
    const aplicar = (p: WorkerProfile) => {
      recibir(p);
      setLoadError(null);
      // Lo escrito que el servidor ya tiene no es un cambio pendiente.
      const borradores = sinLosYaGuardados(leerBorradoresPerfil(owner), p);
      setTextos(borradores);
      setErrores((prev) => ({ ...prev, ...fallasDe(owner, borradores) }));
    };
    let plazo: ReturnType<typeof setTimeout> | undefined;
    const enPlazo = Promise.race([
      fila.then(() => true),
      new Promise<boolean>((listo) => {
        plazo = setTimeout(() => listo(false), ESPERA_FILA_MS);
      }),
    ]);
    enPlazo.then((llego) => {
      clearTimeout(plazo);
      const primera = leer()
        .then(aplicar)
        .catch((err) => {
          // Sólo un 404 real significa "todavía no hay perfil". Cualquier otro
          // error (red, 5xx) NO puede interpretarse como eso: si lo hiciéramos,
          // el próximo guardado haría POST y pisaría un perfil existente.
          if (!isNotFound(err)) setLoadError(getErrorMessage(err, "No pudimos cargar tu perfil"));
        })
        .finally(() => setLoading(false));
      if (llego) return;
      // Se cargó sin esperar el guardado: cuando termine se vuelve a leer,
      // salvo que ya haya otro detrás (ese trae lo suyo).
      const sigue = () => (filas.get(owner ?? "") ?? fila) === fila;
      Promise.all([fila, primera])
        .then(async () => {
          if (!sigue()) return;
          const p = await leer();
          if (sigue()) aplicar(p);
        })
        .catch(() => undefined);
    });
  }, [token, owner, recibir]);

  useEffect(() => {
    load();
  }, [load]);

  const conCambios = (parte: Parte) =>
    parte === "cv"
      ? borradorCv !== null && !sameCv(borradorCv.cv, borradorCv.base)
      : Object.keys(cambiosDe(textos[parte])).length > 0;

  useAlgoSinEnviar(PARTES.some(conCambios));

  // Se recuerda sólo lo que difiere: abrir y cerrar no deja nada.
  useEffect(() => {
    const escritos = Object.fromEntries(
      Object.entries(textos).filter(([, b]) => Object.keys(cambiosDe(b)).length > 0)
    ) as BorradoresPerfil;
    guardarBorradoresPerfil(owner, escritos);
  }, [owner, textos]);

  /** Guarda una parte: sólo sus cambios, encima de lo que tenga el servidor.
   *  `alGuardar` y `alFallar` corren apenas termina, aunque la pantalla ya no
   *  esté. */
  function enviar(
    cambios: Partial<WorkerProfileInput>,
    { alGuardar, alFallar }: { alGuardar?: () => void; alFallar?: (err: unknown) => void } = {}
  ): Promise<WorkerProfile> {
    const cuenta = owner ?? "";
    // El perfil puede existir por un alta anterior: entonces va un PUT, con
    // «Disponible» como lo haya dejado la persona.
    let mandado: Partial<WorkerProfileInput> = cambios;
    const sobreElAlta = () => {
      existe.current = true;
      const elegido = disponibleSinPerfil === null ? {} : { is_available: disponibleSinPerfil };
      mandado = { ...elegido, ...cambios };
      return saveProfilePart(token, mandado, TOPE_MS);
    };
    const mandar = async () => {
      if (existe.current) {
        // El endpoint reemplaza, no parchea, y la foto se sube desde otra
        // pantalla: `saveProfilePart` relee el perfil justo antes de guardar.
        return saveProfilePart(token, cambios, TOPE_MS);
      }
      if (altaSinRespuesta.current) {
        try {
          await api.getFresco<WorkerProfile>("/workers/me/profile", token, TOPE_MS);
          return sobreElAlta();
        } catch (err) {
          if (!isNotFound(err)) throw err;
        }
      }
      // Todavía no hay perfil: no hay nada que preservar.
      const payload: WorkerProfileInput = {
        ...camposDe(valoresDe(null), disponibleSinPerfil ?? true),
        cv_file: null,
        cv_url: null,
        cv_filename: null,
        ...cambios,
        photo_url: null,
        birth_date: null,
      };
      altaSinRespuesta.current = true;
      try {
        return await api.post<WorkerProfile>("/workers/me/profile", payload, token, TOPE_MS);
      } catch (err) {
        // 409: ya estaba creado.
        if ((err as { status?: number }).status !== 409) throw err;
        return sobreElAlta();
      }
    };
    const turno = (filas.get(cuenta) ?? Promise.resolve()).then(async () => {
      try {
        let p: WorkerProfile;
        try {
          p = await mandar();
        } catch (err) {
          if (!(err instanceof NetworkError && err.message === TIMEOUT_MESSAGE)) throw err;
          // Cortado por tiempo, quizá se guardó igual: se relee una sola vez.
          const leido = await api
            .getFresco<WorkerProfile>("/workers/me/profile", token, TOPE_MS)
            .catch(() => null);
          if (leido) recibir(leido);
          if (!leido || !yaEsta(leido, mandado)) throw err;
          p = leido;
        }
        alGuardar?.();
        recibir(p);
        return p;
      } catch (err) {
        alFallar?.(err);
        throw err;
      }
    });
    filas.set(cuenta, turno.catch(() => undefined));
    return turno;
  }

  function sacarError(parte: Parte) {
    fallas.delete(claveFalla(owner, parte));
    setErrores((prev) => ({ ...prev, [parte]: undefined }));
  }

  function abrir(parte: Parte) {
    setGuardado(false);
    if (parte === "cv") {
      setBorradorCv((prev) => (prev && !sameCv(prev.cv, prev.base) ? prev : null));
    } else {
      setTextos((prev) => ({ ...prev, [parte]: abrirBorrador(parte, prev[parte], valoresDe(perfil)) }));
    }
    setAbierta(parte);
  }

  function escribir(parte: ParteDeTexto, cambio: Partial<Valores>) {
    sacarError(parte);
    setTextos((prev) => {
      const b = prev[parte] ?? abrirBorrador(parte, undefined, valoresDe(perfil));
      return { ...prev, [parte]: { base: b.base, valores: { ...b.valores, ...cambio } } };
    });
  }

  function elegirCv(cv: CvValue) {
    sacarError("cv");
    setErrorSubida(null);
    setBorradorCv((prev) => ({ cv, base: prev?.base ?? cvDe(perfil) }));
  }

  async function guardar(parte: Parte) {
    if (guardando || (parte === "cv" && subiendoCv)) return;
    let cambios: Partial<WorkerProfileInput>;
    const enviadoTexto = parte === "cv" ? undefined : textos[parte];
    const enviadoCv = parte === "cv" ? borradorCv : null;
    if (parte !== "cv") {
      cambios = cambiosDe(enviadoTexto);
    } else if (enviadoCv && !sameCv(enviadoCv.cv, enviadoCv.base)) {
      // El archivo subido va como referencia (protegido); el link pegado,
      // aparte. Sólo si la persona tocó el CV (`sameCv`).
      const { cv } = enviadoCv;
      cambios = {
        cv_file: cv.file,
        cv_url: cv.file ? null : normalizeUserLink(cv.url),
        cv_filename: cv.file || cv.url.trim() ? cv.fileName : null,
      };
    } else {
      cambios = {};
    }
    setGuardando(parte);
    setGuardado(false);
    sacarError(parte);
    try {
      await enviar(cambios, {
        alGuardar: () => {
          if (parte !== "cv" && enviadoTexto) olvidarGuardado(owner, parte, enviadoTexto);
        },
        alFallar: (err) => {
          fallas.set(claveFalla(owner, parte), getErrorMessage(err, "No se pudo guardar el perfil"));
        },
      });
      // Lo que se haya escrito o elegido mientras viajaba no se tira.
      if (parte === "cv") {
        setBorradorCv((prev) =>
          !prev || !enviadoCv ? prev : sameCv(prev.cv, enviadoCv.cv) ? null : { cv: prev.cv, base: enviadoCv.cv }
        );
      } else {
        setTextos((prev) => ({ ...prev, [parte]: despuesDeGuardar(prev[parte], enviadoTexto) }));
      }
      sacarError(parte);
      setAbierta((a) => (a === parte ? null : a));
      setGuardado(true);
    } catch (err) {
      setErrores((prev) => ({ ...prev, [parte]: getErrorMessage(err, "No se pudo guardar el perfil") }));
    } finally {
      setGuardando(null);
    }
  }

  async function cambiarDisponible(valor: boolean) {
    if (!existe.current) {
      setDisponibleSinPerfil(valor);
      return;
    }
    if (disponibleEnViaje !== null) return;
    setDisponibleEnViaje(valor);
    setErrorDisponible(null);
    setGuardado(false);
    try {
      await enviar({ is_available: valor });
      setGuardado(true);
    } catch (err) {
      setErrorDisponible(getErrorMessage(err, "No se pudo guardar el cambio"));
    } finally {
      setDisponibleEnViaje(null);
    }
  }

  /** La foto va en la misma fila que el resto, para no pisarse. */
  async function guardarFoto(url: string) {
    const esta = ++ultimaFoto.current;
    setErrorFoto(null);
    setGuardado(false);
    setGuardandoFoto(true);
    try {
      await enviar({ photo_url: url });
      if (esta === ultimaFoto.current) setGuardado(true);
    } catch {
      if (esta === ultimaFoto.current) setErrorFoto("No pudimos guardar tu foto. Probá de nuevo.");
    } finally {
      if (esta === ultimaFoto.current) setGuardandoFoto(false);
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-80 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }

  if (loadError) {
    return <ErrorBanner message={loadError} onRetry={load} />;
  }

  const creando = !perfil && guardando !== null;
  const disponible = disponibleEnViaje ?? perfil?.is_available ?? disponibleSinPerfil ?? true;

  function contenido(parte: Parte) {
    if (parte === "cv") {
      const cv = borradorCv?.cv ?? cvDe(perfil);
      return (
        <CvUpload
          value={cv}
          token={token}
          sinTitulo
          onChange={elegirCv}
          onSubiendo={setSubiendoCv}
          errorSubida={errorSubida}
          onErrorSubida={setErrorSubida}
          onOpen={
            perfil && (cv.file || cv.url) && sameCv(cv, cvDe(perfil))
              ? () => openCv(perfil.id, token)
              : undefined
          }
        />
      );
    }
    const v: Valores = { ...valoresDe(perfil), ...textos[parte]?.valores };
    switch (parte) {
      case "zona":
        return (
          <ElegirZona
            initialCity={v.city}
            onSelect={({ city, latitude, longitude }: LocationSelection) =>
              escribir("zona", { city, latitude, longitude })
            }
          />
        );
      case "oficio":
        return (
          <div>
            <p className={`${estilos.rotulo} mb-2`}>Elegí todo lo que puedas cubrir</p>
            <SelectorPuestos
              conOficio
              etiqueta="Habilidades"
              elegidos={v.skills}
              onAlternar={(puesto: WorkerSkill) =>
                escribir("oficio", {
                  skills: v.skills.includes(puesto)
                    ? v.skills.filter((s) => s !== puesto)
                    : [...v.skills, puesto],
                })
              }
            />
          </div>
        );
      case "sobre":
        return (
          <div>
            <label htmlFor="worker-bio" className="block text-sm text-ink-soft">
              <span className="sr-only">Sobre mí. </span>
              Contá tu experiencia en una o dos líneas — es lo primero que lee el comercio.
            </label>
            <textarea
              id="worker-bio"
              value={v.bio}
              onChange={(e) => escribir("sobre", { bio: e.target.value })}
              rows={5}
              maxLength={LIMITES.bio}
              placeholder="Ej: Mozo con 5 años en cafeterías de especialidad, experiencia en barra y salón."
              className="campo mt-2 w-full rounded-[var(--radius-input)] bg-surface px-3.5 py-2.5 text-sm text-ink outline-none ring-1 ring-line"
            />
          </div>
        );
      case "idiomas":
        return (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-ink-soft">Si son varios, separalos con comas.</p>
            <TextField
              label="Idiomas"
              value={v.languagesText}
              onChange={(t) => escribir("idiomas", { languagesText: t })}
              placeholder="Ej: Español, Inglés"
            />
            <TextField
              label="Certificaciones"
              value={v.certificationsText}
              onChange={(t) => escribir("idiomas", { certificationsText: t })}
              placeholder="Ej: Manipulación de alimentos"
            />
          </div>
        );
    }
  }

  const error = abierta ? errores[abierta] : undefined;

  /** Lo que manda en cada parte, arriba, en el bloque. */
  function bloque(parte: Parte) {
    if (parte !== "zona" && parte !== "oficio") return null;
    const v: Valores = { ...valoresDe(perfil), ...textos[parte]?.valores };
    if (parte === "zona") {
      const elegida = parseSavedCity(v.city);
      return (
        <>
          <p className={estilos.pregunta}>¿Dónde buscás turnos? Con esto te avisamos.</p>
          <div aria-live="polite">
            <p className={estilos.enorme}>{elegida?.localityName ?? (v.city || "Sin elegir")}</p>
            {elegida && <p className={estilos.sub}>{PROVINCES[elegida.provinceIdx].name}</p>}
          </div>
        </>
      );
    }
    // Cero es «sin cargar»: no se muestra un número que nadie puso.
    const anios = parseYears(v.years);
    const poner = (n: number) => escribir("oficio", { years: String(n) });
    const enElPiso = anios <= LIMITES.aniosExperienciaMin;
    const enElTope = anios >= LIMITES.aniosExperienciaMax;
    return (
      <div className={estilos.anios}>
        <BotonPaso
          signo="menos"
          sobreNegro
          aria-label="Un año menos de oficio"
          aria-disabled={enElPiso}
          onClick={() => !enElPiso && poner(anios - 1)}
        />
        <div>
          {/* La cifra también se puede escribir. */}
          <input
            type="text"
            inputMode="numeric"
            maxLength={2}
            aria-label="Años de oficio"
            placeholder="—"
            value={enElPiso ? "" : String(anios)}
            // Lo que se ve es lo que se guarda: sólo números, hasta el tope.
            onChange={(e) => {
              const cifras = e.target.value.replace(/\D/g, "");
              poner(cifras ? parseYears(cifras) : 0);
            }}
            className={estilos.cifraEditable}
          />
          <p className={estilos.sub} aria-hidden>
            años de oficio
          </p>
          <p className="sr-only" aria-live="polite">
            {enElPiso ? "Años sin cargar" : plural(anios, "año de oficio", "años de oficio")}
          </p>
        </div>
        <BotonPaso
          signo="mas"
          sobreNegro
          aria-label="Un año más de oficio"
          aria-disabled={enElTope}
          onClick={() => !enElTope && poner(anios + 1)}
        />
      </div>
    );
  }

  // Una falla con la parte cerrada se avisa en su tarjeta.
  const falloDe = (parte: Parte) =>
    abierta === parte
      ? null
      : errores[parte]
        ? "No se pudo guardar. Tocá para reintentar"
        : parte === "cv" && errorSubida
          ? "No se pudo subir el archivo. Tocá para reintentar"
          : null;

  return (
    <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-12 lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-5 lg:gap-y-4">
      <section className="flex flex-col gap-1.5 lg:col-span-5">
        <h2 className={estilos.rotulo}>{perfil ? "Así te ve el comercio" : "Así te va a ver el comercio"}</h2>
        <BloquePerfil perfil={perfil} nombre={nombre} onFoto={guardarFoto} />
        {guardandoFoto && <p className="text-sm font-semibold text-ink-soft">Guardando tu foto…</p>}
        {errorFoto && (
          <p role="alert" className="break-words text-sm text-danger-text">
            {errorFoto}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-1.5 lg:col-span-7 lg:col-start-6 lg:row-span-2 lg:row-start-1">
        <h2 className={estilos.rotulo}>Tocá lo que quieras cambiar</h2>
        <div className={estilos.tarjetas} data-testid="partes">
          {TARJETAS.map((parte) => {
            const fallo = falloDe(parte);
            return (
              <TarjetaParte key={parte} parte={parte} perfil={perfil} onAbrir={() => abrir(parte)}>
                {guardando === parte ? (
                  <span className={`${estilos.aviso} text-ink-soft`}> Guardando…</span>
                ) : fallo ? (
                  <span className={`${estilos.aviso} text-danger-text`}> {fallo}</span>
                ) : (
                  conCambios(parte) && (
                    <span className={`${estilos.aviso} text-danger-text`}> Tenés cambios sin guardar</span>
                  )
                )}
              </TarjetaParte>
            );
          })}
        </div>
      </section>

      <div className="flex flex-col gap-1.5 lg:col-span-5 lg:col-start-1">
        {/* Con el primer guardado en camino, el valor ya viajó: un toque ahora
            se perdería al responder. */}
        <TarjetaDisponible activa={disponible} onCambiar={cambiarDisponible} apagada={creando} />
        {!perfil && (
          <p className="text-sm text-ink-soft">
            {creando
              ? "Estamos creando tu perfil: en un momento lo podés cambiar."
              : "Se guarda junto con la primera parte que guardes."}
          </p>
        )}
        {errorDisponible && (
          <p role="alert" className="break-words text-sm text-danger-text">
            {errorDisponible}
          </p>
        )}
        <p role="status" className="text-sm font-medium text-success-text">
          {guardado ? "Perfil guardado" : ""}
        </p>
      </div>

      {/* El aviso va fuera de las tarjetas: dentro de un botón, un lector de
          pantalla puede no anunciarlo. */}
      <div role="alert" className="sr-only">
        {PARTES.map((parte) => {
          const fallo = falloDe(parte);
          return fallo ? <p key={parte}>{`${TITULO_PARTE[parte]}: ${fallo}`}</p> : null;
        })}
      </div>

      <ParteAbierta
        abierta={abierta !== null}
        onCerrar={() => setAbierta(null)}
        titulo={abierta ? TITULO_PARTE[abierta] : undefined}
        tiza={abierta ? TIZA[abierta] : undefined}
        bloque={abierta && bloque(abierta)}
        ancha={abierta === "oficio"}
        onGuardar={() => abierta && void guardar(abierta)}
        pie={
          <>
            {error && (
              <p role="alert" className="break-words text-sm text-danger-text">
                {error}
              </p>
            )}
            <Button
              type="submit"
              fullWidth
              loading={guardando !== null && guardando === abierta}
              textoCargando="Guardando…"
              disabled={guardando !== null || (abierta === "cv" && subiendoCv)}
              motivoApagado={abierta === "cv" && subiendoCv ? "Esperá a que termine de subir el archivo." : null}
            >
              Guardar
            </Button>
          </>
        }
      >
        {abierta && contenido(abierta)}
      </ParteAbierta>
    </div>
  );
}

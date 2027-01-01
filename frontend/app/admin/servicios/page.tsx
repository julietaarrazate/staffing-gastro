"use client";

// «Servicios»: lo que vence (cargado a mano, en el almanaque), y qué tan cerca
// está cada servicio externo de su cupo, con el mismo corte que los mails de
// aviso (ADR-0030). El mail de 30 y de 7 días antes de cada vencimiento lo
// manda el backend (`admin/infrastructure/expiration_notice.py`).

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError, SESSION_EXPIRED_CODE, NetworkError } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { noSeSabe } from "@/lib/idempotency";
import { useAuth } from "@/lib/auth-context";
import { useEsCelular, useEsCompu } from "@/lib/use-es-compu";
import {
  clavesDeServicios,
  MARCAS_SUELTAS,
  importeParaEditar,
  leerImporte,
  textoDeUso,
  type Moneda,
  type Repite,
  type Servicio,
  type Servicios,
  type Vencimiento,
} from "@/lib/servicios";
import { Button, ErrorBanner, Modal, Skeleton, TextField, useToast } from "@/components/ui";
import { AdminHeading } from "@/components/admin/AdminStats";
import AlmanaqueVencimientos, { ProximosVencimientos } from "@/components/admin/AlmanaqueVencimientos";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import { BarraDeUso, PastillaSemaforo } from "@/components/admin/SemaforoServicio";
import FichasDeUso from "@/components/admin/FichasDeUso";
import HojaVencimiento, { type Borrador } from "@/components/admin/HojaVencimiento";

const OTRO = "__otro";

// Cuándo se da por muerto un guardado o un borrado: el mismo tope que la
// renovación de la sesión (`lib/auth-context.tsx`). Más largo que un arranque
// en frío del servidor, para no cortar algo que sí llegó.
const TOPE_DE_ESCRITURA_MS = 90_000;
// La relectura de después: con el tope corto de la app (12 s, como `lib/api.ts`).
// Sin él, con el servidor colgado «Guardando…» no se libera.
const TOPE_DE_RELECTURA_MS = 12_000;
const ALTA_SIN_RESPUESTA =
  "El servidor tardó en responder. Fijate en «Próximos» si ya aparece antes de guardar otra vez.";

/** `linaje` sigue a un mismo borrador aunque se cierre, se vuelva a abrir o se edite. */
type Envio = { tipo: "guardar" | "borrar"; linaje: number; borrador: Borrador };

/** Lo que viaja al servidor en un alta o una edición. */
type Cuerpo = Pick<Vencimiento, "servicio" | "concepto" | "vence" | "moneda" | "repite"> & {
  nota: string | null;
  importe: string | null;
};

const claveDeAlta = (v: { servicio: string; concepto: string; vence: string }) =>
  JSON.stringify([v.servicio.trim(), v.concepto.trim(), v.vence]);

// El servidor devuelve «10.00» donde se mandó «10».
const importeComoNumero = (importe: string | number | null | undefined) =>
  importe === null || importe === undefined || importe === "" ? null : Number(importe);

/** ¿El de la lista es lo que se mandó? Con el mismo nombre y fecha puede haber otro. */
const esLoMandado = (v: Vencimiento, c: Cuerpo) =>
  claveDeAlta(v) === claveDeAlta(c) &&
  (v.nota ?? "").trim() === (c.nota ?? "").trim() &&
  importeComoNumero(v.importe) === importeComoNumero(c.importe) &&
  v.moneda === c.moneda &&
  v.repite === c.repite;

const comoBorrador = (v: Vencimiento): Borrador => ({
  id: v.id,
  servicio: v.servicio,
  concepto: v.concepto,
  vence: v.vence,
  nota: v.nota ?? "",
  importe: importeParaEditar(v.importe),
  moneda: v.moneda,
  repite: v.repite,
});

const avisoAMedias = (concepto: string) =>
  `Se guardó «${concepto}». Tus últimos cambios todavía no: tocalo para guardarlos.`;

const sonIguales = (a: Borrador, b: Borrador) => (Object.keys(a) as (keyof Borrador)[]).every((c) => a[c] === b[c]);
const VACIO: Borrador = { id: null, servicio: "", concepto: "", vence: "", nota: "", importe: "", moneda: "USD", repite: "no" };
const CAMPO_DE_LISTA = "campo mt-1 min-h-[44px] w-full px-3.5 text-sm font-medium text-ink";

function TarjetaServicio({ servicio }: { servicio: Servicio }) {
  return (
    <li data-testid={`servicio-${servicio.clave}`} className="py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-base font-bold text-ink">{servicio.nombre}</p>
          <p className="text-sm text-ink-soft">
            {servicio.para_que} · {servicio.plan}
          </p>
        </div>
        <PastillaSemaforo semaforo={servicio.semaforo}>{textoDeUso(servicio.semaforo)}</PastillaSemaforo>
      </div>
      {servicio.mediciones.length > 0 && (
        <div className="mt-3 flex flex-col gap-3">
          {servicio.mediciones.map((medicion) => (
            <BarraDeUso key={medicion.nombre} medicion={medicion} />
          ))}
        </div>
      )}
      {servicio.medido && servicio.mediciones.length === 0 && (
        <p className="mt-2 text-sm text-ink-soft">
          Ahora no se pudo leer el uso. Miralo en su panel.
        </p>
      )}
      {!servicio.medido && <p className="mt-2 text-sm text-ink-soft">{servicio.que_mirar}</p>}
      <a
        href={servicio.panel_url}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2 inline-flex min-h-[40px] items-center text-sm font-semibold text-ink underline underline-offset-2"
      >
        Abrir el panel de {servicio.nombre}
      </a>
    </li>
  );
}

export default function AdminServiciosPage() {
  const { token } = useAuth();
  const toast = useToast();
  const compu = useEsCompu();
  const celular = useEsCelular();
  const [datos, setDatos] = useState<Servicios | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [borrador, setBorrador] = useState<Borrador | null>(null);
  // Lo que se está mandando. Cada envío sabe qué mandó y desde qué borrador.
  const [enviando, setEnviando] = useState<Envio[]>([]);
  const [porBorrar, setPorBorrar] = useState(false);
  const [errorDelFormulario, setErrorDelFormulario] = useState<string | null>(null);

  const cargar = useCallback(async (tope?: number) => {
    if (!token) return;
    try {
      setDatos(await api.getFresco<Servicios>("/admin/servicios", token, tope));
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err, "No se pudo cargar el estado de los servicios"));
    }
  }, [token]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  // Servicios del catálogo (los mismos de «Uso y cupo» y «Se miran a mano»):
  // el vencimiento se elige de la lista; «Otro» deja escribir uno que no esté.
  const nombresDeServicios = (datos?.servicios ?? []).map((s) => s.nombre);
  const [otroServicio, setOtroServicio] = useState(false);

  // La hoja del teléfono suma las marcas sueltas; la lista del diálogo, no.
  const enLaLista = (nombre: string) =>
    nombresDeServicios.includes(nombre) || (celular && MARCAS_SUELTAS.some((m) => m.nombre === nombre));

  // Al cambiar de ancho con un vencimiento abierto, «Otro» se vuelve a decidir.
  const [anchoVisto, setAnchoVisto] = useState(celular);
  if (anchoVisto !== celular) {
    setAnchoVisto(celular);
    if (borrador?.servicio) setOtroServicio(!enLaLista(borrador.servicio));
  }

  // Lo escrito en la hoja y no guardado espera acá mientras dure la visita: la
  // clave es el vencimiento que se editaba, o "" para uno nuevo. Vale igual en
  // los dos anchos (girar el teléfono no lo parte en dos).
  const pendientes = useRef(new Map<string, { borrador: Borrador; otro: boolean; linaje: number }>());
  // Lo abierto viene de la hoja: cerrarlo lo conserva. Un diálogo abierto en la
  // compu, sin nada de la hoja, se descarta al cerrar.
  const deLaHoja = useRef(false);
  const [retomado, setRetomado] = useState(false);
  // Con qué se abrió: cerrar sin haber escrito nada no inventa cambios.
  const abiertoCon = useRef<Borrador | null>(null);
  // Se guardó una parte y quedan cambios: se dice dentro de la hoja.
  const [guardadoAMedias, setGuardadoAMedias] = useState<string | null>(null);
  const [linaje, setLinaje] = useState(0);
  const linajes = useRef(0);
  // Lo que está abierto ahora, para cuando responde un pedido lento.
  const abierto = useRef<{ linaje: number; borrador: Borrador | null }>({ linaje: 0, borrador: null });
  useEffect(() => {
    abierto.current = { linaje, borrador };
    if (celular && borrador) deLaHoja.current = true;
  }, [linaje, borrador, celular]);

  function abrir(inicial: Borrador) {
    const pendiente = pendientes.current.get(inicial.id ?? "");
    const abre = pendiente?.borrador ?? inicial;
    // «Otro» con el nombre todavía vacío no se deduce de lo escrito.
    setOtroServicio(abre.servicio ? !enLaLista(abre.servicio) : (pendiente?.otro ?? false));
    setBorrador(abre);
    abiertoCon.current = abre;
    setGuardadoAMedias(null);
    setRetomado(Boolean(pendiente));
    deLaHoja.current = celular || Boolean(pendiente);
    setLinaje(pendiente?.linaje ?? ++linajes.current);
    setPorBorrar(false);
    setErrorDelFormulario(null);
  }

  // Altas que se mandaron y no contestaron: pueden haber llegado igual. El
  // servidor no reconoce un pedido repetido acá, así que antes de repetir se
  // mira la lista. De cada una: los que ya estaban (para no confundirlos con
  // ella), lo que se mandó y desde qué borrador (`null` si ya se descartó).
  type AltaDudosa = { antes: Set<string>; linaje: number | null; mandados: Cuerpo[]; borrador: Borrador };
  const altasSinRespuesta = useRef(new Map<string, AltaDudosa>());

  /** El de la lista que es esta alta: nuevo y con lo mismo que se mandó. */
  const elQueLlego = (lista: Vencimiento[], alta: AltaDudosa) =>
    lista.find((v) => !alta.antes.has(v.id) && alta.mandados.some((c) => esLoMandado(v, c)));

  /**
   * Al cerrar o descartar un alta que no contestó. Si la lista ya la muestra,
   * la persona la vio: lo que cargue después es otro vencimiento. Si el
   * borrador se pierde, sólo un pedido idéntico cuenta como reintento.
   * Devuelve `true` si el borrador ya está guardado tal cual.
   */
  function soltarAlta(conservaElBorrador: boolean): boolean {
    if (!borrador || borrador.id) return false;
    for (const [clave, alta] of altasSinRespuesta.current) {
      if (alta.linaje !== linaje) continue;
      const aLaVista = Boolean(elQueLlego(datos?.vencimientos ?? [], alta));
      const sinCambios = sonIguales(borrador, alta.borrador);
      if (aLaVista && (sinCambios || !conservaElBorrador)) altasSinRespuesta.current.delete(clave);
      else if (!conservaElBorrador) alta.linaje = null;
      return aLaVista && sinCambios;
    }
    return false;
  }

  /** Cerrar sin guardar ni descartar (la X, Escape, tocar afuera, tirar la hoja). */
  function cerrar() {
    const sinTocar = borrador?.id && abiertoCon.current && sonIguales(borrador, abiertoCon.current);
    const yaGuardado = soltarAlta(deLaHoja.current);
    if (yaGuardado) pendientes.current.delete("");
    if (borrador && deLaHoja.current && !sinTocar && !yaGuardado) {
      const clave = borrador.id ?? "";
      const guardado = datos?.vencimientos.find((v) => v.id === borrador.id);
      // Una edición sin cambios no deja nada pendiente: igual a lo guardado y,
      // si hay algo en viaje, igual también a eso (si fallara, no se pierde).
      const enViaje = enviando.find((e) => e.tipo === "guardar" && e.borrador.id === borrador.id);
      const sinCambios =
        guardado && sonIguales(borrador, comoBorrador(guardado)) && (!enViaje || sonIguales(borrador, enViaje.borrador));
      if (sinCambios) pendientes.current.delete(clave);
      else pendientes.current.set(clave, { borrador, otro: otroServicio, linaje });
    }
    setBorrador(null);
  }

  /** «Descartar» en la hoja, «Cancelar» en el diálogo. */
  function descartar() {
    soltarAlta(false);
    if (borrador) pendientes.current.delete(borrador.id ?? "");
    setBorrador(null);
  }

  const editar = (vencimiento: Vencimiento) => abrir(comoBorrador(vencimiento));

  // Mientras viaja algo de este vencimiento (o un alta, si es uno nuevo), no se
  // manda otra cosa: quedaría creado dos veces, o borrado y guardado a la vez.
  const enViaje = borrador ? enviando.find((e) => e.borrador.id === borrador.id) : undefined;

  /** Un alta que no contestó se repite sin cargarla dos veces: sólo si es el
   *  mismo borrador que sigue abierto, o exactamente lo mismo que se mandó. Con
   *  el mismo nombre y fecha pero otra cosa es otro vencimiento. */
  async function cargarUnaVez(cuerpo: Cuerpo, envio: Envio): Promise<Vencimiento> {
    const clave = claveDeAlta(cuerpo);
    const alta = altasSinRespuesta.current.get(clave);
    const igual = JSON.stringify(cuerpo);
    const reintento =
      alta && (alta.linaje === envio.linaje || alta.mandados.some((c) => JSON.stringify(c) === igual));
    let antes = reintento ? alta.antes : undefined;
    if (antes) {
      // Si la lista no se puede leer, esto falla y no se manda nada.
      const { vencimientos } = await api.getFresco<Servicios>("/admin/servicios", token, TOPE_DE_RELECTURA_MS);
      const llego = elQueLlego(vencimientos, alta!);
      // Ya estaba: se le pone lo último escrito en vez de cargar otro.
      if (llego) {
        // Si esta respuesta también se corta, lo de la lista puede ser esto.
        alta!.mandados.push(cuerpo);
        const puesto = await api.put<Vencimiento>(
          `/admin/servicios/vencimientos/${llego.id}`,
          cuerpo,
          token,
          TOPE_DE_ESCRITURA_MS,
        );
        altasSinRespuesta.current.delete(clave);
        return puesto;
      }
    }
    antes ??= new Set((datos?.vencimientos ?? []).map((v) => v.id));
    try {
      const creado = await api.post<Vencimiento>("/admin/servicios/vencimientos", cuerpo, token, TOPE_DE_ESCRITURA_MS);
      altasSinRespuesta.current.delete(clave);
      return creado;
    } catch (err) {
      if (noSeSabe(err))
        altasSinRespuesta.current.set(clave, {
          antes,
          linaje: envio.linaje,
          mandados: reintento ? [...alta.mandados, cuerpo] : [cuerpo],
          borrador: envio.borrador,
        });
      throw err;
    }
  }

  /**
   * Manda un guardado o un borrado y, si falla, lo dice en la hoja de ese
   * intento. Si esa hoja ya no está a la vista, lo dice en un aviso flotante.
   */
  async function mandar<T>(envio: Envio, pedido: () => Promise<T>, noSePudo: string, alSalirBien: (respuesta: T) => void) {
    setEnviando((lista) => [...lista, envio]);
    try {
      alSalirBien(await pedido());
      await cargar(TOPE_DE_RELECTURA_MS);
    } catch (err) {
      // Un alta cortada por tiempo puede haber llegado igual: repetirla la duplica.
      const altaSinRespuesta =
        envio.tipo === "guardar" && !envio.borrador.id && err instanceof NetworkError && err.timeout;
      if (abierto.current.borrador !== null && abierto.current.linaje === envio.linaje) {
        setErrorDelFormulario(altaSinRespuesta ? ALTA_SIN_RESPUESTA : getErrorMessage(err, noSePudo));
      } else if (!(err instanceof ApiError && err.code === SESSION_EXPIRED_CODE)) {
        // Con la sesión vencida la app ya lleva al ingreso: el aviso lo taparía.
        const que = `«${envio.borrador.concepto}»`;
        const texto = altaSinRespuesta ? `${que}: ${ALTA_SIN_RESPUESTA}` : `${noSePudo} ${que}: ${getErrorMessage(err)}`;
        toast(texto, "error", 12000, true);
      }
      // Aunque haya fallado (o vencido el tiempo) puede haber llegado: la lista lo dice.
      await cargar(TOPE_DE_RELECTURA_MS);
    } finally {
      setEnviando((lista) => lista.filter((e) => e !== envio));
    }
  }

  // `null`: lo escrito no es un importe (el campo lo dice y no se guarda).
  const importeLeido = borrador ? leerImporte(borrador.importe) : "";

  async function guardar(event: FormEvent) {
    event.preventDefault();
    if (!borrador || !token || importeLeido === null || enViaje) return;
    // Importe, moneda y repetición van siempre: lo que el PUT no recibe lo
    // deja como estaba, y acá la persona pudo haberlos vaciado a propósito.
    const cuerpo = {
      servicio: borrador.servicio,
      concepto: borrador.concepto,
      vence: borrador.vence,
      nota: borrador.nota.trim() || null,
      importe: importeLeido || null,
      moneda: borrador.moneda,
      repite: borrador.repite,
    };
    const envio: Envio = { tipo: "guardar", linaje, borrador };
    const enviado = borrador;
    const clave = enviado.id ?? "";
    await mandar(
      envio,
      () =>
        enviado.id
          ? api.put<Vencimiento>(`/admin/servicios/vencimientos/${enviado.id}`, cuerpo, token, TOPE_DE_ESCRITURA_MS)
          : cargarUnaVez(cuerpo, envio),
      "No se pudo guardar",
      (creado) => {
        const id = enviado.id ?? creado.id;
        // Lo que se escribió después de tocar «Guardar» no se pierde: queda como
        // cambios sin guardar de ese vencimiento (uno nuevo ya no es un alta).
        const despues = (b: Borrador) => (sonIguales(b, enviado) ? null : { ...b, id });
        // La lista se pone al día con la respuesta, sin esperar la relectura.
        if (enviado.id && creado?.id)
          setDatos((d) => d && { ...d, vencimientos: d.vencimientos.map((v) => (v.id === creado.id ? creado : v)) });
        let quedanCambios = false;
        const aLaVista = abierto.current.borrador;
        const pendiente = pendientes.current.get(clave);
        // Una edición se reconoce por su `id`; un alta, por el linaje del borrador.
        const esDeEsto = (b: Borrador, suLinaje: number) => suLinaje === envio.linaje || b.id === enviado.id && b.id !== null;
        const sinTocar = aLaVista && abiertoCon.current && sonIguales(aLaVista, abiertoCon.current);
        if (aLaVista && esDeEsto(aLaVista, abierto.current.linaje) && sinTocar && abierto.current.linaje !== envio.linaje) {
          // Reabierta mientras viajaba y sin escribir nada: muestra lo que se guardó.
          pendientes.current.delete(clave);
          abiertoCon.current = { ...enviado, id };
          setBorrador(abiertoCon.current);
        } else if (aLaVista && esDeEsto(aLaVista, abierto.current.linaje)) {
          pendientes.current.delete(clave);
          const resto = despues(aLaVista);
          quedanCambios = resto !== null;
          // Desde ahora se compara con lo que quedó guardado.
          abiertoCon.current = { ...enviado, id };
          setBorrador(resto);
          setRetomado(Boolean(resto));
          setGuardadoAMedias(resto ? avisoAMedias(enviado.concepto) : null);
          setPorBorrar(false);
        } else if (pendiente && esDeEsto(pendiente.borrador, pendiente.linaje)) {
          pendientes.current.delete(clave);
          const resto = despues(pendiente.borrador);
          quedanCambios = resto !== null;
          if (resto) pendientes.current.set(id, { ...pendiente, borrador: resto });
        }
        if (quedanCambios) toast(avisoAMedias(enviado.concepto), "info", 12000);
        else toast("Vencimiento guardado");
      },
    );
  }

  async function borrar() {
    if (!borrador?.id || !token || enViaje) return;
    if (!porBorrar) {
      setPorBorrar(true);
      return;
    }
    const enviado = borrador;
    await mandar(
      { tipo: "borrar", linaje, borrador },
      () => api.del(`/admin/servicios/vencimientos/${enviado.id}`, undefined, token, TOPE_DE_ESCRITURA_MS),
      "No se pudo borrar",
      () => {
        pendientes.current.delete(enviado.id!);
        if (abierto.current.borrador?.id === enviado.id) setBorrador(null);
        toast("Vencimiento borrado");
      },
    );
  }

  const encabezado = (
    <AdminHeading title="Servicios" subtitle="Cuánto lleva usado cada servicio y qué vence pronto." />
  );
  const cargando = datos === null && !error;
  const medidos = (datos?.servicios ?? []).filter((s) => s.medido);
  const aMano = (datos?.servicios ?? []).filter((s) => !s.medido);

  const leyenda = datos && (
    <p className="text-sm text-ink-soft">
      Cerca del tope desde el {datos.aviso_porcentaje} % del cupo y al límite desde el {datos.critico_porcentaje} %:
      en esos dos momentos también llega un mail.
    </p>
  );
  const listaMedidos = cargando ? (
    <Skeleton className="h-48 w-full" />
  ) : (
    <>
      {leyenda}
      <ul className="servicios-compu mt-1 divide-y divide-line">
        {medidos.map((servicio) => (
          <TarjetaServicio key={servicio.clave} servicio={servicio} />
        ))}
      </ul>
    </>
  );
  const listaAMano = cargando ? (
    <Skeleton className="h-32 w-full" />
  ) : (
    <>
      <p className="text-sm text-ink-soft">
        Estos no informan su uso al panel: el aviso de cada uno se configura en su propia página.
      </p>
      <ul className="mt-1 divide-y divide-line">
        {aMano.map((servicio) => (
          <TarjetaServicio key={servicio.clave} servicio={servicio} />
        ))}
      </ul>
    </>
  );
  // Nombre del servicio → su clave del catálogo: de ahí sale el ícono de cada ficha.
  // El servicio de un vencimiento se escribe a mano («render»): se reconoce igual y lleva su ícono.
  const claves = clavesDeServicios(datos?.servicios ?? [], (datos?.vencimientos ?? []).map((v) => v.servicio));
  // Con un backend anterior a este cambio (mientras se publica, o si hubo que
  // volver atrás, ADR-0052) no vienen `hoy` ni las fechas: el almanaque no se
  // dibuja, y el resto de la pantalla sigue andando.
  const conAlmanaque = Boolean(datos?.hoy && datos.almanaque_desde && datos.almanaque_hasta);
  const sinAlmanaque = datos && !conAlmanaque && (
    <p className="tarjeta-suave px-5 py-4 text-sm text-ink-soft" role="status">
      Los vencimientos se están actualizando. Volvé a entrar en un minuto.
    </p>
  );
  const almanaque = datos && conAlmanaque && (
    <AlmanaqueVencimientos
      hoy={datos.hoy}
      desde={datos.almanaque_desde}
      hasta={datos.almanaque_hasta}
      vencimientos={datos.vencimientos}
      claves={claves}
      alEditar={editar}
    />
  );
  const proximos = datos && conAlmanaque && (
    <ProximosVencimientos
      hoy={datos.hoy}
      vencimientos={datos.vencimientos}
      claves={claves}
      alEditar={editar}
      alCargar={() => abrir(VACIO)}
    />
  );

  // En el teléfono, la hoja que sube; desde 768 px, el diálogo.
  const dialogo = celular ? (
    <HojaVencimiento
      borrador={borrador}
      cambiar={setBorrador}
      otro={otroServicio}
      elegirOtro={setOtroServicio}
      catalogo={datos?.servicios ?? []}
      enViaje={enViaje?.tipo ?? null}
      esperaOtro={Boolean(enViaje && !borrador?.id && enViaje.linaje !== linaje)}
      guardadoAMedias={guardadoAMedias}
      porBorrar={porBorrar}
      errorDelServidor={errorDelFormulario}
      retomado={retomado}
      alCerrar={cerrar}
      alDescartar={descartar}
      alGuardar={guardar}
      alBorrar={borrar}
    />
  ) : (
    <Modal
      open={borrador !== null}
      onClose={cerrar}
      title={borrador?.id ? "Editar vencimiento" : "Cargar vencimiento"}
    >
      {borrador && (
        <form onSubmit={guardar} className="mt-3 flex flex-col gap-3">
          {/* Sólo si se viene de la hoja (se giró el teléfono). */}
          {retomado && borrador.id && (
            <p role="status" className="text-sm font-semibold text-ink">
              {guardadoAMedias ?? "Tenés cambios sin guardar. «Cancelar» los descarta."}
            </p>
          )}
          <label className="block text-sm font-medium text-ink">
            Servicio
            <select
              name="servicio"
              required
              value={otroServicio ? OTRO : borrador.servicio}
              onChange={(e) => {
                if (e.target.value === OTRO) {
                  setOtroServicio(true);
                  setBorrador({ ...borrador, servicio: "" });
                } else {
                  setOtroServicio(false);
                  setBorrador({ ...borrador, servicio: e.target.value });
                }
              }}
              className={CAMPO_DE_LISTA}
            >
              <option value="" disabled>
                Elegí un servicio
              </option>
              {nombresDeServicios.map((nombre) => (
                <option key={nombre} value={nombre}>
                  {nombre}
                </option>
              ))}
              <option value={OTRO}>Otro</option>
            </select>
          </label>
          {otroServicio && (
            <TextField
              label="¿Cuál?"
              name="servicio-otro"
              placeholder="NIC Argentina"
              value={borrador.servicio}
              onChange={(servicio) => setBorrador({ ...borrador, servicio })}
              maxLength={60}
              required
            />
          )}
          <TextField
            label="Qué vence"
            name="concepto"
            placeholder="Dominio oido.com.ar"
            value={borrador.concepto}
            onChange={(concepto) => setBorrador({ ...borrador, concepto })}
            maxLength={120}
            required
          />
          <TextField
            label="Fecha de vencimiento"
            name="vence"
            type="date"
            value={borrador.vence}
            onChange={(vence) => setBorrador({ ...borrador, vence })}
            min="2020-01-01"
            max="2100-12-31"
            required
          />
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] items-start gap-3">
            <TextField
              label="Importe (opcional)"
              name="importe"
              inputMode="decimal"
              placeholder="7,50"
              value={borrador.importe}
              onChange={(importe) => setBorrador({ ...borrador, importe })}
              maxLength={20}
              error={importeLeido === null ? "Escribilo con números, por ejemplo 7,50." : undefined}
            />
            <label className="block text-sm font-medium text-ink">
              Moneda
              <select
                name="moneda"
                value={borrador.moneda}
                onChange={(e) => setBorrador({ ...borrador, moneda: e.target.value as Moneda })}
                className={CAMPO_DE_LISTA}
              >
                <option value="USD">Dólares</option>
                <option value="ARS">Pesos</option>
              </select>
            </label>
          </div>
          <label className="block text-sm font-medium text-ink">
            Se repite
            <select
              name="repite"
              value={borrador.repite}
              onChange={(e) => setBorrador({ ...borrador, repite: e.target.value as Repite })}
              className={CAMPO_DE_LISTA}
            >
              <option value="no">No</option>
              <option value="mensual">Todos los meses</option>
              <option value="anual">Todos los años</option>
            </select>
          </label>
          <TextField
            label="Nota (opcional)"
            name="nota"
            placeholder="Cómo se renueva, dónde se paga"
            value={borrador.nota}
            onChange={(nota) => setBorrador({ ...borrador, nota })}
            maxLength={300}
          />
          {errorDelFormulario && <ErrorBanner message={errorDelFormulario} />}
          <Button type="submit" fullWidth disabled={Boolean(enViaje)}>
            {enViaje?.tipo !== "guardar"
              ? "Guardar"
              : !borrador.id && enViaje.linaje !== linaje
                ? "Esperando el anterior…"
                : "Guardando…"}
          </Button>
          {borrador.id && (
            <Button variant="danger" fullWidth disabled={Boolean(enViaje)} onClick={borrar}>
              {enViaje?.tipo === "borrar" ? "Borrando…" : porBorrar ? "Sí, borrar" : "Borrar"}
            </Button>
          )}
          <Button variant="surface" fullWidth onClick={descartar}>
            Cancelar
          </Button>
        </form>
      )}
    </Modal>
  );

  if (compu) {
    return (
      <div className="admin-grilla admin-grilla-alta">
        {encabezado}
        {error && (
          <div className="admin-c12">
            <ErrorBanner message={error} onRetry={() => cargar()} />
          </div>
        )}
        <TarjetaAdmin titulo="Uso y cupo" className="admin-c7" testId="servicios-medidos">
          {listaMedidos}
        </TarjetaAdmin>
        <div className="admin-c5 flex flex-col gap-[inherit]">
          <div className="flex flex-col gap-[inherit]" data-testid="servicios-vencimientos">
            {cargando && <Skeleton className="h-[560px] w-full" />}
            {almanaque}
            {sinAlmanaque}
            {proximos && <TarjetaAdmin>{proximos}</TarjetaAdmin>}
          </div>
          <TarjetaAdmin titulo="Se miran a mano" testId="servicios-a-mano">
            {listaAMano}
          </TarjetaAdmin>
        </div>
        {dialogo}
      </div>
    );
  }
  return (
    <div>
      {encabezado}
      {error && (
        <div className="mt-4">
          <ErrorBanner message={error} onRetry={() => cargar()} />
        </div>
      )}
      {/* En el celular, primero lo que vence: el almanaque y los próximos (Julieta, 2026-12-26). */}
      <div className="mt-5 max-md:mt-2" data-testid="servicios-vencimientos">
        {cargando && <Skeleton className="h-[560px] w-full max-md:h-[410px]" />}
        {almanaque}
        {sinAlmanaque}
        {proximos && <div className="mt-6 px-1 max-md:mt-2">{proximos}</div>}
      </div>
      {/* En el teléfono, una ficha por servicio y el detalle en su hoja (Julieta, 2026-12-26). */}
      {celular ? (
        <FichasDeUso datos={datos} cargando={cargando} />
      ) : (
        <>
          <section className="tarjeta-suave mt-6 px-5 py-4" data-testid="servicios-medidos">
            <h2 className="text-lg font-extrabold text-ink">Uso y cupo</h2>
            <div className="mt-2">{listaMedidos}</div>
          </section>
          <section className="tarjeta-suave mt-4 px-5 py-4" data-testid="servicios-a-mano">
            <h2 className="text-lg font-extrabold text-ink">Se miran a mano</h2>
            <div className="mt-2">{listaAMano}</div>
          </section>
        </>
      )}
      {dialogo}
    </div>
  );
}

"use client";

// «Servicios»: qué tan cerca está cada servicio externo de su cupo, con el
// mismo corte que los mails de aviso (ADR-0030), y lo que vence, cargado a
// mano. El mail de 30 y de 7 días antes lo manda el backend
// (`admin/infrastructure/expiration_notice.py`).

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/errors";
import { useAuth } from "@/lib/auth-context";
import { useEsCompu } from "@/lib/use-es-compu";
import {
  cuandoVence,
  fechaCorta,
  textoDeUso,
  type Servicio,
  type Servicios,
  type Vencimiento,
} from "@/lib/servicios";
import { Button, EmptyState, ErrorBanner, Modal, Skeleton, TextField, useToast } from "@/components/ui";
import { CalendarIcon, PencilIcon, PlusIcon } from "@/components/icons";
import { AdminHeading } from "@/components/admin/AdminStats";
import { TarjetaAdmin } from "@/components/admin/CompuAdmin";
import { BarraDeUso, PastillaSemaforo } from "@/components/admin/SemaforoServicio";

type Borrador = { id: string | null; servicio: string; concepto: string; vence: string; nota: string };

const OTRO = "__otro";
const VACIO: Borrador = { id: null, servicio: "", concepto: "", vence: "", nota: "" };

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

function FilaVencimiento({ vencimiento, onEditar }: { vencimiento: Vencimiento; onEditar: () => void }) {
  return (
    <li className="flex items-start justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">
          {vencimiento.servicio}: {vencimiento.concepto}
        </p>
        <p className="mt-0.5 text-sm text-ink-soft">{fechaCorta(vencimiento.vence)}</p>
        {vencimiento.nota && <p className="mt-0.5 break-words text-sm text-ink-soft">{vencimiento.nota}</p>}
        <div className="mt-1.5">
          <PastillaSemaforo semaforo={vencimiento.semaforo}>{cuandoVence(vencimiento.dias)}</PastillaSemaforo>
        </div>
      </div>
      <Button
        size="sm"
        variant="surface"
        className="shrink-0 whitespace-nowrap"
        leftIcon={<PencilIcon size={16} />}
        onClick={onEditar}
        aria-label={`Editar ${vencimiento.concepto}`}
      >
        Editar
      </Button>
    </li>
  );
}

export default function AdminServiciosPage() {
  const { token } = useAuth();
  const toast = useToast();
  const compu = useEsCompu();
  const [datos, setDatos] = useState<Servicios | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [borrador, setBorrador] = useState<Borrador | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [porBorrar, setPorBorrar] = useState(false);
  const [errorDelFormulario, setErrorDelFormulario] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    if (!token) return;
    try {
      setDatos(await api.getFresco<Servicios>("/admin/servicios", token));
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

  function abrir(inicial: Borrador) {
    setOtroServicio(inicial.servicio !== "" && !nombresDeServicios.includes(inicial.servicio));
    setBorrador(inicial);
    setPorBorrar(false);
    setErrorDelFormulario(null);
  }

  async function guardar(event: FormEvent) {
    event.preventDefault();
    if (!borrador || !token) return;
    setGuardando(true);
    const cuerpo = {
      servicio: borrador.servicio,
      concepto: borrador.concepto,
      vence: borrador.vence,
      nota: borrador.nota.trim() || null,
    };
    try {
      if (borrador.id) await api.put(`/admin/servicios/vencimientos/${borrador.id}`, cuerpo, token);
      else await api.post("/admin/servicios/vencimientos", cuerpo, token);
      setBorrador(null);
      toast("Vencimiento guardado");
      await cargar();
    } catch (err) {
      setErrorDelFormulario(getErrorMessage(err, "No se pudo guardar"));
    } finally {
      setGuardando(false);
    }
  }

  async function borrar() {
    if (!borrador?.id || !token) return;
    if (!porBorrar) {
      setPorBorrar(true);
      return;
    }
    setGuardando(true);
    try {
      await api.del(`/admin/servicios/vencimientos/${borrador.id}`, undefined, token);
      setBorrador(null);
      toast("Vencimiento borrado");
      await cargar();
    } catch (err) {
      setErrorDelFormulario(getErrorMessage(err, "No se pudo borrar"));
    } finally {
      setGuardando(false);
    }
  }

  const encabezado = (
    <AdminHeading title="Servicios" subtitle="Cuánto lleva usado cada servicio y qué vence pronto." />
  );
  const cargando = datos === null && !error;
  const medidos = (datos?.servicios ?? []).filter((s) => s.medido);
  const aMano = (datos?.servicios ?? []).filter((s) => !s.medido);

  const leyenda = datos && (
    <p className="text-sm text-ink-soft">
      Amarillo desde el {datos.aviso_porcentaje} % del cupo y rojo desde el {datos.critico_porcentaje} %:
      en esos dos momentos también llega un mail.
    </p>
  );
  const listaMedidos = cargando ? (
    <Skeleton className="h-48 w-full" />
  ) : (
    <>
      {leyenda}
      <ul className="mt-1 divide-y divide-line">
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
  const botonCargar = (
    <Button size="sm" leftIcon={<PlusIcon size={16} />} onClick={() => abrir(VACIO)}>
      Cargar vencimiento
    </Button>
  );
  const listaVencimientos = cargando ? (
    <Skeleton className="h-24 w-full" />
  ) : datos && datos.vencimientos.length === 0 ? (
    <EmptyState
      icon={<CalendarIcon size={22} />}
      title="Todavía no hay vencimientos"
      subtitle="Cargá el dominio, una renovación anual o el fin de una prueba gratis. Llega un mail 30 y 7 días antes."
    />
  ) : (
    <>
      <p className="text-sm text-ink-soft">Llega un mail 30 y 7 días antes de cada fecha.</p>
      <ul className="mt-1 divide-y divide-line">
        {(datos?.vencimientos ?? []).map((vencimiento) => (
          <FilaVencimiento
            key={vencimiento.id}
            vencimiento={vencimiento}
            onEditar={() =>
              abrir({
                id: vencimiento.id,
                servicio: vencimiento.servicio,
                concepto: vencimiento.concepto,
                vence: vencimiento.vence,
                nota: vencimiento.nota ?? "",
              })
            }
          />
        ))}
      </ul>
    </>
  );

  const dialogo = (
    <Modal
      open={borrador !== null}
      onClose={() => setBorrador(null)}
      title={borrador?.id ? "Editar vencimiento" : "Cargar vencimiento"}
    >
      {borrador && (
        <form onSubmit={guardar} className="mt-3 flex flex-col gap-3">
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
              className="campo mt-1 min-h-[44px] w-full px-3.5 text-sm font-medium text-ink"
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
          <TextField
            label="Nota (opcional)"
            name="nota"
            placeholder="Cómo se renueva, cuánto sale"
            value={borrador.nota}
            onChange={(nota) => setBorrador({ ...borrador, nota })}
            maxLength={300}
          />
          {errorDelFormulario && <ErrorBanner message={errorDelFormulario} />}
          <Button type="submit" fullWidth loading={guardando}>
            Guardar
          </Button>
          {borrador.id && (
            <Button variant="danger" fullWidth disabled={guardando} onClick={borrar}>
              {porBorrar ? "Sí, borrar" : "Borrar"}
            </Button>
          )}
          <Button variant="surface" fullWidth disabled={guardando} onClick={() => setBorrador(null)}>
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
            <ErrorBanner message={error} onRetry={cargar} />
          </div>
        )}
        <TarjetaAdmin titulo="Uso y cupo" className="admin-c7" testId="servicios-medidos">
          {listaMedidos}
        </TarjetaAdmin>
        <div className="admin-c5 flex flex-col gap-[inherit]">
          <TarjetaAdmin titulo="Vencimientos" cola={botonCargar} testId="servicios-vencimientos">
            {listaVencimientos}
          </TarjetaAdmin>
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
          <ErrorBanner message={error} onRetry={cargar} />
        </div>
      )}
      {/* En el celular primero lo que se mira (el uso); cargar un vencimiento, después. */}
      <section className="tarjeta-suave mt-5 px-5 py-4" data-testid="servicios-medidos">
        <h2 className="text-lg font-extrabold text-ink">Uso y cupo</h2>
        <div className="mt-2">{listaMedidos}</div>
      </section>
      <section className="tarjeta-suave mt-4 px-5 py-4" data-testid="servicios-vencimientos">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold text-ink">Vencimientos</h2>
          {botonCargar}
        </div>
        <div className="mt-2">{listaVencimientos}</div>
      </section>
      <section className="tarjeta-suave mt-4 px-5 py-4" data-testid="servicios-a-mano">
        <h2 className="text-lg font-extrabold text-ink">Se miran a mano</h2>
        <div className="mt-2">{listaAMano}</div>
      </section>
      {dialogo}
    </div>
  );
}

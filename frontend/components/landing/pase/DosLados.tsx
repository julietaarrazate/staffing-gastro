"use client";

import { useEffect, useRef, useState } from "react";
import { CAMBIO_DE_ZONA } from "./barra";
import { NecesitoPersonal, QuieroTrabajar } from "./Botones";
import { PEDIDO, PERFILES, TURNOS, distancia } from "./datos";
import { elegirLado, useLado, type Lado } from "./estadoLado";
import { Fila, usePasada } from "./Pasada";

const ZONA: Record<Lado, string> = { local: "blanco", trabajo: "oscuro" };

/**
 * Las dos cosas que hace Oído, una detrás de la otra y con la misma jerarquía: una frase sola en el centro y, por
 * detrás, las tarjetas que pasan con el scroll (`Pasada`). Primero las del lado que se eligió en `MapaEnVivo`; cuando se
 * fueron todas cambian la frase y el color, y las del otro vuelven en sentido contrario. El lado del local va en blanco y el de quien trabaja, en
 * negro, igual que en `MapaEnVivo`. Al final quedan los dos botones (Julieta, 2026-12-23).
 *
 * Hasta el 2026-12-23 el lado lo cambiaba una pastilla acá mismo: se fue a `MapaEnVivo`, que es donde se explica qué hace
 * Oído, y con ella el riesgo de que alguien no viera el otro lado por no tocarla.
 *
 * Los dos lados salen en el HTML del servidor, cada uno con su frase, su lista escrita y sus tarjetas. Sin JavaScript,
 * con «reducir movimiento» o si no entran, quedan así: uno debajo del otro, quietos. `/#como` y `/#trabajar` siguen
 * andando; con la segunda, las tarjetas arrancan por ese lado.
 */
export default function DosLados() {
  const primero = useLado();
  const pista = useRef<HTMLDivElement>(null);
  const [aLaVista, setALaVista] = useState<Lado>("local");
  usePasada(pista, primero, setALaVista);

  useEffect(() => {
    elegirLado(window.location.hash === "#trabajar" ? "trabajo" : "local");
  }, []);
  // El encabezado va sobre esta sección: que tome el color nuevo.
  useEffect(() => {
    window.dispatchEvent(new Event(CAMBIO_DE_ZONA));
  }, [aLaVista]);

  return (
    <div data-pase-lados={aLaVista} data-nav={ZONA[aLaVista]} className="relative z-10 w-full">
      <div ref={pista} className="pase-pasada">
        <div className="pase-pasada-fijo">
          <section id="como" aria-labelledby="como-titulo" data-lado="local" data-nav={ZONA.local} className="pase-pasada-lado">
            <div className="pase-pasada-frase">
              <h2 id="como-titulo">
                Personal gastronómico verificado, <span>cerca de tu local</span>
              </h2>
              <ul className="sr-only">
                <li>
                  Pedís «{PEDIDO.split(",")[0]}» y se postulan {PERFILES.length} personas
                </li>
                {PERFILES.map((p) => (
                  <li key={p.nombre}>
                    {p.nombre}, {p.puesto.toLowerCase()}, {distancia(p.metros)}, {p.nota} en {p.turnos} turnos
                  </li>
                ))}
                <li>Quien toma tu turno tiene la identidad verificada</li>
                <li>Elegís vos, Lucía confirma y el turno queda cubierto</li>
              </ul>
            </div>
            <Fila de="local" />
          </section>
          <section id="trabajar" aria-labelledby="trabajar-titulo" data-lado="trabajo" data-nav={ZONA.trabajo} className="pase-pasada-lado">
            <div className="pase-pasada-frase">
              <h2 id="trabajar-titulo">
                Encontrá trabajo en gastronomía, <span>por turno y cerca tuyo</span>
              </h2>
              <ul className="sr-only">
                {TURNOS.map((x, i) => (
                  <li key={i}>
                    {x.puesto} en {x.local}. {x.cuando}, {x.pago}, {distancia(x.metros)}
                  </li>
                ))}
              </ul>
            </div>
            <Fila de="trabajo" />
          </section>
        </div>
        {/* Suben con el scroll y se acomodan debajo de la frase cuando ya pasaron todas las tarjetas. */}
        <div className="pase-pasada-boton">
          <NecesitoPersonal cta="como" />
          <QuieroTrabajar cta="trabajar" tono={aLaVista === "trabajo" ? "claro" : "oscuro"} />
        </div>
      </div>
    </div>
  );
}

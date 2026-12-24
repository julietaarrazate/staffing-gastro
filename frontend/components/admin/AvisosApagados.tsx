"use client";

// Portada de la administración: si este aparato tiene los avisos apagados, lo
// dice y lleva a prenderlos (ADR-0054). «No cobré», soporte y un turno sin
// gente cerca avisan en el momento sólo a quien los tiene prendidos; si no,
// quedan en la campana y, cuando el cupo alcanza, por mail. Es una línea y no
// un pedido que tape la pantalla: prenderlos es una decisión de cada aparato.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useCapacidad } from "@/lib/capacidades";
import { getCurrentPushSubscription } from "@/lib/push";

export default function AvisosApagados() {
  const { listo, estado, plataforma } = useCapacidad("avisos");
  const [apagados, setApagados] = useState(false);

  useEffect(() => {
    if (!listo) return;
    let vivo = true;
    getCurrentPushSubscription()
      .then((suscripcion) => vivo && setApagados(!suscripcion))
      // Sin poder leerlo no se afirma nada.
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [listo]);

  // Sin conexión o sin forma de tenerlos (un navegador que no los trae), no hay nada que ofrecer.
  // En iPhone sí: Ajustes explica que hay que agregar Oído a la pantalla de inicio.
  const sinSalida = estado === "sin_conexion" || (estado === "sin_soporte" && plataforma !== "iphone");
  if (!apagados || sinSalida) return null;
  return (
    <p className="admin-c12 mb-3 px-1 text-sm text-ink-soft" data-testid="avisos-apagados">
      {plataforma === "compu" ? "En esta compu" : "En este teléfono"} los avisos están apagados.{" "}
      <Link href="/profile/settings" className="font-semibold text-ink underline">
        Prenderlos
      </Link>
    </p>
  );
}

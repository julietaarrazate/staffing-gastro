"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { setPerfilFaltanteHandler } from "@/lib/perfil-faltante";
import { bienvenidaHref } from "@/lib/safe-next";
import { Button, Modal } from "@/components/ui";

/**
 * Quien cortó el alta antes de crear su perfil y toca «Postularme» (en Inicio,
 * Buscar, Mapa, Guardados o el turno): en vez del error del servidor, qué falta
 * y el botón para completarlo, que al terminar vuelve a ese turno. Lo dispara
 * `enviarPostulacion`; donde ya se sabe de entrada va `PerfilFaltanteCard`.
 */
export default function PerfilSinTerminar() {
  const router = useRouter();
  const [turno, setTurno] = useState<string | null>(null);

  useEffect(() => {
    setPerfilFaltanteHandler(setTurno);
    return () => setPerfilFaltanteHandler(null);
  }, []);

  return (
    <Modal open={turno !== null} onClose={() => setTurno(null)} title="Te falta completar tu perfil">
      <div data-testid="aviso-perfil-sin-terminar">
        <p className="text-sm text-ink-soft">
          Para postularte completá tu zona y tus oficios. Al terminar volvés a este turno.
        </p>
        <div className="mt-5 flex flex-col gap-2">
          <Button
            fullWidth
            onClick={() => {
              setTurno(null);
              router.push(bienvenidaHref(turno));
            }}
          >
            Completar mi perfil
          </Button>
          <Button variant="ghost" fullWidth onClick={() => setTurno(null)}>
            Ahora no
          </Button>
        </div>
      </div>
    </Modal>
  );
}

import PaginaPublica, { Puntos, Seccion } from "@/components/publicas/PaginaPublica";
import { COMO_FUNCIONA, metadataDe } from "@/lib/paginas-publicas";

export const metadata = metadataDe(COMO_FUNCIONA);

export default function ComoFuncionaPage() {
  return (
    <PaginaPublica pagina={COMO_FUNCIONA}>
      <Seccion>
        <p>
          Oído es una plataforma argentina que conecta locales gastronómicos con personas que trabajan en
          gastronomía. Funciona en la Ciudad de Buenos Aires.
        </p>
      </Seccion>
      <Seccion titulo="Para el local, en cuatro pasos">
        <Puntos
          numerada
          items={[
            [
              "Publicás el turno.",
              "Elegís el puesto, el día, el horario y el pago. También lo podés escribir como lo dirías («necesito un mozo el sábado a la noche») y Oído completa los datos.",
            ],
            [
              "Les llega a quienes están cerca.",
              "Las personas que trabajan en ese puesto y están en la zona reciben el aviso y se postulan.",
            ],
            [
              "Elegís a quién sumar.",
              "Ves el perfil, las reseñas y la puntualidad de cada persona. Elegís a una y esa persona confirma.",
            ],
            [
              "Si alguien no viene,",
              "lo marcás como ausente y elegís a otra de las que se postularon, sin publicar de nuevo.",
            ],
          ]}
        />
      </Seccion>
      <Seccion titulo="Para quien trabaja">
        <p>
          Te creás el perfil, tildás tus puestos y tu zona, y te llegan los turnos cerca tuyo. Te postulás a los que
          te sirven y, si te eligen, confirmás. Para trabajar no se paga nada.
        </p>
      </Seccion>
      <Seccion titulo="Qué hace Oído y qué no">
        <Puntos
          items={[
            ["Conecta y avisa.", "No es una agencia ni el empleador: cada turno lo acuerdan el local y la persona."],
            [
              "El local le paga directo a quien trabaja.",
              "Oído no cobra comisión por turno ni pasa la plata por el medio.",
            ],
            [
              "Quien trabaja puede verificar su identidad y el local, su comercio.",
              "La verificación se ve en el perfil.",
            ],
          ]}
        />
      </Seccion>
    </PaginaPublica>
  );
}

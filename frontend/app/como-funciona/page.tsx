import PaginaPublica, { Puntos, Seccion } from "@/components/publicas/PaginaPublica";
import { COMO_FUNCIONA, metadataDe } from "@/lib/paginas-publicas";

export const metadata = metadataDe(COMO_FUNCIONA);

export default function ComoFuncionaPage() {
  return (
    <PaginaPublica pagina={COMO_FUNCIONA}>
      <Seccion>
        <p>
          Oído es una plataforma argentina de trabajo eventual gastronómico que conecta establecimientos con personas
          capacitadas para cubrir turnos. Su funcionamiento permite publicar búsquedas, recibir postulaciones y
          seleccionar personal desde un mismo lugar.
        </p>
        <p>Actualmente, opera en la Ciudad de Buenos Aires.</p>
      </Seccion>
      <Seccion titulo="Para los locales">
        <p>Cubrir un turno, en cuatro pasos.</p>
        <Puntos
          numerada
          items={[
            [
              "Publicá una búsqueda.",
              "Indicá el puesto, la fecha, el horario y la remuneración. También podés describir la necesidad en lenguaje natural y Oído completa los datos.",
            ],
            [
              "Recibí postulaciones.",
              "La búsqueda se distribuye entre trabajadores de ese puesto que se encuentran en la zona.",
            ],
            [
              "Seleccioná al profesional.",
              "Consultá su perfil, antecedentes de puntualidad, reseñas y estado de verificación antes de elegir.",
            ],
            [
              "Gestioná una alternativa.",
              "Si la persona seleccionada no se presenta, podés marcar la ausencia y elegir a otra persona postulada, sin volver a publicar el turno.",
            ],
          ]}
        />
      </Seccion>
      <Seccion titulo="Para quienes trabajan en gastronomía">
        <p>
          Creá tu perfil profesional, seleccioná los puestos en los que tenés experiencia e indicá tu zona de trabajo.
          Recibí oportunidades acordes a tu perfil, postulate a los turnos que te interesen y confirmá cuando un
          establecimiento te seleccione.
        </p>
        <p>El registro y el uso de Oído para trabajadores son gratuitos.</p>
      </Seccion>
      <Seccion titulo="El funcionamiento de Oído">
        <Puntos
          items={[
            [
              "Una plataforma de conexión:",
              "Oído facilita el contacto entre establecimientos y trabajadores. No funciona como agencia de empleo ni es el empleador.",
            ],
            [
              "Acuerdo directo:",
              "el establecimiento y el trabajador acuerdan las condiciones del turno y realizan el pago directamente.",
            ],
            [
              "Información para decidir:",
              "los perfiles pueden incluir reseñas, historial de puntualidad y verificaciones de identidad o comercio.",
            ],
          ]}
        />
      </Seccion>
    </PaginaPublica>
  );
}

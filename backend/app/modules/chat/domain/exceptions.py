"""Excepciones del dominio de chat."""


class ChatError(Exception):
    """Excepción base del módulo chat."""


class ConversationNotFoundError(ChatError):
    """No existe una conversación accesible para el turno y usuario dados.

    Se usa también cuando el usuario no es participante del turno: no se
    distingue "no existe" de "no es tuyo" (no-disclosure).
    """


class EmptyMessageError(ChatError):
    """No se puede enviar un mensaje vacío."""


class ConversationClosedError(ChatError):
    """La conversación existe y se puede leer, pero ya no admite mensajes
    (turno cancelado, sin cubrir, o terminado hace mucho)."""


class MessageNotAllowedError(ChatError):
    """El mensaje no cumple lo que se puede escribir en el chat de un turno
    (ver `content_policy`). `motivo` es estable: `largo`, `link`,
    `contacto_antes_de_asignar` o `contenido`."""

    def __init__(self, motivo: str) -> None:
        super().__init__(motivo)
        self.motivo = motivo

"""Objetos de valor del dominio de identidad."""

from enum import Enum


class UserRole(str, Enum):
    """Roles del sistema, según el spec de Oído.

    - WORKER (Trabajador): mozo, bartender, runner, cocinero, etc.
    - EMPLOYER (Empleador): dueño, encargado, gerente, organizador, catering.
    - ADMIN (Administrador): moderación, verificación, soporte.
    """

    WORKER = "worker"
    EMPLOYER = "employer"
    ADMIN = "admin"


class UserStatus(str, Enum):
    """Estado de la cuenta de usuario."""

    ACTIVE = "active"
    SUSPENDED = "suspended"
    DELETED = "deleted"


# Versión vigente de /terminos y /privacidad, la que se registra cuando
# alguien las acepta al crear su cuenta (`TermsAcceptance`). Se sube en el
# MISMO cambio que edita el texto de cualquiera de las dos páginas: si no, el
# registro diría que la persona aceptó una versión que no fue la que leyó.
# Formato año-mes, igual que la "Última actualización" que muestran las
# páginas (`frontend/lib/legal.ts`).
LEGAL_TERMS_VERSION = "2026-12-19-1"

# Lo que guarda `users.hashed_password` en una cuenta sin contraseña propia:
# las creadas con Google, las invitadas y las reclamadas con Google (ADR-0040).
# No es un hash y nunca se le pasa a bcrypt: el ingreso la reconoce antes,
# hace el mismo trabajo que con un email que no existe y rechaza. «¿Olvidaste
# tu contraseña?» la reemplaza por un hash de verdad. La columna es `NOT
# NULL`, así que no hace falta migración. Sólo ASCII.
#
# Hasta el 2026-12-16 estas cuentas guardaban el hash bcrypt de una clave al
# azar que nadie conocía: mismo efecto, a un cuarto de segundo de CPU por
# alta. Las que ya existen conservan ese hash y siguen funcionando igual.
NO_PASSWORD_HASH = "!sin-clave"


class TermsAcceptanceChannel(str, Enum):
    """Desde dónde se aceptaron los términos: al crear la cuenta (con email o
    con Google) o, con la cuenta ya creada, al aceptar una versión nueva desde
    la app."""

    EMAIL = "email"
    GOOGLE = "google"
    APP = "app"


class AdminDemotion(str, Enum):
    """Cómo terminó un pedido de quitar el rol de administrador."""

    DONE = "done"
    NOT_ADMIN = "not_admin"
    LAST_ADMIN = "last_admin"

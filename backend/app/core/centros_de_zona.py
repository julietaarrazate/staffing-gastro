"""Los centros de barrio y de ciudad que ofrece el selector «Cargala a mano».

Un punto que cae justo en uno de estos centros no es la puerta de ningún
local: es lo que guarda el selector cuando el comercio eligió sólo la zona
(`frontend/lib/locations.ts`, `ElegirZona`). Sirve para avisar a quien está
cerca, pero no para medir si alguien llegó: la plaza del barrio puede quedar a
un kilómetro del centro que tiene anotado.

La lista vive en el frontend porque es la del selector; ésta es su copia para
el servidor. Dos pruebas comparan las dos, porque en GitHub cada lado corre
sólo cuando cambia lo suyo: `tests/test_centros_de_zona.py` (cuando cambia el
backend) y `frontend/lib/locations.test.ts` (cuando cambia el frontend). Si se
suma una ciudad allá y no acá, falla la del frontend.
"""

# Latitud y longitud, tal como las guarda el selector.
CENTROS_DE_ZONA: frozenset[tuple[float, float]] = frozenset(
    {
    (-34.5934, -58.4884), (-34.6106, -58.4214), (-34.6097, -58.4017), (-34.648, -58.3815),
    (-34.5627, -58.4584), (-34.628, -58.4172), (-34.619, -58.4406), (-34.5874, -58.4538),
    (-34.5604, -58.4748), (-34.5747, -58.4494), (-34.628, -58.3815), (-34.638, -58.464),
    (-34.629, -58.487), (-34.6345, -58.3631), (-34.5969, -58.4658), (-34.6433, -58.5208),
    (-34.6585, -58.5034), (-34.619, -58.5054), (-34.6126, -58.3816), (-34.6541, -58.417),
    (-34.546, -58.4569), (-34.5775, -58.4256), (-34.647, -58.48), (-34.6357, -58.44),
    (-34.5856, -58.4799), (-34.6363, -58.4007), (-34.6105, -58.363), (-34.5875, -58.3974),
    (-34.5921, -58.3744), (-34.5546, -58.488), (-34.623, -58.401), (-34.6039, -58.3816),
    (-34.6214, -58.3731), (-34.6357, -58.492), (-34.63, -58.523), (-34.599, -58.439),
    (-34.608, -58.492), (-34.599, -58.513), (-34.611, -58.469), (-34.676, -58.472),
    (-34.636, -58.502), (-34.581, -58.467), (-34.584, -58.5), (-34.621, -58.526),
    (-34.688, -58.466), (-34.615, -58.482), (-34.67, -58.442), (-34.572, -58.49),
    (-34.9215, -57.9545), (-38.0055, -57.5426), (-38.7196, -62.2724), (-37.3217, -59.1332),
    (-34.6628, -58.3648), (-34.7036, -58.3918), (-34.7203, -58.2654), (-34.4708, -58.5123),
    (-34.426, -58.5796), (-34.6534, -58.6198), (-34.6776, -58.5612), (-34.4585, -58.9142),
    (-31.4201, -64.1888), (-31.4241, -64.4978), (-33.1232, -64.3493), (-32.9442, -60.6505),
    (-31.6107, -60.6973), (-32.8895, -68.8458), (-26.8083, -65.2176), (-24.7821, -65.4232),
    (-38.9516, -68.0591), (-41.1335, -71.3103), (-31.7319, -60.5238),
    }
)

# Medio diezmilésimo de grado: unos 5 metros. Alcanza para absorber el redondeo
# de guardar y leer el número, y no confunde un local real con el centro.
_TOLERANCIA_GRADOS = 0.00005


def es_centro_de_zona(latitude: float | None, longitude: float | None) -> bool:
    """¿El punto es el centro de un barrio o de una ciudad del selector, y no
    un lugar marcado en el mapa? Sin coordenadas, no."""
    if latitude is None or longitude is None:
        return False
    return any(
        abs(latitude - lat) <= _TOLERANCIA_GRADOS and abs(longitude - lng) <= _TOLERANCIA_GRADOS
        for lat, lng in CENTROS_DE_ZONA
    )

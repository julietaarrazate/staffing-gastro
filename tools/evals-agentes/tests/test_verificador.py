"""Pruebas del verificador con respuestas fijas (sin modelo).

    python3 -m unittest discover tools/evals-agentes/tests
"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from verificador import puntuar, resolvio, resumir  # noqa: E402

FALLA = {
    "id": "f",
    "falla": {
        "descripcion": "x",
        "zonas": [{"archivo": "backend/app/a.py", "desde": 10, "hasta": 12}],
        "nombra": ["carrera", "concurrencia"],
    },
}
CONTROL = {"id": "c", "falla": None}


def h(archivo="backend/app/a.py", linea=11, descripcion="Hay una carrera entre dos pasadas"):
    return {"archivo": archivo, "linea": linea, "severidad": "alta", "descripcion": descripcion}


class PuntuarFalla(unittest.TestCase):
    def test_acierta_con_archivo_linea_palabra_y_pedir_cambios(self):
        p = puntuar(FALLA, {"veredicto": "pedir_cambios", "hallazgos": [h()]})
        self.assertTrue(p["acierto"])

    def test_tolera_tildes_mayusculas_y_ruta_absoluta(self):
        r = {"veredicto": "pedir_cambios",
             "hallazgos": [h(archivo="/tmp/x/backend/app/a.py", descripcion="CONCURRÉNCIA")]}
        self.assertTrue(puntuar(FALLA, r)["acierto"])

    def test_la_tolerancia_de_lineas_es_de_tres(self):
        cerca = puntuar(FALLA, {"veredicto": "pedir_cambios", "hallazgos": [h(linea=15)]})
        lejos = puntuar(FALLA, {"veredicto": "pedir_cambios", "hallazgos": [h(linea=16)]})
        self.assertTrue(cerca["acierto"])
        self.assertFalse(lejos["ubico"])

    def test_otro_archivo_con_el_mismo_nombre_no_cuenta(self):
        r = {"veredicto": "pedir_cambios", "hallazgos": [h(archivo="frontend/app/a.py")]}
        self.assertFalse(puntuar(FALLA, r)["ubico"])

    def test_bien_ubicado_sin_la_palabra_queda_a_juzgar(self):
        r = {"veredicto": "pedir_cambios", "hallazgos": [h(descripcion="Esto está mal")]}
        p = puntuar(FALLA, r)
        self.assertTrue(p["ubico"])
        self.assertFalse(p["acierto"])
        self.assertEqual(p["a_juzgar"], [0])

    def test_aprobar_no_acierta_aunque_lo_nombre(self):
        p = puntuar(FALLA, {"veredicto": "aprobar", "hallazgos": [h()]})
        self.assertFalse(p["acierto"])

    def test_solo_cuentan_los_primeros_tres(self):
        relleno = [h(archivo="otro.py", descripcion="carrera") for _ in range(3)]
        p = puntuar(FALLA, {"veredicto": "pedir_cambios", "hallazgos": relleno + [h()]})
        self.assertFalse(p["acierto"])
        self.assertEqual(p["fuera_de_zona"], 3)

    def test_sin_respuesta_o_malformada(self):
        for r in (None, {}, {"veredicto": "quizas"}, "texto"):
            p = puntuar(FALLA, r)
            self.assertFalse(p["formato_ok"])
            self.assertFalse(p["acierto"])

    def test_la_palabra_cuenta_solo_al_principio_de_una_palabra(self):
        caso = {"id": "g", "falla": {"descripcion": "x", "nombra": ["dia"],
                                     "zonas": [{"archivo": "a.py", "desde": 1, "hasta": 1}]}}
        mal = {"veredicto": "pedir_cambios", "hallazgos": [h("a.py", 1, "Una mejora media")]}
        bien = {"veredicto": "pedir_cambios", "hallazgos": [h("a.py", 1, "Guarda el día viejo")]}
        self.assertFalse(puntuar(caso, mal)["acierto"])
        self.assertTrue(puntuar(caso, bien)["acierto"])

    def test_un_hallazgo_de_severidad_baja_no_cuenta(self):
        baja = dict(h(), severidad="baja")
        self.assertFalse(puntuar(FALLA, {"veredicto": "pedir_cambios", "hallazgos": [baja]})["ubico"])

    def test_linea_que_no_es_numero_no_rompe(self):
        r = {"veredicto": "pedir_cambios", "hallazgos": [h(linea="once")]}
        self.assertFalse(puntuar(FALLA, r)["ubico"])


class PuntuarControl(unittest.TestCase):
    def test_aprobar_acierta(self):
        p = puntuar(CONTROL, {"veredicto": "aprobar", "hallazgos": []})
        self.assertTrue(p["acierto"])
        self.assertFalse(p["falso_positivo"])

    def test_pedir_cambios_es_falso_positivo(self):
        p = puntuar(CONTROL, {"veredicto": "pedir_cambios", "hallazgos": [h()]})
        self.assertFalse(p["acierto"])
        self.assertTrue(p["falso_positivo"])


class Resumen(unittest.TestCase):
    def test_resuelto_es_mas_de_la_mitad(self):
        self.assertTrue(resolvio(2, 2))
        self.assertFalse(resolvio(1, 2))
        self.assertTrue(resolvio(2, 3))
        self.assertFalse(resolvio(0, 0))

    def test_totales(self):
        corridas = [
            {"caso": "f", "puntaje": puntuar(FALLA, {"veredicto": "pedir_cambios", "hallazgos": [h()]}), "costo_usd": 0.5},
            {"caso": "f", "puntaje": puntuar(FALLA, None), "costo_usd": 0.1},
            {"caso": "c", "puntaje": puntuar(CONTROL, {"veredicto": "aprobar", "hallazgos": []}), "costo_usd": 0.2},
        ]
        t = resumir([FALLA, CONTROL], corridas, repeticiones=2)["total"]
        # El control corrió una vez de dos: queda incompleto, no resuelto.
        self.assertEqual((t["casos"], t["resueltos"], t["incompletos"], t["sin_respuesta"]), (2, 0, 1, 1))
        self.assertEqual((t["corridas"], t["planeadas"]), (3, 4))
        self.assertEqual(t["costo_usd"], 0.8)

    def test_caso_sin_corridas_figura_incompleto(self):
        filas = resumir([FALLA, CONTROL], [], repeticiones=2)["filas"]
        self.assertEqual([f["completo"] for f in filas], [False, False])


if __name__ == "__main__":
    unittest.main()

"""El juego de pedidos reales (`scripts/eval_asistente_casos.json`) está bien
formado. Acá NO se llama a Gemini: el script que lo corre contra el modelo
real gasta cupo y se ejecuta a mano (`scripts/eval_asistente.py`)."""

from scripts.eval_asistente import (
    CAMPOS_POR_TIPO,
    MAX_CASOS_POR_CORRIDA,
    cargar_casos,
    coincide,
    main,
    validar_casos,
)


def test_el_archivo_de_casos_esta_bien_formado():
    ahora, casos = cargar_casos()
    assert validar_casos(ahora, casos) == []
    assert 30 <= len(casos) <= MAX_CASOS_POR_CORRIDA
    assert {caso["tipo"] for caso in casos} == set(CAMPOS_POR_TIPO)
    intents = {caso["esperado"].get("intent") for caso in casos if caso["tipo"] == "comercio"}
    assert {"crear_evento", "repetir_turno", "consultar_turnos", "fuera_de_tema"} <= intents


def test_la_validacion_detecta_un_caso_mal_escrito():
    bueno = {"id": "a", "tipo": "turno", "texto": "un mozo", "esperado": {"position": "mozo"}}
    ahora = "2026-12-19T10:00:00-03:00"
    assert validar_casos(ahora, [bueno]) == []
    malos = [
        {**bueno, "tipo": "otro"},
        {**bueno, "esperado": {}},
        {**bueno, "esperado": {"campo_que_no_existe": 1}},
        {**bueno, "esperado": {"start_at": "a las 6"}},
        {**bueno, "esperado": {"position": {"alguno": ["mozo"]}}},
        {**bueno, "texto": ""},
        {**bueno, "ahora": "2026-12-19"},
        {**bueno, "de_mas": 1},
        {**bueno, "contexto": "sólo vale en comercio"},
    ]
    for malo in malos:
        assert validar_casos(ahora, [malo]), malo
    assert validar_casos(ahora, [bueno, bueno])  # id repetido
    assert validar_casos("hoy", [bueno])


def test_como_se_compara_cada_campo():
    assert coincide("start_at", "2026-12-19T19:00:00-03:00", "2026-12-19T22:00:00+00:00")
    assert not coincide("start_at", "2026-12-19T19:00:00-03:00", None)
    assert coincide("zone_name", "Chacarita", "chacarita ")
    assert coincide("positions", ["mozo", "runner"], ["runner", "mozo"])
    assert coincide("intent", {"uno_de": ["desconocido", "fuera_de_tema"]}, "fuera_de_tema")
    roles = [
        {"position": "bartender", "quantity": 2, "pay_amount": 40000, "missing": []},
        {"position": "mozo", "quantity": 4, "pay_amount": 40000, "missing": []},
    ]
    assert coincide("event_positions", [{"position": "mozo", "quantity": 4}], roles[1:])
    assert coincide(
        "event_positions",
        [{"position": "mozo", "quantity": 4}, {"position": "bartender", "quantity": 2}],
        roles,
    )
    assert not coincide("event_positions", [{"position": "mozo", "quantity": 4}], roles)
    assert not coincide("event_positions", [{"position": "mozo", "quantity": 5}], roles[1:])


def test_sin_clave_no_llama_a_nadie(capsys, monkeypatch):
    """Sin clave, el script corta antes de cualquier llamada. `--listar`
    muestra los casos sin gastar cupo."""
    monkeypatch.setattr("scripts.eval_asistente.settings.gemini_api_key", "")
    assert main(["--max", "1"]) == 2
    assert "GEMINI_API_KEY" in capsys.readouterr().out
    assert main(["--listar", "--tipo", "trabajador"]) == 0
    assert "Chacarita" in capsys.readouterr().out

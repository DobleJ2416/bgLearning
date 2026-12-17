#!/usr/bin/env python3
"""
Auditor de solo lectura para la carpeta data/ (o data_v2/) de BG Learning.
Diagnostica sintaxis JSON, archivos v1 vs v2.0, HTML mezclado,
LaTeX problemático, imágenes faltantes e integridad con temarios.

Uso:
    python auditor_data.py
    python auditor_data.py --data data_v2 --salida auditoria_v2
"""

from __future__ import annotations

import argparse
import csv
import json
import re
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

NIVELES_VALIDOS = {"secundaria", "prepa", "uni"}
MODOS_VALIDOS = {"escolar", "admision"}
DIFICULTADES_VALIDAS = {"basico", "intermedio", "avanzado"}
TIPOS_BLOQUE_V2 = {
    "parrafo",
    "formula",
    "comparacion",
    "tabla",
    "pasos",
    "destacado",
    "imagen",
}

# Exige cierre '>' para evitar falsos positivos en desigualdades matemáticas ($a < b$, $P < p$)
RE_HTML = re.compile(
    r"<\s*/?\s*(?:div|span|table|thead|tbody|tr|td|th|br|b|i|strong|em|p|ul|ol|li|h[1-6]|img|a|hr|small|center|font)(?:\s[^<>]*?)?\s*/?\s*>|style\s*=\s*['\"]",
    re.IGNORECASE,
)
RE_TEXTCOLOR = re.compile(r"\\textcolor\b")
RE_DOBLE_DOLAR = re.compile(r"\$\$")
CAMPOS_LATEX_PURO = {"latex", "formula", "planteamiento", "resultado"}
RE_LATEX_SUELTO = re.compile(
    r"\\(?:bullet|times|text|frac|to|sqrt|cdot|approx|neq|leq|geq|infty|sum|int|pm|rightleftharpoons|circ|alpha|beta|theta|pi|rho|Delta|Sigma)\b"
)


def leer_json(ruta: Path) -> tuple[Any | None, str | None]:
    try:
        contenido = ruta.read_text(encoding="utf-8-sig")
        return json.loads(contenido), None
    except json.JSONDecodeError as exc:
        return None, f"JSON inválido (línea {exc.lineno}, col {exc.colno}): {exc.msg}"
    except OSError as exc:
        return None, f"No se pudo leer el archivo: {exc}"

def detectar_patrones_texto(
    valor: Any,
    ruta_campo: str,
    hallazgos: dict[str, list[str]],
    es_latex_puro: bool = False,
) -> None:
    if isinstance(valor, str):
        if RE_HTML.search(valor):
            hallazgos["html"].append(ruta_campo)
        if RE_TEXTCOLOR.search(valor):
            hallazgos["textcolor"].append(ruta_campo)
        if RE_DOBLE_DOLAR.search(valor):
            hallazgos["doble_dolar"].append(ruta_campo)
        if not es_latex_puro:
            sin_esc = valor.replace(r"\$", "")
            if len(re.findall(r"\$", sin_esc)) % 2 != 0:
                hallazgos["dolar_impar"].append(ruta_campo)
            fuera_math = re.sub(r"\$[^$\n]+?\$", " ", sin_esc)
            if RE_LATEX_SUELTO.search(fuera_math):
                hallazgos["latex_suelto"].append(ruta_campo)
    elif isinstance(valor, list):
        for idx, item in enumerate(valor):
            detectar_patrones_texto(item, f"{ruta_campo}[{idx}]", hallazgos, es_latex_puro=False)
    elif isinstance(valor, dict):
        es_op_formula = bool(valor.get("esFormula") is True)
        for k, v in valor.items():
            puro = (k in CAMPOS_LATEX_PURO) or (es_op_formula and k == "texto")
            detectar_patrones_texto(v, f"{ruta_campo}.{k}", hallazgos, es_latex_puro=puro)

def resolver_ruta_imagen(carpeta_tema: Path, archivo: str) -> Path | None:
    if not archivo or archivo.startswith(("http://", "https://")):
        return None
    limpio = archivo.lstrip("/")
    if "/" in limpio:
        return carpeta_tema / limpio
    return carpeta_tema / "imagenes" / limpio


def mapear_ruta_en_data(ruta_declarada: str, prefijo_data: str) -> str:
    """Adapta rutas declaradas con 'data/...' al directorio real auditado (ej. 'data_v2/...')."""
    norm = str(ruta_declarada or "").replace("\\", "/").strip("/")
    if norm == "data":
        return prefijo_data
    if norm.startswith("data/"):
        return f"{prefijo_data}/{norm[len('data/'):]}"
    return norm


def auditar_teoria(ruta: Path, raiz_proyecto: Path) -> dict[str, Any]:
    rel = ruta.relative_to(raiz_proyecto).as_posix()
    datos, err = leer_json(ruta)
    resultado: dict[str, Any] = {
        "archivo": rel,
        "tipo": "teoria",
        "estado": "JSON_ROTO",
        "errores": [],
        "advertencias": [],
        "metricas": {
            "secciones": 0,
            "bloques_html_custom": 0,
            "ocurrencias_html": 0,
            "ocurrencias_textcolor": 0,
            "ocurrencias_doble_dolar": 0,
            "imagenes_faltantes": 0,
        },
        "seccion_ids": [],
    }

    if err is not None:
        resultado["errores"].append(err)
        return resultado

    if not isinstance(datos, dict):
        resultado["errores"].append("La raíz de teoria.json debe ser un objeto JSON.")
        return resultado

    patrones = {"html": [], "textcolor": [], "doble_dolar": [], "dolar_impar": [], "latex_suelto": []}
    detectar_patrones_texto(datos, "$", patrones)
    resultado["metricas"]["ocurrencias_html"] = len(patrones["html"])
    resultado["metricas"]["ocurrencias_textcolor"] = len(patrones["textcolor"])
    resultado["metricas"]["ocurrencias_doble_dolar"] = len(patrones["doble_dolar"])

    es_v2 = datos.get("schemaVersion") == "2.0" and isinstance(datos.get("secciones"), list)
    if not es_v2:
        resultado["estado"] = "LEGACY_V1"
        contenido = datos.get("contenido")
        if isinstance(contenido, list):
            resultado["metricas"]["secciones"] = len(contenido)
            html_custom = sum(
                1
                for b in contenido
                if isinstance(b, dict)
                and (b.get("tipo_visual") == "html_custom" or bool(b.get("contenido_html")))
            )
            resultado["metricas"]["bloques_html_custom"] = html_custom
            if html_custom > 0:
                resultado["advertencias"].append(f"Contiene {html_custom} bloque(s) con contenido_html.")
        else:
            resultado["advertencias"].append("No contiene lista 'secciones' (v2) ni 'contenido' (v1).")

        meta = datos.get("meta")
        if isinstance(meta, dict) and "video_info" in meta:
            resultado["advertencias"].append("Usa meta.video_info (v1) en lugar de meta.video (v2).")
        if patrones["html"]:
            resultado["advertencias"].append(f"Se detectó HTML crudo en {len(patrones['html'])} campo(s).")
        if patrones["doble_dolar"]:
            resultado["advertencias"].append(f"Se detectó '$$' en {len(patrones['doble_dolar'])} campo(s).")
        return resultado

    meta = datos.get("meta")
    if not isinstance(meta, dict):
        resultado["errores"].append("Falta objeto 'meta'.")
    else:
        for campo in ("id", "materia", "bloque", "tema"):
            if not meta.get(campo):
                resultado["errores"].append(f"Falta meta.{campo}.")

        niveles = meta.get("niveles")
        if not isinstance(niveles, list) or not niveles:
            resultado["errores"].append("meta.niveles debe ser una lista no vacía.")
        else:
            invalidos = [n for n in niveles if n not in NIVELES_VALIDOS]
            if invalidos:
                resultado["errores"].append(f"meta.niveles inválidos: {invalidos}")

        modos = meta.get("modos")
        if not isinstance(modos, list) or not modos:
            resultado["errores"].append("meta.modos debe ser una lista no vacía.")
        else:
            invalidos = [m for m in modos if m not in MODOS_VALIDOS]
            if invalidos:
                resultado["errores"].append(f"meta.modos inválidos: {invalidos}")

        video = meta.get("video")
        if video is not None:
            if not isinstance(video, dict) or not video.get("youtubeId"):
                resultado["advertencias"].append("meta.video debe incluir 'youtubeId' o ser null.")

    secciones = datos.get("secciones", [])
    resultado["metricas"]["secciones"] = len(secciones)
    if not secciones:
        resultado["errores"].append("'secciones' está vacío.")

    ids_vistos: set[str] = set()
    carpeta_tema = ruta.parent

    for i, sec in enumerate(secciones):
        if not isinstance(sec, dict):
            resultado["errores"].append(f"secciones[{i}] no es un objeto.")
            continue
        sec_id = sec.get("id")
        if not sec_id:
            resultado["errores"].append(f"secciones[{i}] no tiene 'id'.")
        elif sec_id in ids_vistos:
            resultado["errores"].append(f"ID de sección duplicado: '{sec_id}'.")
        else:
            ids_vistos.add(sec_id)

        if not sec.get("titulo"):
            resultado["errores"].append(f"secciones[{i}] no tiene 'titulo'.")

        bloques = sec.get("bloques")
        if not isinstance(bloques, list) or not bloques:
            resultado["advertencias"].append(f"secciones[{i}] ({sec_id}) no tiene bloques.")
            continue

        for j, bloque in enumerate(bloques):
            if not isinstance(bloque, dict):
                resultado["errores"].append(f"secciones[{i}].bloques[{j}] no es un objeto.")
                continue
            tipo = bloque.get("tipo")
            if tipo not in TIPOS_BLOQUE_V2:
                resultado["errores"].append(f"secciones[{i}].bloques[{j}] tiene tipo inválido: '{tipo}'.")
            if tipo == "imagen":
                archivo_img = bloque.get("archivo", "")
                ruta_img = resolver_ruta_imagen(carpeta_tema, archivo_img)
                if ruta_img is not None and not ruta_img.exists():
                    resultado["metricas"]["imagenes_faltantes"] += 1
                    resultado["errores"].append(
                        f"Imagen faltante en secciones[{i}].bloques[{j}]: {ruta_img.relative_to(raiz_proyecto).as_posix()}"
                    )
                if not bloque.get("alt"):
                    resultado["advertencias"].append(f"secciones[{i}].bloques[{j}] imagen sin texto 'alt'.")

    if patrones["html"]:
        resultado["errores"].append(
            f"HTML prohibido en esquema v2.0 ({len(patrones['html'])} campo(s), ej: {patrones['html'][0]})."
        )
    if patrones["textcolor"]:
        resultado["advertencias"].append(
            f"Comando \\textcolor encontrado en {len(patrones['textcolor'])} campo(s) (afecta modo oscuro)."
        )
    if patrones["doble_dolar"]:
        resultado["advertencias"].append(
            f"Delimitador '$$' encontrado en {len(patrones['doble_dolar'])} campo(s) (en v2 usa campos 'latex' puros)."
        )
    if patrones["dolar_impar"]:
        resultado["errores"].append(
            f"Delimitador '$' sin pareja en {len(patrones['dolar_impar'])} campo(s) (ej: {patrones['dolar_impar'][0]})."
        )
    if patrones["latex_suelto"]:
        resultado["errores"].append(
            f"Comando LaTeX fuera de '$...$' en {len(patrones['latex_suelto'])} campo(s) (ej: {patrones['latex_suelto'][0]})."
        )

    resultado["seccion_ids"] = sorted(ids_vistos)
    if resultado["errores"]:
        resultado["estado"] = "V2_CON_ERRORES"
    elif resultado["advertencias"]:
        resultado["estado"] = "V2_CON_ADVERTENCIAS"
    else:
        resultado["estado"] = "V2_OK"
    return resultado


def auditar_problemas(
    ruta: Path,
    raiz_proyecto: Path,
    secciones_teoria_ids: set[str] | None,
    ids_globales: dict[str, list[str]],
) -> dict[str, Any]:
    rel = ruta.relative_to(raiz_proyecto).as_posix()
    datos, err = leer_json(ruta)
    resultado: dict[str, Any] = {
        "archivo": rel,
        "tipo": "problemas",
        "estado": "JSON_ROTO",
        "errores": [],
        "advertencias": [],
        "metricas": {
            "total_preguntas": 0,
            "ocurrencias_html": 0,
            "ocurrencias_textcolor": 0,
            "ocurrencias_doble_dolar": 0,
            "imagenes_faltantes": 0,
            "apto_escolar_min3": False,
            "apto_admision_min5": False,
        },
    }

    if err is not None:
        resultado["errores"].append(err)
        return resultado

    patrones = {"html": [], "textcolor": [], "doble_dolar": [], "dolar_impar": [], "latex_suelto": []}
    detectar_patrones_texto(datos, "$", patrones)
    resultado["metricas"]["ocurrencias_html"] = len(patrones["html"])
    resultado["metricas"]["ocurrencias_textcolor"] = len(patrones["textcolor"])
    resultado["metricas"]["ocurrencias_doble_dolar"] = len(patrones["doble_dolar"])

    es_v2 = (
        isinstance(datos, dict)
        and datos.get("schemaVersion") == "2.0"
        and isinstance(datos.get("preguntas"), list)
    )
    if not es_v2:
        resultado["estado"] = "LEGACY_V1"
        lista = datos if isinstance(datos, list) else (datos.get("preguntas") if isinstance(datos, dict) else [])
        if isinstance(lista, list):
            resultado["metricas"]["total_preguntas"] = len(lista)
            con_tilde = sum(1 for p in lista if isinstance(p, dict) and p.get("nivel") == "básico")
            sin_niveles = sum(1 for p in lista if isinstance(p, dict) and "niveles" not in p)
            if con_tilde:
                resultado["advertencias"].append(f"{con_tilde} pregunta(s) usan 'básico' con tilde.")
            if sin_niveles:
                resultado["advertencias"].append(f"{sin_niveles} pregunta(s) no tienen arreglo 'niveles' (grado escolar).")
        if patrones["html"]:
            resultado["advertencias"].append(f"HTML crudo en {len(patrones['html'])} campo(s).")
        if patrones["textcolor"]:
            resultado["advertencias"].append(f"\\textcolor en {len(patrones['textcolor'])} campo(s).")
        if patrones["doble_dolar"]:
            resultado["advertencias"].append(f"Delimitador '$$' en {len(patrones['doble_dolar'])} campo(s).")
        return resultado

    if not datos.get("temaId"):
        resultado["errores"].append("Falta 'temaId' en la raíz.")

    preguntas = datos.get("preguntas", [])
    resultado["metricas"]["total_preguntas"] = len(preguntas)
    if not preguntas:
        resultado["errores"].append("'preguntas' está vacío.")

    carpeta_tema = ruta.parent
    ids_locales: set[str] = set()
    conteo_escolar = 0
    conteo_admision = 0

    for i, p in enumerate(preguntas):
        if not isinstance(p, dict):
            resultado["errores"].append(f"preguntas[{i}] no es un objeto.")
            continue

        pid = p.get("id")
        if not pid:
            resultado["errores"].append(f"preguntas[{i}] no tiene 'id'.")
        else:
            if pid in ids_locales:
                resultado["errores"].append(f"ID duplicado en el archivo: '{pid}'.")
            ids_locales.add(pid)
            ids_globales[pid].append(rel)

        dif = p.get("dificultad")
        if dif not in DIFICULTADES_VALIDAS:
            resultado["errores"].append(f"preguntas[{i}] ({pid}) dificultad inválida: '{dif}'.")

        niveles = p.get("niveles")
        if not isinstance(niveles, list) or not niveles:
            resultado["errores"].append(f"preguntas[{i}] ({pid}) falta 'niveles'.")
        else:
            inv = [n for n in niveles if n not in NIVELES_VALIDOS]
            if inv:
                resultado["errores"].append(f"preguntas[{i}] ({pid}) niveles inválidos: {inv}")

        modos = p.get("modos")
        if not isinstance(modos, list) or not modos:
            resultado["errores"].append(f"preguntas[{i}] ({pid}) falta 'modos'.")
        else:
            inv = [m for m in modos if m not in MODOS_VALIDOS]
            if inv:
                resultado["errores"].append(f"preguntas[{i}] ({pid}) modos inválidos: {inv}")
            if "escolar" in modos:
                conteo_escolar += 1
            if "admision" in modos:
                conteo_admision += 1

        enunciado = p.get("enunciado")
        if not isinstance(enunciado, dict) or not enunciado.get("texto"):
            resultado["errores"].append(f"preguntas[{i}] ({pid}) 'enunciado' debe ser objeto con 'texto'.")
        elif enunciado.get("imagen"):
            ruta_img = resolver_ruta_imagen(carpeta_tema, str(enunciado["imagen"]))
            if ruta_img is not None and not ruta_img.exists():
                resultado["metricas"]["imagenes_faltantes"] += 1
                resultado["errores"].append(
                    f"Imagen faltante en preguntas[{i}]: {ruta_img.relative_to(raiz_proyecto).as_posix()}"
                )

        opciones = p.get("opciones")
        ids_opciones: set[str] = set()
        if not isinstance(opciones, list) or len(opciones) < 2:
            resultado["errores"].append(f"preguntas[{i}] ({pid}) debe tener al menos 2 opciones.")
        else:
            for j, op in enumerate(opciones):
                if not isinstance(op, dict) or "id" not in op or "texto" not in op:
                    resultado["errores"].append(f"preguntas[{i}].opciones[{j}] requiere 'id' y 'texto'.")
                else:
                    ids_opciones.add(str(op["id"]))
                    if "esFormula" not in op:
                        resultado["advertencias"].append(f"preguntas[{i}].opciones[{j}] sin bandera 'esFormula'.")

        correcta = p.get("correcta")
        if not isinstance(correcta, str) or (ids_opciones and correcta not in ids_opciones):
            resultado["errores"].append(
                f"preguntas[{i}] ({pid}) 'correcta' ({correcta!r}) no coincide con ningún id de opción."
            )

        sec_id = p.get("seccionTeoriaId")
        if sec_id and secciones_teoria_ids is not None and sec_id not in secciones_teoria_ids:
            resultado["advertencias"].append(
                f"preguntas[{i}] ({pid}) apunta a seccionTeoriaId='{sec_id}' que no existe en teoria.json."
            )

    resultado["metricas"]["apto_escolar_min3"] = conteo_escolar >= 3
    resultado["metricas"]["apto_admision_min5"] = conteo_admision >= 5

    if conteo_escolar < 3:
        resultado["advertencias"].append(f"Solo {conteo_escolar} pregunta(s) para modo escolar (mínimo 3).")
    if conteo_admision < 5:
        resultado["advertencias"].append(f"Solo {conteo_admision} pregunta(s) para modo admisión (mínimo 5).")

    if patrones["html"]:
        resultado["errores"].append(
            f"HTML prohibido en esquema v2.0 ({len(patrones['html'])} campo(s), ej: {patrones['html'][0]})."
        )
    if patrones["textcolor"]:
        resultado["advertencias"].append(f"Comando \\textcolor encontrado en {len(patrones['textcolor'])} campo(s).")
    if patrones["doble_dolar"]:
        resultado["advertencias"].append(f"Delimitador '$$' encontrado en {len(patrones['doble_dolar'])} campo(s).")
    if patrones["dolar_impar"]:
        resultado["errores"].append(
            f"Delimitador '$' sin pareja en {len(patrones['dolar_impar'])} campo(s) (ej: {patrones['dolar_impar'][0]})."
        )
    if patrones["latex_suelto"]:
        resultado["errores"].append(
            f"Comando LaTeX fuera de '$...$' en {len(patrones['latex_suelto'])} campo(s) (ej: {patrones['latex_suelto'][0]})."
        )

    if resultado["errores"]:
        resultado["estado"] = "V2_CON_ERRORES"
    elif resultado["advertencias"]:
        resultado["estado"] = "V2_CON_ADVERTENCIAS"
    else:
        resultado["estado"] = "V2_OK"
    return resultado


def auditar_indice_y_temarios(
    carpeta_data: Path,
    raiz_proyecto: Path,
    prefijo_data: str,
) -> tuple[list[dict[str, str]], set[str]]:
    hallazgos: list[dict[str, str]] = []
    rutas_esperadas: set[str] = set()

    index_path = carpeta_data / "index_materias.json"
    if not index_path.exists():
        hallazgos.append({"nivel": "ERROR", "archivo": f"{prefijo_data}/index_materias.json", "detalle": "No existe index_materias.json."})
        return hallazgos, rutas_esperadas

    materias, err = leer_json(index_path)
    if err or not isinstance(materias, list):
        hallazgos.append({
            "nivel": "ERROR",
            "archivo": index_path.relative_to(raiz_proyecto).as_posix(),
            "detalle": err or "index_materias.json debe ser una lista.",
        })
        return hallazgos, rutas_esperadas

    for mat in materias:
        ruta_temario_raw = mat.get("ruta_temario") if isinstance(mat, dict) else None
        if not ruta_temario_raw:
            hallazgos.append({"nivel": "ERROR", "archivo": f"{prefijo_data}/index_materias.json", "detalle": f"Materia sin ruta_temario: {mat}"})
            continue

        ruta_temario_str = mapear_ruta_en_data(ruta_temario_raw, prefijo_data)
        ruta_temario = raiz_proyecto / ruta_temario_str
        if not ruta_temario.exists():
            hallazgos.append({"nivel": "ERROR", "archivo": ruta_temario_str, "detalle": "No existe el temario referenciado."})
            continue

        temario, err_t = leer_json(ruta_temario)
        if err_t or not isinstance(temario, dict):
            hallazgos.append({"nivel": "ERROR", "archivo": ruta_temario_str, "detalle": err_t or "temario.json debe ser un objeto."})
            continue

        ruta_base_raw = temario.get("ruta_base") or ruta_temario.parent.relative_to(raiz_proyecto).as_posix()
        ruta_base = mapear_ruta_en_data(ruta_base_raw, prefijo_data)

        for bloque in temario.get("bloques", []):
            carp_bloque = bloque.get("carpeta", "")
            for tema in bloque.get("temas", []):
                carp_tema = tema.get("carpeta", "")
                ruta_tema = Path(ruta_base) / carp_bloque / carp_tema
                ruta_norm = ruta_tema.as_posix()
                rutas_esperadas.add(ruta_norm)
                ruta_fisica = raiz_proyecto / ruta_tema

                if not ruta_fisica.exists():
                    hallazgos.append({
                        "nivel": "ERROR",
                        "archivo": ruta_temario_str,
                        "detalle": f"Carpeta de tema inexistente: {ruta_norm}",
                    })
                else:
                    if not (ruta_fisica / "teoria.json").exists():
                        hallazgos.append({
                            "nivel": "AVISO",
                            "archivo": ruta_norm,
                            "detalle": "Tema registrado en temario sin teoria.json.",
                        })
                    if not (ruta_fisica / "problemas.json").exists():
                        hallazgos.append({
                            "nivel": "AVISO",
                            "archivo": ruta_norm,
                            "detalle": "Tema registrado en temario sin problemas.json.",
                        })

    temario_global = carpeta_data / "temario.json"
    if temario_global.exists():
        _, err_g = leer_json(temario_global)
        if err_g:
            hallazgos.append({"nivel": "ERROR", "archivo": f"{prefijo_data}/temario.json", "detalle": err_g})

    return hallazgos, rutas_esperadas


def inferir_materia(ruta_rel: str, prefijo_data: str) -> str:
    pref = prefijo_data.strip("/") + "/"
    if ruta_rel.startswith(pref):
        resto = ruta_rel[len(pref):]
        partes = resto.split("/")
        if partes and partes[0]:
            return partes[0]
    return "otra"


def main() -> None:
    parser = argparse.ArgumentParser(description="Auditor de solo lectura para data/ en BG Learning.")
    parser.add_argument("--data", default="data", help="Ruta a la carpeta de datos (por defecto: data)")
    parser.add_argument("--salida", default="auditoria", help="Prefijo de los archivos de reporte")
    args = parser.parse_args()

    raiz_proyecto = Path.cwd()
    carpeta_data = (raiz_proyecto / args.data).resolve()

    if not carpeta_data.exists():
        print(f"ERROR: No se encontró la carpeta '{args.data}' en {raiz_proyecto}")
        raise SystemExit(1)

    prefijo_data = carpeta_data.relative_to(raiz_proyecto).as_posix()
    hallazgos_indice, rutas_esperadas = auditar_indice_y_temarios(carpeta_data, raiz_proyecto, prefijo_data)

    archivos_teoria = sorted(carpeta_data.rglob("teoria.json"))
    archivos_problemas = sorted(carpeta_data.rglob("problemas.json"))

    carpetas_en_disco = {
        p.parent.relative_to(raiz_proyecto).as_posix()
        for p in (*archivos_teoria, *archivos_problemas)
    }
    carpetas_huerfanas = sorted(carpetas_en_disco - rutas_esperadas) if rutas_esperadas else []

    secciones_por_carpeta: dict[Path, set[str]] = {}
    resultados_teoria: list[dict[str, Any]] = []
    for ruta in archivos_teoria:
        res = auditar_teoria(ruta, raiz_proyecto)
        resultados_teoria.append(res)
        if res["estado"].startswith("V2"):
            secciones_por_carpeta[ruta.parent] = set(res["seccion_ids"])

    ids_globales: dict[str, list[str]] = defaultdict(list)
    resultados_problemas: list[dict[str, Any]] = []
    for ruta in archivos_problemas:
        sec_ids = secciones_por_carpeta.get(ruta.parent)
        res = auditar_problemas(ruta, raiz_proyecto, sec_ids, ids_globales)
        resultados_problemas.append(res)

    ids_duplicados_globales = {
        pid: rutas for pid, rutas in ids_globales.items() if len(rutas) > 1
    }

    todos = resultados_teoria + resultados_problemas
    estados_global = Counter(r["estado"] for r in todos)
    por_materia: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))

    total_html_custom = 0
    total_preguntas_v1 = 0
    total_preguntas_v2 = 0
    total_archivos_con_html = 0
    total_archivos_con_textcolor = 0

    for r in todos:
        mat = inferir_materia(r["archivo"], prefijo_data)
        por_materia[mat][r["estado"]] += 1
        por_materia[mat]["archivos"] += 1

        m = r["metricas"]
        if m.get("ocurrencias_html", 0) > 0:
            total_archivos_con_html += 1
            por_materia[mat]["con_html"] += 1
        if m.get("ocurrencias_textcolor", 0) > 0:
            total_archivos_con_textcolor += 1

        if r["tipo"] == "teoria":
            total_html_custom += m.get("bloques_html_custom", 0)
            por_materia[mat]["html_custom"] += m.get("bloques_html_custom", 0)
        else:
            if r["estado"] == "LEGACY_V1":
                total_preguntas_v1 += m.get("total_preguntas", 0)
                por_materia[mat]["preg_v1"] += m.get("total_preguntas", 0)
            elif r["estado"].startswith("V2"):
                total_preguntas_v2 += m.get("total_preguntas", 0)
                por_materia[mat]["preg_v2"] += m.get("total_preguntas", 0)

    ruta_csv = raiz_proyecto / f"{args.salida}_resumen.csv"
    with ruta_csv.open("w", newline="", encoding="utf-8-sig") as f:
        writer = csv.writer(f)
        writer.writerow([
            "materia",
            "tipo",
            "archivo",
            "estado",
            "secciones_o_preguntas",
            "bloques_html_custom",
            "ocurrencias_html",
            "ocurrencias_textcolor",
            "ocurrencias_doble_dolar",
            "errores",
            "advertencias",
        ])
        for r in todos:
            m = r["metricas"]
            cantidad = m.get("secciones", 0) if r["tipo"] == "teoria" else m.get("total_preguntas", 0)
            writer.writerow([
                inferir_materia(r["archivo"], prefijo_data),
                r["tipo"],
                r["archivo"],
                r["estado"],
                cantidad,
                m.get("bloques_html_custom", 0),
                m.get("ocurrencias_html", 0),
                m.get("ocurrencias_textcolor", 0),
                m.get("ocurrencias_doble_dolar", 0),
                " | ".join(r["errores"]),
                " | ".join(r["advertencias"]),
            ])

    ruta_json = raiz_proyecto / f"{args.salida}_detalle.json"
    reporte_completo = {
        "resumen": {
            "carpeta_auditada": prefijo_data,
            "total_archivos_auditados": len(todos),
            "total_teoria": len(resultados_teoria),
            "total_problemas": len(resultados_problemas),
            "estados": dict(estados_global),
            "bloques_html_custom_v1": total_html_custom,
            "archivos_con_html_crudo": total_archivos_con_html,
            "archivos_con_textcolor": total_archivos_con_textcolor,
            "preguntas_v1": total_preguntas_v1,
            "preguntas_v2": total_preguntas_v2,
            "ids_duplicados_globales": ids_duplicados_globales,
            "carpetas_no_en_temario": carpetas_huerfanas,
        },
        "por_materia": {k: dict(v) for k, v in sorted(por_materia.items())},
        "indice_y_temarios": hallazgos_indice,
        "archivos": todos,
    }
    ruta_json.write_text(json.dumps(reporte_completo, indent=2, ensure_ascii=False), encoding="utf-8")

    print("\n" + "=" * 72)
    print(f"  AUDITORÍA BG LEARNING ({prefijo_data}/ — SOLO LECTURA)")
    print("=" * 72)
    print(f"Archivos auditados     : {len(todos)} ({len(resultados_teoria)} teoria.json, {len(resultados_problemas)} problemas.json)")
    print(f"  - V2_OK              : {estados_global.get('V2_OK', 0)}")
    print(f"  - V2_CON_ADVERTENCIAS: {estados_global.get('V2_CON_ADVERTENCIAS', 0)}")
    print(f"  - V2_CON_ERRORES     : {estados_global.get('V2_CON_ERRORES', 0)}")
    print(f"  - LEGACY_V1          : {estados_global.get('LEGACY_V1', 0)}")
    print(f"  - JSON_ROTO          : {estados_global.get('JSON_ROTO', 0)}")
    print("-" * 72)
    print(f"Bloques html_custom v1 : {total_html_custom}")
    print(f"Archivos con HTML crudo: {total_archivos_con_html}")
    print(f"Archivos con textcolor : {total_archivos_con_textcolor}")
    print(f"Preguntas v1 / v2      : {total_preguntas_v1} / {total_preguntas_v2}")
    print(f"Hallazgos en temarios  : {len(hallazgos_indice)}")
    print(f"Carpetas fuera temario : {len(carpetas_huerfanas)}")
    print(f"IDs duplicados globales: {len(ids_duplicados_globales)}")
    print("-" * 72)
    print("DESGLOSE POR MATERIA:")
    print(f"{'Materia':<14} {'Arch':>5} {'V2_OK':>6} {'Adv':>5} {'Err':>5} {'V1':>5} {'PregV2':>7}")
    for mat, stats in sorted(por_materia.items()):
        print(
            f"{mat:<14} {stats['archivos']:>5} {stats['V2_OK']:>6} "
            f"{stats['V2_CON_ADVERTENCIAS']:>5} {stats['V2_CON_ERRORES']:>5} "
            f"{stats['LEGACY_V1']:>5} {stats['preg_v2']:>7}"
        )

    rotos = [r for r in todos if r["estado"] == "JSON_ROTO"]
    if rotos:
        print("\nARCHIVOS JSON ROTOS:")
        for r in rotos:
            print(f"  - {r['archivo']} -> {r['errores'][0]}")

    print("\nReportes generados (sin modificar archivos):")
    print(f"  - {ruta_csv.name}")
    print(f"  - {ruta_json.name}")
    print("=" * 72 + "\n")


if __name__ == "__main__":
    main()
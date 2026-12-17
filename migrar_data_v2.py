#!/usr/bin/env python3
"""
Migrador seguro de BG Learning v2.1: data/ (v1) -> data_v2/ (Esquema v2.0).
- Nunca modifica data/ original.
- Redistribuye las 189 preguntas de algebra/fundamentos y aritmetica/operaciones
  (integrando ari-114 en aritmetica/clasificacion).
- Regenera data_v2/temario.json desde los temarios reales por materia.
- Limpia HTML, \\textcolor, delimitadores \\(...\\)/\\[...\\]/$$ y negritas sobre fórmulas.
- Soporta plantillas de Matemáticas y tarjetas inline de Artes, Ciencias, Historia,
  Inglés, Lenguaje y Sociales.

Uso:
    python migrar_data_v2.py
    python auditor_data.py --data data_v2 --salida auditoria_v2
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import unicodedata
from collections import defaultdict
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

CARPETAS_OBSOLETAS = {
    "matematicas/algebra/fundamentos",
    "matematicas/aritmetica/operaciones",
}

MAPA_PREFIJOS_REDISTRIBUCION = {
    "alg-122": "matematicas/algebra/polinomios",
    "alg-123": "matematicas/algebra/productos",
    "alg-124": "matematicas/algebra/factorizacion",
    "alg-125": "matematicas/algebra/fracciones",
    "alg-126": "matematicas/algebra/lineales",
    "alg-127": "matematicas/algebra/matrices",
    "alg-128": "matematicas/algebra/sistemas",
    "alg-129": "matematicas/algebra/cuadraticas",
    "alg-1210": "matematicas/algebra/polinomios",
    "alg-1211": "matematicas/algebra/desigualdades",
    "ari-111": "matematicas/aritmetica/clasificacion",
    "ari-112": "matematicas/aritmetica/propiedades",
    "ari-113": "matematicas/aritmetica/jerarquia",
    "ari-114": "matematicas/aritmetica/clasificacion",
    "ari-115": "matematicas/aritmetica/fracciones",
    "ari-116": "matematicas/aritmetica/porcentajes",
    "ari-117": "matematicas/aritmetica/proporcionalidad",
    "ari-118": "matematicas/aritmetica/complejos",
    "ari-119": "matematicas/aritmetica/notacion_cientifica",
    "ari-120": "matematicas/aritmetica/radicacion",
    "ari-121": "matematicas/probabilidad_estadistica/conjuntos",
    "ari-122": "matematicas/aritmetica/sucesiones",
}

RE_HTML = re.compile(
    r"<\s*/?\s*(?:div|span|table|thead|tbody|tr|td|th|br|b|i|strong|em|p|ul|ol|li|h[1-6]|img|a|hr|small|center|font)(?:\s[^<>]*?)?\s*/?\s*>|style\s*=\s*['\"]",
    re.IGNORECASE,
)

NIVELES_VALIDOS = {"secundaria", "prepa", "uni"}


def leer_json(ruta: Path) -> Any | None:
    try:
        return json.loads(ruta.read_text(encoding="utf-8-sig"))
    except Exception:
        return None


def escribir_json(ruta: Path, datos: Any) -> None:
    ruta.parent.mkdir(parents=True, exist_ok=True)
    ruta.write_text(json.dumps(datos, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def slugify(texto: str) -> str:
    s = unicodedata.normalize("NFKD", str(texto or "")).encode("ascii", "ignore").decode("ascii")
    s = re.sub(r"[^a-zA-Z0-9]+", "-", s.lower()).strip("-")
    return s or "item"


def limpiar_titulo_seccion(titulo: str) -> str:
    t = re.sub(r"^\s*\d+(?:\.\d+)*\.?\s*", "", str(titulo or "")).strip()
    t = re.sub(r"\s*\(Nivel\s+[^)]+\)\s*$", "", t, flags=re.IGNORECASE).strip()
    t = strip_textcolor(t)
    t = RE_HTML.sub("", t).replace("$$", "").strip()
    return t or str(titulo or "Sección").strip()


def strip_textcolor(text: str) -> str:
    """Remueve \\textcolor{color}{contenido} y variantes sin llaves de forma global."""
    pattern = r"\\textcolor\s*\{"
    while True:
        m = re.search(pattern, text)
        if not m:
            break
        start = m.start()
        i = m.end() - 1
        depth = 0
        while i < len(text):
            if text[i] == "{":
                depth += 1
            elif text[i] == "}":
                depth -= 1
                if depth == 0:
                    i += 1
                    break
            i += 1
        else:
            text = text[:start] + text[m.end():]
            continue

        while i < len(text) and text[i].isspace():
            i += 1

        if i >= len(text):
            text = text[:start]
            break

        if text[i] == "{":
            c_start = i + 1
            depth = 0
            closed = False
            while i < len(text):
                if text[i] == "{":
                    depth += 1
                elif text[i] == "}":
                    depth -= 1
                    if depth == 0:
                        c_end = i
                        i += 1
                        closed = True
                        break
                i += 1
            if closed:
                text = text[:start] + text[c_start:c_end] + text[i:]
            else:
                text = text[:start] + text[c_start:]
        else:
            text = text[:start] + text[i:]
    return re.sub(r"\\textcolor\b", "", text)

RE_BLOQUE_HTML_BARRERA = re.compile(
    r"<\s*/?\s*(?:br|div|p|table|tr|td|th|ul|ol|li|hr)\b",
    re.IGNORECASE,
)

PALABRAS_PROSA_ES = {
    "y", "o", "u", "e", "de", "del", "la", "el", "los", "las", "un", "una", "unos", "unas",
    "en", "con", "sin", "por", "para", "al", "es", "son", "fue", "era", "hay", "que", "se",
    "su", "sus", "mi", "tu", "si", "no", "mas", "más", "pero", "como", "cuando", "donde",
    "luego", "entonces", "cuesta", "cuestan", "vale", "valen", "precio", "descuento", "pesos",
    "boleto", "boletos", "camisa", "producto", "total", "tienes", "tiene", "tienen",
    "adulto", "niño", "iva", "cada", "uno", "dos", "tres", "menos", "entre", "sobre", "hasta",
    "desde", "todo", "todos", "esta", "este", "esto", "esa", "ese", "eso", "cual", "cuál",
    "cuanto", "cuánto", "cuantos", "cuántos", "formula", "fórmula", "ecuacion", "ecuación",
}


def parece_math_inline(contenido: str) -> bool:
    """Distingue una fórmula LaTeX real de texto normal atrapado entre dos precios ($50 ... $50)."""
    if not contenido or not contenido.strip():
        return False
    if "\n" in contenido or RE_BLOQUE_HTML_BARRERA.search(contenido):
        return False

    sin_text_cmd = re.sub(
        r"\\(?:text|textbf|textrm|mathrm|mathbf|operatorname|mbox)\s*\{[^}]*\}",
        "",
        contenido,
    )
    sin_cmds = re.sub(r"\\[a-zA-Z]+", "", sin_text_cmd)
    palabras = re.findall(r"[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ]+", sin_cmds)
    palabras_lower = [p.lower() for p in palabras]

    prosa_fuerte = [
        p for p in palabras_lower
        if p in PALABRAS_PROSA_ES and p not in ("e", "a", "y", "o", "u")
    ]
    if prosa_fuerte:
        return False

    if (
        len([p for p in palabras_lower if len(p) >= 2]) >= 2
        and "\\" not in contenido
        and not re.search(r"[=^_<>+\-*/]", contenido)
    ):
        return False

    if re.search(r"^\s*\d[\d,]*(?:\.\d+)?\s+[yo]\b", sin_cmds.lower()):
        return False

    if re.match(r"^\d[\d,]*(?:\.\d+)?[.,;:?!]\s+\S", sin_cmds) and "\\" not in contenido:
        return False

    if (
        contenido.endswith(" ")
        and len(palabras) >= 1
        and "\\" not in contenido
        and not re.search(r"[=^_<>+\-*/]", contenido)
    ):
        return False

    return True


def escapar_moneda(texto: str) -> str:
    """Se ejecuta DESPUÉS de proteger fórmulas reales; escapa precios sueltos ($50, $400)."""
    def repl(m: re.Match[str]) -> str:
        prefix, num, after = m.group(1), m.group(2), m.group(3)
        if prefix in ("\\", "$") or after == "$":
            return m.group(0)
        return f"{prefix}\\${num}{after}"

    return re.sub(r"(^|[^\\$])\$(\d[\d,]*(?:\.\d+)?)($|[\s.,;:?!)\]])", repl, texto)


def sanear_latex_interno(expr: str) -> str:
    limpio = strip_textcolor(expr)
    limpio = re.sub(r"<\s*br\s*/?\s*>", " ", limpio, flags=re.IGNORECASE)
    limpio = RE_HTML.sub("", limpio)
    return limpio.replace("$$", "").strip()


def proteger_math(texto: str) -> tuple[str, list[tuple[str, bool]]]:
    tokens: list[tuple[str, bool]] = []
    texto = strip_textcolor(str(texto or ""))

    def repl_block(m: re.Match[str]) -> str:
        idx = len(tokens)
        tokens.append((sanear_latex_interno(m.group(1)), True))
        return f"__BGMATH_{idx}__"

    def repl_inline_paren(m: re.Match[str]) -> str:
        idx = len(tokens)
        tokens.append((sanear_latex_interno(m.group(1)), False))
        return f"__BGMATH_{idx}__"

    # 1) Proteger bloques explícitos $$...$$, \[...\] y \(...\)
    texto = re.sub(r"\$\$(.*?)\$\$", repl_block, texto, flags=re.DOTALL)
    texto = re.sub(r"\\\[(.*?)\\\]", repl_block, texto, flags=re.DOTALL)
    texto = re.sub(r"\\\((.*?)\\\)", repl_inline_paren, texto, flags=re.DOTALL)

    # 2) Escaneo secuencial de $...$ validando que sea fórmula real y no cruce etiquetas HTML
    salida: list[str] = []
    i = 0
    n = len(texto)
    while i < n:
        ch = texto[i]
        if ch == "$" and (i == 0 or texto[i - 1] != "\\"):
            j = i + 1
            encontrado = -1
            while j < n:
                if texto[j] == "$" and texto[j - 1] != "\\":
                    encontrado = j
                    break
                j += 1

            if encontrado != -1:
                candidato = texto[i + 1:encontrado]
                if parece_math_inline(candidato):
                    idx = len(tokens)
                    tokens.append((sanear_latex_interno(candidato), False))
                    salida.append(f"__BGMATH_{idx}__")
                    i = encontrado + 1
                    continue

            salida.append(ch)
            i += 1
        else:
            salida.append(ch)
            i += 1

    texto = "".join(salida).replace("$$", "")

    # 3) Escapar precios monetarios reales solo fuera de las fórmulas ya protegidas
    texto = escapar_moneda(texto)
    return texto, tokens

def corregir_negritas_con_math(texto: str) -> str:
    """Divide negritas **...** si envuelven expresiones $...$ para evitar asteriscos sueltos."""
    def repl(m: re.Match[str]) -> str:
        contenido = m.group(1)
        if "$" not in contenido:
            return m.group(0)
        partes = re.split(r"((?<!\\)\$(?:.+?)(?<!\\)\$)", contenido)
        salida = []
        for p in partes:
            if not p:
                continue
            if p.startswith("$") and p.endswith("$"):
                salida.append(p)
            elif p.strip():
                lead = p[:len(p) - len(p.lstrip())]
                trail = p[len(p.rstrip()):]
                salida.append(f"{lead}**{p.strip()}**{trail}")
            else:
                salida.append(p)
        return "".join(salida)

    return re.sub(r"\*\*([^*]+?)\*\*", repl, texto)


def restaurar_math(texto: str, tokens: list[tuple[str, bool]], forzar_inline: bool = True) -> str:
    def repl(m: re.Match[str]) -> str:
        idx = int(m.group(1))
        contenido, es_bloque = tokens[idx]
        if forzar_inline or not es_bloque:
            return f"${contenido}$"
        return f"$${contenido}$$"

    res = re.sub(r"__BGMATH_(\d+)__", repl, texto)
    if forzar_inline:
        res = res.replace("$$", "")
    res = RE_HTML.sub("", res)
    res = strip_textcolor(res)
    res = corregir_negritas_con_math(res)
    return res


class SimpleDOMNode:
    def __init__(self, tag: str, attrs: dict[str, str]):
        self.tag = tag.lower()
        self.attrs = attrs
        self.children: list[SimpleDOMNode | str] = []

    @property
    def classes(self) -> set[str]:
        return set(self.attrs.get("class", "").split())

    @property
    def style(self) -> str:
        return self.attrs.get("style", "").lower()


class SimpleDOMParser(HTMLParser):
    VOID_TAGS = {"br", "img", "hr", "input", "meta", "link"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.root = SimpleDOMNode("root", {})
        self.stack = [self.root]

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        attr_dict = {k.lower(): (v or "") for k, v in attrs}
        node = SimpleDOMNode(t, attr_dict)
        self.stack[-1].children.append(node)
        if t not in self.VOID_TAGS:
            self.stack.append(node)

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == t:
                del self.stack[i:]
                break

    def handle_data(self, data: str) -> None:
        if data:
            self.stack[-1].children.append(data)


def parse_dom(html_str: str) -> SimpleDOMNode:
    parser = SimpleDOMParser()
    parser.feed(html_str)
    parser.close()
    return parser.root


def find_all(node: SimpleDOMNode, predicate) -> list[SimpleDOMNode]:
    res: list[SimpleDOMNode] = []
    for c in node.children:
        if isinstance(c, SimpleDOMNode):
            if predicate(c):
                res.append(c)
            res.extend(find_all(c, predicate))
    return res


def dom_a_texto_inline(node: SimpleDOMNode | str) -> str:
    if isinstance(node, str):
        return node
    if node.tag == "br":
        return "\n"
    inner = "".join(dom_a_texto_inline(c) for c in node.children)
    if node.tag in ("b", "strong"):
        limpio = inner.strip()
        if not limpio:
            return ""
        if re.fullmatch(r"__BGMATH_\d+__", limpio):
            return f" {limpio} "
        return f"**{limpio}**"
    if node.tag == "li":
        return f"• {inner.strip()}\n"
    if node.tag in ("p", "div", "tr", "ul", "ol"):
        return inner + "\n"
    return inner


def normalizar_espacios(texto: str) -> str:
    texto = re.sub(r"[ \t]+\n", "\n", texto)
    texto = re.sub(r"\n[ \t]+", "\n", texto)
    texto = re.sub(r"\n{3,}", "\n\n", texto)
    texto = re.sub(r"[ \t]{2,}", " ", texto)
    texto = re.sub(r"\*\*\s*\*\*", "", texto)
    return texto.strip()


def quitar_negrita_externa(texto: str) -> str:
    t = texto.strip()
    if t.startswith("**") and t.endswith("**") and t.count("**") == 2:
        return t[2:-2].strip()
    return t


def limpiar_asteriscos_huerfanos(s: str) -> str:
    t = s.strip()
    if t.count("**") % 2 != 0:
        t = t.replace("**", "")
    return t.strip()


def separar_clave_valor_bullet(cuerpo: str) -> tuple[str, str]:
    """Separa un ítem de viñeta en (titulo, descripcion) sin partir pares **...**."""
    cuerpo = cuerpo.strip()

    m = re.match(r"^((?:[^:\n]|\$[^$]+\$){1,55}?):\*\*\s*(.+)$", cuerpo)
    if m:
        tit = limpiar_asteriscos_huerfanos(m.group(1).replace("**", ""))
        desc = limpiar_asteriscos_huerfanos(m.group(2))
        return tit, desc

    m2 = re.match(r"^\*\*([^*]+?)\*\*:\s*(.+)$", cuerpo)
    if m2:
        return m2.group(1).strip(), m2.group(2).strip()

    idx_colon = -1
    en_math = False
    for i, ch in enumerate(cuerpo):
        if ch == "$" and (i == 0 or cuerpo[i - 1] != "\\"):
            en_math = not en_math
        elif ch == ":" and not en_math and i <= 50:
            idx_colon = i
            break
    if idx_colon != -1:
        tit = limpiar_asteriscos_huerfanos(cuerpo[:idx_colon].replace("**", ""))
        desc = cuerpo[idx_colon + 1:].strip()
        if desc.count("**") % 2 != 0:
            desc = re.sub(r"^\*\*\s*", "", desc)
        desc = limpiar_asteriscos_huerfanos(desc)
        return tit, desc

    return cuerpo, ""


def inferir_tono(style: str, clases: set[str]) -> str:
    s = style.lower()
    if any(k in s for k in ("wrong", "#e74c3c", "#c0392b", "231, 76, 60", "#d35400", "#e67e22")) or "pill-red" in clases or "is-wrong" in clases:
        return "alerta"
    if any(k in s for k in ("success", "#2ecc71", "#27ae60", "46, 204, 113")) or "pill-green" in clases or "is-correct" in clases:
        return "exito"
    if any(k in s for k in ("secondary", "#16a085", "#8e44ad", "#9b59b6")) or "is-definition" in clases:
        return "definicion"
    return "principal"


def inferir_variante_callout(style: str) -> str:
    s = style.lower()
    if any(k in s for k in ("#e74c3c", "#c0392b", "wrong", "231, 76, 60")):
        return "advertencia"
    if any(k in s for k in ("#f39c12", "#f1c40f", "#d35400", "#e67e22")):
        return "truco"
    return "ejemplo"


def limpiar_html_texto(crudo: Any, extraer_formula_bloque: bool = False) -> tuple[str, str | None]:
    protegido, tokens = proteger_math(str(crudo or ""))
    root = parse_dom(protegido)
    texto = normalizar_espacios(dom_a_texto_inline(root))

    formula_extraida = None
    if extraer_formula_bloque:
        refs = [int(x) for x in re.findall(r"__BGMATH_(\d+)__", texto)]
        bloque_refs = [r for r in refs if tokens[r][1]]
        if bloque_refs:
            idx_obj = bloque_refs[-1]
            formula_extraida = sanear_latex_interno(tokens[idx_obj][0])
            texto = re.sub(rf"\s*__BGMATH_{idx_obj}__\s*", "\n", texto)
            texto = normalizar_espacios(texto)

    texto = restaurar_math(texto, tokens, forzar_inline=True)
    return texto, formula_extraida


def extraer_card_titulo_y_cuerpo(card: SimpleDOMNode, tokens: list[tuple[str, bool]]) -> dict[str, Any]:
    hijos = [c for c in card.children if isinstance(c, SimpleDOMNode)]
    tono = inferir_tono(card.style, card.classes)

    titulo = ""
    desc_partes: list[str] = []
    ul_items: list[dict[str, str]] = []

    if hijos:
        primero = hijos[0]
        if primero.tag in ("div", "h3", "h4", "strong", "b") and (
            any(w in primero.style for w in ("font-weight:bold", "font-weight:900", "font-weight:800", "font-weight: 700", "font-weight: bold"))
            or primero.tag in ("h3", "h4", "strong", "b")
        ):
            titulo = quitar_negrita_externa(
                restaurar_math(normalizar_espacios(dom_a_texto_inline(primero)).replace("\n", " "), tokens)
            )
            resto_nodos = hijos[1:]
        else:
            resto_nodos = hijos

        for n in resto_nodos:
            uls = [n] if n.tag == "ul" else find_all(n, lambda x: x.tag == "ul")
            if uls:
                if n.tag != "ul":
                    for sub in n.children:
                        if isinstance(sub, SimpleDOMNode) and sub.tag != "ul" and not find_all(sub, lambda x: x.tag == "ul"):
                            t_sub = restaurar_math(normalizar_espacios(dom_a_texto_inline(sub)), tokens)
                            if t_sub:
                                desc_partes.append(t_sub)
                for ul in uls:
                    for li in [c for c in ul.children if isinstance(c, SimpleDOMNode) and c.tag == "li"]:
                        t_li = restaurar_math(normalizar_espacios(dom_a_texto_inline(li)), tokens)
                        t_li = re.sub(r"^•\s*", "", t_li).strip()
                        if t_li:
                            tit_u, det_u = separar_clave_valor_bullet(t_li)
                            ul_items.append({"titulo": tit_u, "detalle": det_u})
            else:
                t_n = restaurar_math(normalizar_espacios(dom_a_texto_inline(n)), tokens)
                if t_n:
                    desc_partes.append(t_n)
    else:
        txt = restaurar_math(normalizar_espacios(dom_a_texto_inline(card)), tokens)
        if txt:
            desc_partes.append(txt)

    return {
        "titulo": titulo,
        "descripcion": "\n".join(desc_partes).strip(),
        "ul_items": ul_items,
        "tono": tono,
        "style": card.style,
    }


def parsear_lineas_estructuradas(texto: str) -> list[dict[str, Any]] | None:
    lineas = [l.strip() for l in texto.split("\n") if l.strip()]
    if len(lineas) < 2:
        return None

    # A) Lista numerada limpia (ej. 1. **Dalton:** ...)
    num_items = []
    otros_num = 0
    for l in lineas:
        m = re.match(r"^(\d+)\.\s+(.+)$", l)
        if m:
            tit, det = separar_clave_valor_bullet(m.group(2).strip())
            paso: dict[str, Any] = {"titulo": tit, "tono": "principal"}
            if det:
                paso["detalle"] = det
            num_items.append(paso)
        else:
            otros_num += 1
    if len(num_items) >= 3 and otros_num == 0:
        return [{"tipo": "pasos", "lista": num_items}]

    # B) Categorías numeradas con subviñetas o lista de viñetas $\bullet$ / •
    bullets = []
    encabezado = None
    notas_finales = []
    vistos_bullets = False
    cat_actual = None
    categorias = []

    for l in lineas:
        m_cat = re.match(r"^\d+\.\s+\*\*([^*]+?):?\*\*:?\s*(.*)$", l)
        m_bul = re.match(r"^(?:\$\\bullet\$|•)\s*(.+)$", l)
        if m_cat:
            if cat_actual:
                categorias.append(cat_actual)
            cat_actual = {
                "titulo": m_cat.group(1).rstrip(":").strip(),
                "subitems": [m_cat.group(2).strip()] if m_cat.group(2).strip() else [],
            }
            vistos_bullets = True
        elif m_bul and cat_actual is not None:
            cat_actual["subitems"].append(m_bul.group(1).strip())
        elif m_bul:
            vistos_bullets = True
            tit, desc = separar_clave_valor_bullet(m_bul.group(1).strip())
            bullets.append({"titulo": tit, "descripcion": desc, "tono": "principal"})
        else:
            if not vistos_bullets and encabezado is None:
                encabezado = l.replace("**", "").rstrip(":").strip()
            elif cat_actual is not None:
                cat_actual["subitems"].append(l)
            else:
                notas_finales.append(l)

    if cat_actual:
        categorias.append(cat_actual)

    if len(categorias) >= 2:
        items = [
            {
                "titulo": c["titulo"],
                "descripcion": "\n".join(f"• {s}" for s in c["subitems"]),
                "tono": "principal" if i % 2 == 0 else "definicion",
            }
            for i, c in enumerate(categorias)
        ]
        return [{"tipo": "comparacion", "items": items}]

    if len(bullets) >= 2:
        bloques_res: list[dict[str, Any]] = []
        b_comp: dict[str, Any] = {"tipo": "comparacion", "items": bullets}
        if encabezado:
            b_comp["titulo"] = encabezado
        bloques_res.append(b_comp)
        if notas_finales:
            bloques_res.append({
                "tipo": "destacado",
                "variante": "ejemplo",
                "texto": "\n".join(notas_finales),
            })
        return bloques_res

    return None


def html_a_bloques_v2(html_crudo: str) -> tuple[list[dict[str, Any]], bool]:
    """Convierte HTML de teoria v1 (contenido_html o formula) a bloques v2.0."""
    protegido, tokens = proteger_math(html_crudo)
    root = parse_dom(protegido)

    hijos_top = [c for c in root.children if isinstance(c, SimpleDOMNode)]
    contenedor = hijos_top[0] if len(hijos_top) == 1 and "example-card" in hijos_top[0].classes else root

    bloques: list[dict[str, Any]] = []

    # 1) Tablas HTML -> bloque 'tabla'
    tablas = find_all(contenedor, lambda n: n.tag == "table")
    if tablas:
        tabla = tablas[0]
        filas_tr = find_all(tabla, lambda n: n.tag == "tr")
        columnas: list[str] = []
        filas: list[list[Any]] = []
        for tr in filas_tr:
            ths = [c for c in tr.children if isinstance(c, SimpleDOMNode) and c.tag == "th"]
            tds = [c for c in tr.children if isinstance(c, SimpleDOMNode) and c.tag == "td"]
            if ths and not columnas:
                for th in ths:
                    txt = normalizar_espacios(dom_a_texto_inline(th)).replace("\n", " ")
                    columnas.append(restaurar_math(txt, tokens, forzar_inline=True))
            elif tds:
                fila: list[Any] = []
                for td in tds:
                    pills = find_all(td, lambda n: "pill-tag" in n.classes)
                    txt = normalizar_espacios(dom_a_texto_inline(td)).replace("\n", " ")
                    txt = restaurar_math(txt, tokens, forzar_inline=True)
                    if pills:
                        cl = pills[0].classes
                        tono = "alerta" if "pill-red" in cl else ("exito" if "pill-green" in cl else "info")
                        fila.append({"texto": txt, "etiquetaTono": tono})
                    else:
                        fila.append(txt)
                filas.append(fila)

        nota_pie = None
        for c in contenedor.children:
            if isinstance(c, SimpleDOMNode) and c.tag != "table" and not find_all(c, lambda n: n.tag == "table"):
                t = restaurar_math(normalizar_espacios(dom_a_texto_inline(c)).replace("\n", " "), tokens)
                if t:
                    nota_pie = t

        b_tab: dict[str, Any] = {"tipo": "tabla", "columnas": columnas, "filas": filas}
        if nota_pie:
            b_tab["notaPie"] = nota_pie
        bloques.append(b_tab)
        return bloques, False

    hijos_div = [c for c in contenedor.children if isinstance(c, SimpleDOMNode) and c.tag == "div"]

    # 2) Bloques apilados título + caja con border-right (Ecología, Biología)
    if len(hijos_div) >= 2:
        items_comp = []
        es_patron_pares = True
        for h in hijos_div:
            subdivs = [s for s in h.children if isinstance(s, SimpleDOMNode) and s.tag == "div"]
            if len(subdivs) == 2 and ("border-right" in subdivs[1].style or "font-weight:bold" in subdivs[0].style):
                tit = quitar_negrita_externa(
                    restaurar_math(normalizar_espacios(dom_a_texto_inline(subdivs[0])).replace("\n", " "), tokens)
                )
                desc = restaurar_math(normalizar_espacios(dom_a_texto_inline(subdivs[1])), tokens)
                tono = inferir_tono(subdivs[0].style + " " + subdivs[1].style, subdivs[0].classes)
                items_comp.append({"titulo": tit, "descripcion": desc, "tono": tono})
            else:
                es_patron_pares = False
                break
        if es_patron_pares and items_comp:
            bloques.append({"tipo": "comparacion", "items": items_comp})
            return bloques, False

    # 3) Grids (custom-grid-row, concept-grid o style="display:grid")
    grids = find_all(
        contenedor,
        lambda n: "custom-grid-row" in n.classes
        or "concept-grid" in n.classes
        or ("display:grid" in n.style.replace(" ", "")),
    )
    if grids:
        grid = grids[0]
        for c in contenedor.children:
            if isinstance(c, SimpleDOMNode) and c is not grid and grid not in find_all(c, lambda _: True):
                raw = normalizar_espacios(dom_a_texto_inline(c))
                m_solo = re.fullmatch(r"__BGMATH_(\d+)__", raw)
                if m_solo:
                    bloques.append({"tipo": "formula", "latex": sanear_latex_interno(tokens[int(m_solo.group(1))][0]), "tono": "definicion"})
                elif raw:
                    bloques.append({"tipo": "parrafo", "texto": restaurar_math(raw, tokens)})

        items = []
        for card in [c for c in grid.children if isinstance(c, SimpleDOMNode) and c.tag == "div"]:
            sub = [s for s in card.children if isinstance(s, SimpleDOMNode)]
            if len(sub) >= 3 and not find_all(card, lambda x: x.tag == "ul"):
                tit = quitar_negrita_externa(restaurar_math(normalizar_espacios(dom_a_texto_inline(sub[0])).replace("\n", " "), tokens))
                desc = restaurar_math(normalizar_espacios(dom_a_texto_inline(sub[1])), tokens)
                ej = restaurar_math(normalizar_espacios(dom_a_texto_inline(sub[2])), tokens)
                item: dict[str, Any] = {"titulo": tit, "descripcion": desc, "tono": inferir_tono(card.style, card.classes)}
                if ej:
                    item["ejemplo"] = ej
                items.append(item)
            else:
                info = extraer_card_titulo_y_cuerpo(card, tokens)
                if info["titulo"] or info["descripcion"] or info["ul_items"]:
                    desc = info["descripcion"]
                    if info["ul_items"]:
                        extra = "\n".join(
                            f"• **{u['titulo']}:** {u['detalle']}" if u["detalle"] else f"• {u['titulo']}"
                            for u in info["ul_items"]
                        )
                        desc = f"{desc}\n{extra}".strip()
                    items.append({
                        "titulo": info["titulo"] or "Concepto",
                        "descripcion": desc,
                        "tono": info["tono"],
                    })
        if items:
            bloques.append({"tipo": "comparacion", "items": items})
            return bloques, False

    # 4) Cajas hero-math-box -> bloques 'formula'
    heroes = find_all(contenedor, lambda n: "hero-math-box" in n.classes)
    if heroes:
        for h in hijos_div:
            txt = normalizar_espacios(dom_a_texto_inline(h))
            math_refs = re.findall(r"__BGMATH_(\d+)__", txt)
            if math_refs:
                latex_val = sanear_latex_interno(tokens[int(math_refs[0])][0])
                sin_math = normalizar_espacios(re.sub(r"__BGMATH_\d+__", "", txt))
                lineas = [l.strip() for l in sin_math.split("\n") if l.strip()]
                b_form: dict[str, Any] = {
                    "tipo": "formula",
                    "latex": latex_val,
                    "tono": inferir_tono(h.style, h.classes),
                }
                if lineas:
                    b_form["etiqueta"] = quitar_negrita_externa(restaurar_math(lineas[0], tokens))
                if len(lineas) > 1:
                    b_form["nota"] = restaurar_math(" ".join(lineas[1:]), tokens)
                bloques.append(b_form)
            elif txt:
                bloques.append({"tipo": "parrafo", "texto": restaurar_math(txt, tokens)})
        if bloques:
            return bloques, False

    # 5) Pasos numerados con círculos (Matemáticas)
    step_divs = [
        d for d in find_all(contenedor, lambda n: n.tag == "div")
        if len([c for c in d.children if isinstance(c, SimpleDOMNode)]) == 2
        and normalizar_espacios(
            dom_a_texto_inline([c for c in d.children if isinstance(c, SimpleDOMNode)][0])
        ).isdigit()
    ]
    if len(step_divs) >= 2:
        lista_pasos = []
        for sd in step_divs:
            hijos_sd = [c for c in sd.children if isinstance(c, SimpleDOMNode)]
            raw = normalizar_espacios(dom_a_texto_inline(hijos_sd[1]))
            m_math = re.search(r"__BGMATH_(\d+)__", raw)
            tono = inferir_tono(sd.style + " " + hijos_sd[0].style, sd.classes)
            if m_math:
                latex_val = sanear_latex_interno(tokens[int(m_math.group(1))][0])
                tit = normalizar_espacios(re.sub(r"__BGMATH_\d+__", "", raw)).rstrip(":").strip()
                paso: dict[str, Any] = {
                    "titulo": quitar_negrita_externa(restaurar_math(tit, tokens)) or "Paso",
                    "latex": latex_val,
                    "tono": tono,
                }
            else:
                paso = {"titulo": restaurar_math(raw, tokens), "tono": tono}
            lista_pasos.append(paso)

        b_pasos: dict[str, Any] = {"tipo": "pasos", "lista": lista_pasos}
        if hijos_div:
            m_first = re.search(r"__BGMATH_(\d+)__", dom_a_texto_inline(hijos_div[0]))
            if m_first and hijos_div[0] not in step_divs and not find_all(hijos_div[0], lambda n: n in step_divs):
                b_pasos["planteamiento"] = sanear_latex_interno(tokens[int(m_first.group(1))][0])
            m_last = re.search(r"__BGMATH_(\d+)__", dom_a_texto_inline(hijos_div[-1]))
            if m_last and hijos_div[-1] not in step_divs and not find_all(hijos_div[-1], lambda n: n in step_divs):
                b_pasos["resultado"] = sanear_latex_interno(tokens[int(m_last.group(1))][0])
        bloques.append(b_pasos)
        return bloques, False

    # 6) Tarjetas apiladas en flex column (Historia, Artes, Lenguaje, Sociales)
    if len(hijos_div) == 1 and "display:flex" in hijos_div[0].style.replace(" ", ""):
        flex_cards = [c for c in hijos_div[0].children if isinstance(c, SimpleDOMNode) and c.tag == "div"]
        if len(flex_cards) >= 2:
            items = []
            for fc in flex_cards:
                info = extraer_card_titulo_y_cuerpo(fc, tokens)
                desc = info["descripcion"]
                if info["ul_items"]:
                    extra = "\n".join(
                        f"• **{u['titulo']}:** {u['detalle']}" if u["detalle"] else f"• {u['titulo']}"
                        for u in info["ul_items"]
                    )
                    desc = f"{desc}\n{extra}".strip()
                items.append({
                    "titulo": info["titulo"] or "Punto clave",
                    "descripcion": desc,
                    "tono": info["tono"],
                })
            bloques.append({"tipo": "comparacion", "items": items})
            return bloques, False
        elif len(flex_cards) == 1:
            hijos_div = flex_cards

    # 7) Tarjeta única estructurada (border-left / border: / con <ul>)
    if len(hijos_div) == 1 and (
        "border-left" in hijos_div[0].style
        or "border:" in hijos_div[0].style
        or find_all(hijos_div[0], lambda n: n.tag == "ul")
    ):
        info = extraer_card_titulo_y_cuerpo(hijos_div[0], tokens)
        if info["ul_items"]:
            if info["titulo"] or info["descripcion"]:
                b_dest: dict[str, Any] = {
                    "tipo": "destacado",
                    "variante": inferir_variante_callout(info["style"]),
                    "texto": info["descripcion"] or info["titulo"],
                }
                if info["titulo"] and info["descripcion"]:
                    b_dest["titulo"] = info["titulo"]
                bloques.append(b_dest)
            bloques.append({
                "tipo": "pasos",
                "lista": [
                    (
                        {"titulo": u["titulo"], "detalle": u["detalle"], "tono": info["tono"]}
                        if u["detalle"]
                        else {"titulo": u["titulo"], "tono": info["tono"]}
                    )
                    for u in info["ul_items"]
                ],
            })
            return bloques, False
        elif info["titulo"] and info["descripcion"]:
            bloques.append({
                "tipo": "destacado",
                "variante": inferir_variante_callout(info["style"]),
                "titulo": info["titulo"],
                "texto": info["descripcion"],
            })
            return bloques, False

    # 8) Fórmula inicial $$...$$ + listas con $\bullet$ o numeradas (Química, Física)
    texto_raw = normalizar_espacios(dom_a_texto_inline(contenedor))
    formula_top = None
    m_top_math = re.match(r"^__BGMATH_(\d+)__\s*\n+(.*)$", texto_raw, flags=re.DOTALL)
    if m_top_math and tokens[int(m_top_math.group(1))][1]:
        formula_top = sanear_latex_interno(tokens[int(m_top_math.group(1))][0])
        texto_raw = m_top_math.group(2).strip()

    if formula_top:
        bloques.append({"tipo": "formula", "latex": formula_top, "tono": "principal"})

    texto_limpio = restaurar_math(texto_raw, tokens, forzar_inline=True)
    estructurados = parsear_lineas_estructuradas(texto_limpio)
    if estructurados:
        bloques.extend(estructurados)
        return bloques, False

    # 9) Fallback seguro
    m_unico = re.fullmatch(r"__BGMATH_(\d+)__", texto_raw)
    if m_unico and not formula_top:
        bloques.append({"tipo": "formula", "latex": sanear_latex_interno(tokens[int(m_unico.group(1))][0]), "tono": "principal"})
        return bloques, False

    if texto_limpio:
        lineas = [l.strip() for l in texto_limpio.split("\n") if l.strip()]
        if len(lineas) >= 2 and lineas[0].startswith("**") and lineas[0].endswith("**"):
            bloques.append({
                "tipo": "destacado",
                "variante": "ejemplo",
                "titulo": quitar_negrita_externa(lineas[0]).rstrip(":").strip(),
                "texto": "\n".join(lineas[1:]),
            })
        else:
            bloques.append({
                "tipo": "destacado",
                "variante": "ejemplo",
                "texto": texto_limpio,
            })
    return bloques, (not bool(formula_top))


def extraer_youtube_id(url_o_id: str) -> str | None:
    s = str(url_o_id or "").strip()
    if not s:
        return None
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", s):
        return s
    m = re.search(r"(?:youtu\.be/|v/|u/\w/|embed/|watch\?v=|&v=)([A-Za-z0-9_-]{11})", s)
    return m.group(1) if m else None


def extraer_duracion_min(valor: Any) -> int | None:
    if isinstance(valor, (int, float)):
        return int(valor)
    m = re.search(r"\d+", str(valor or ""))
    return int(m.group(0)) if m else None


def migrar_teoria(
    datos: dict[str, Any],
    info_tema: dict[str, Any],
    ruta_rel_str: str,
    revision_manual: list[dict[str, str]],
) -> dict[str, Any]:
    if datos.get("schemaVersion") == "2.0" and isinstance(datos.get("secciones"), list):
        return datos

    meta_v1 = datos.get("meta") if isinstance(datos.get("meta"), dict) else {}
    niveles_def = info_tema["niveles"]

    video_v2 = None
    vid_info = meta_v1.get("video_info") or datos.get("video_info")
    if isinstance(vid_info, dict):
        yt_id = extraer_youtube_id(vid_info.get("id_youtube") or vid_info.get("url") or "")
        if yt_id:
            video_v2 = {
                "youtubeId": yt_id,
                "duracionMin": extraer_duracion_min(vid_info.get("duracion")),
                "titulo": info_tema["tema"],
            }
    else:
        url_suelta = meta_v1.get("video_url") or datos.get("video_url")
        yt_id = extraer_youtube_id(url_suelta or "")
        if yt_id:
            video_v2 = {"youtubeId": yt_id, "duracionMin": None, "titulo": info_tema["tema"]}

    secciones_v2: list[dict[str, Any]] = []
    ids_usados: set[str] = set()

    for idx, item in enumerate(datos.get("contenido") or []):
        if not isinstance(item, dict):
            continue

        titulo_limpio = limpiar_titulo_seccion(item.get("titulo") or f"Sección {idx + 1}")
        base_id = slugify(titulo_limpio)[:42]
        sec_id = base_id
        contador = 2
        while sec_id in ids_usados:
            sec_id = f"{base_id}-{contador}"
            contador += 1
        ids_usados.add(sec_id)

        niveles_sec = [n for n in (item.get("niveles") or []) if n in NIVELES_VALIDOS] or list(niveles_def)
        bloques: list[dict[str, Any]] = []

        if item.get("texto"):
            txt, form_emb = limpiar_html_texto(item["texto"], extraer_formula_bloque=True)
            if txt:
                bloques.append({"tipo": "parrafo", "texto": txt})
            if form_emb:
                bloques.append({"tipo": "formula", "latex": form_emb, "tono": "principal"})

        if item.get("contenido_html"):
            blks, uso_fb = html_a_bloques_v2(str(item["contenido_html"]))
            bloques.extend(blks)
            if uso_fb:
                revision_manual.append({
                    "archivo": ruta_rel_str,
                    "seccion": titulo_limpio,
                    "motivo": "contenido_html convertido con bloque 'destacado' genérico",
                })
        elif item.get("formula"):
            form_raw = str(item["formula"]).strip()
            if RE_HTML.search(form_raw):
                blks, uso_fb = html_a_bloques_v2(form_raw)
                bloques.extend(blks)
                if uso_fb:
                    revision_manual.append({
                        "archivo": ruta_rel_str,
                        "seccion": titulo_limpio,
                        "motivo": "HTML en campo 'formula' convertido con bloque 'destacado' genérico",
                    })
            else:
                limpia = re.sub(r"^\$\$|\$\$$", "", form_raw).strip()
                limpia = re.sub(r"^\$|\$$", "", limpia).strip()
                limpia = sanear_latex_interno(limpia)
                if limpia:
                    bloques.append({"tipo": "formula", "latex": limpia, "tono": "principal"})

        if item.get("imagen"):
            bloques.append({
                "tipo": "imagen",
                "archivo": str(item["imagen"]).strip(),
                "alt": titulo_limpio,
            })

        seccion_obj: dict[str, Any] = {
            "id": sec_id,
            "titulo": titulo_limpio,
            "niveles": niveles_sec,
            "modos": ["escolar", "admision"],
            "bloques": bloques or [{"tipo": "parrafo", "texto": titulo_limpio}],
        }

        puntos_v1 = item.get("puntos_clave")
        if isinstance(puntos_v1, list) and puntos_v1:
            puntos_limpios = []
            for p in puntos_v1:
                pl, _ = limpiar_html_texto(p, extraer_formula_bloque=False)
                if pl:
                    puntos_limpios.append(pl.replace("\n", " "))
            if puntos_limpios:
                seccion_obj["puntosClave"] = puntos_limpios

        secciones_v2.append(seccion_obj)

    return {
        "schemaVersion": "2.0",
        "meta": {
            "id": info_tema["tema_id"],
            "materia": info_tema["materia"],
            "bloque": info_tema["bloque"],
            "tema": limpiar_titulo_seccion(meta_v1.get("tema") or info_tema["tema"]),
            "niveles": niveles_def,
            "modos": ["escolar", "admision"],
            "video": video_v2,
            "tags": meta_v1.get("tags") if isinstance(meta_v1.get("tags"), list) else [],
        },
        "secciones": secciones_v2,
    }


def normalizar_dificultad(valor: Any) -> str:
    v = str(valor or "intermedio").strip().lower()
    mapa = {
        "básico": "basico",
        "basico": "basico",
        "fácil": "basico",
        "facil": "basico",
        "intermedio": "intermedio",
        "medio": "intermedio",
        "avanzado": "avanzado",
        "difícil": "avanzado",
        "dificil": "avanzado",
    }
    return mapa.get(v, "intermedio")


def migrar_opcion(op_raw: Any, idx: int) -> dict[str, Any]:
    letras = "abcdefgh"
    op_id = letras[idx] if idx < len(letras) else f"op{idx}"
    s = strip_textcolor(str(op_raw or "").strip())

    m_block = re.fullmatch(r"\$\$(.+)\$\$", s, flags=re.DOTALL)
    if m_block and "$$" not in m_block.group(1):
        return {"id": op_id, "texto": sanear_latex_interno(m_block.group(1)), "esFormula": True}

    m_inline = re.fullmatch(r"\$([^$]+)\$", s)
    if m_inline:
        return {"id": op_id, "texto": sanear_latex_interno(m_inline.group(1)), "esFormula": True}

    limpio, _ = limpiar_html_texto(s, extraer_formula_bloque=False)
    return {"id": op_id, "texto": limpio.replace("\n", " ").strip(), "esFormula": False}


def migrar_explicacion(exp_raw: Any) -> dict[str, Any]:
    texto, formula = limpiar_html_texto(exp_raw, extraer_formula_bloque=True)
    lineas = [l.strip() for l in texto.split("\n") if l.strip()]
    pasos: list[str] = []
    texto_lineas: list[str] = []

    for l in lineas:
        m_bul = re.match(r"^(?:\$\\bullet\$|•|(?:-(?!-)|\*(?!\*))\s+)(.+)$", l)
        if m_bul:
            pasos.append(m_bul.group(1).strip())
        else:
            texto_lineas.append(l)

    res: dict[str, Any] = {
        "texto": "\n".join(texto_lineas).strip() or "Revisa el procedimiento paso a paso."
    }
    if pasos:
        res["pasos"] = pasos
    if formula:
        res["formula"] = sanear_latex_interno(formula)
    return res


def convertir_pregunta_v1(
    p: dict[str, Any],
    tema_id: str,
    niveles_def: list[str],
    secuencia: int,
    origen_tag: str = "",
) -> dict[str, Any] | None:
    opciones_raw = p.get("opciones")
    if not isinstance(opciones_raw, list) or len(opciones_raw) < 2:
        return None

    opciones_v2 = [migrar_opcion(o, i) for i, o in enumerate(opciones_raw)]

    correcta_raw = p.get("correcta", 0)
    if isinstance(correcta_raw, int) and 0 <= correcta_raw < len(opciones_v2):
        correcta_id = opciones_v2[correcta_raw]["id"]
    elif isinstance(correcta_raw, str) and any(o["id"] == correcta_raw for o in opciones_v2):
        correcta_id = correcta_raw
    else:
        correcta_id = opciones_v2[0]["id"]

    enunc_txt, enunc_form = limpiar_html_texto(p.get("pregunta", ""), extraer_formula_bloque=True)
    if not enunc_txt and enunc_form:
        enunc_txt = "Resuelve la siguiente expresión:"

    subtema_limpio, _ = limpiar_html_texto(p.get("subtema") or p.get("tema") or "General", extraer_formula_bloque=False)
    pista_raw = p.get("pista")
    pista_limpia = limpiar_html_texto(pista_raw, extraer_formula_bloque=False)[0] if pista_raw else None

    niveles_p = [n for n in (p.get("niveles") or []) if n in NIVELES_VALIDOS] or list(niveles_def)
    pid_sufijo = f"{origen_tag}-{secuencia:03d}" if origen_tag else f"{secuencia:03d}"

    return {
        "id": f"{tema_id}-{pid_sufijo}",
        "tipo": "opcion_multiple",
        "dificultad": normalizar_dificultad(p.get("dificultad") or p.get("nivel")),
        "niveles": niveles_p,
        "modos": ["escolar", "admision"],
        "subtema": subtema_limpio.replace("\n", " ").strip() or "General",
        "seccionTeoriaId": p.get("seccionTeoriaId") or None,
        "enunciado": {
            "texto": enunc_txt,
            "formula": enunc_form,
            "imagen": p.get("imagen") or None,
        },
        "opciones": opciones_v2,
        "correcta": correcta_id,
        "pista": pista_limpia,
        "explicacion": migrar_explicacion(p.get("explicacion", "")),
    }


def recolectar_preguntas_redistribuidas(carpeta_origen: Path) -> dict[str, list[dict[str, Any]]]:
    bolsa: dict[str, list[dict[str, Any]]] = defaultdict(list)

    for rel in sorted(CARPETAS_OBSOLETAS):
        ruta = carpeta_origen / rel / "problemas.json"
        if not ruta.exists():
            continue
        datos = leer_json(ruta)
        lista = datos if isinstance(datos, list) else (datos.get("preguntas") if isinstance(datos, dict) else [])
        for p in lista:
            if not isinstance(p, dict):
                continue
            pid = str(p.get("id") or "")
            pref = "-".join(pid.split("-")[:2])

            if pref == "alg-121":
                tema_p = str(p.get("tema") or "")
                destino = (
                    "matematicas/algebra/lenguaje"
                    if tema_p in ("Lenguaje Algebraico", "Valor Numérico")
                    else "matematicas/algebra/exponentes"
                )
            else:
                destino = MAPA_PREFIJOS_REDISTRIBUCION.get(pref)

            if destino:
                bolsa[destino].append(p)
            else:
                print(f"AVISO: Prefijo no mapeado '{pref}' en {rel} (id={pid})")

    return bolsa


def construir_catalogo_desde_temarios(
    carpeta_origen: Path,
    carpeta_destino: Path,
) -> tuple[dict[str, dict[str, Any]], list[dict[str, Any]]]:
    catalogo: dict[str, dict[str, Any]] = {}
    temario_global_nuevo: list[dict[str, Any]] = []
    tema_ids_usados: set[str] = set()

    ruta_index = carpeta_origen / "index_materias.json"
    materias = leer_json(ruta_index) or []
    escribir_json(carpeta_destino / "index_materias.json", materias)

    for mat in materias:
        ruta_tem_str = str(mat.get("ruta_temario") or "")
        rel_tem = ruta_tem_str[len("data/"):] if ruta_tem_str.startswith("data/") else ruta_tem_str
        ruta_tem_src = carpeta_origen / rel_tem
        temario = leer_json(ruta_tem_src)
        if not isinstance(temario, dict):
            continue

        escribir_json(carpeta_destino / rel_tem, temario)
        temario_global_nuevo.append(temario)

        ruta_base = str(temario.get("ruta_base") or "")
        rel_base = ruta_base[len("data/"):] if ruta_base.startswith("data/") else Path(rel_tem).parent.as_posix()
        area = temario.get("area") or mat.get("titulo") or "General"

        for bloque in temario.get("bloques") or []:
            carp_bloque = bloque.get("carpeta", "")
            nom_bloque = bloque.get("titulo_corto") or carp_bloque
            for tema in bloque.get("temas") or []:
                carp_tema = tema.get("carpeta", "")
                clave_rel = f"{rel_base}/{carp_bloque}/{carp_tema}"
                niveles = [n for n in (tema.get("niveles") or []) if n in NIVELES_VALIDOS]
                if not niveles:
                    niveles = ["secundaria", "prepa", "uni"]

                # Prefijo compacto para materia/bloque + slug COMPLETO del tema (evita colisiones _1/_2)
                partes = clave_rel.split("/")
                base_id = (
                    f"{slugify(partes[0])[:4]}-{slugify(partes[1])[:12]}-{slugify(partes[2])}"
                    if len(partes) >= 3
                    else slugify(clave_rel)
                )
                tema_id = base_id
                suf = 2
                while tema_id in tema_ids_usados:
                    tema_id = f"{base_id}-{suf}"
                    suf += 1
                tema_ids_usados.add(tema_id)

                catalogo[clave_rel] = {
                    "tema_id": tema_id,
                    "materia": area,
                    "bloque": nom_bloque,
                    "tema": tema.get("nombre") or carp_tema,
                    "niveles": niveles,
                }

    escribir_json(carpeta_destino / "temario.json", temario_global_nuevo)
    return catalogo, temario_global_nuevo


def main() -> None:
    parser = argparse.ArgumentParser(description="Migra data/ (v1) a data_v2/ (v2.0) sin modificar data/.")
    parser.add_argument("--origen", default="data", help="Carpeta origen de solo lectura (default: data)")
    parser.add_argument("--destino", default="data_v2", help="Carpeta destino nueva (default: data_v2)")
    args = parser.parse_args()

    raiz = Path.cwd()
    origen = (raiz / args.origen).resolve()
    destino = (raiz / args.destino).resolve()

    if not origen.exists():
        print(f"ERROR: No existe la carpeta origen: {origen}")
        raise SystemExit(1)
    if origen == destino:
        print("ERROR: La carpeta destino debe ser distinta a la carpeta origen para proteger tus datos.")
        raise SystemExit(1)

    if destino.exists():
        shutil.rmtree(destino)
    destino.mkdir(parents=True, exist_ok=True)

    catalogo, temario_global = construir_catalogo_desde_temarios(origen, destino)
    bolsa_redist = recolectar_preguntas_redistribuidas(origen)

    activos_copiados = 0
    for archivo in origen.rglob("*"):
        if not archivo.is_file() or archivo.suffix.lower() == ".json":
            continue
        rel_posix = archivo.relative_to(origen).as_posix()
        if any(rel_posix.startswith(obs + "/") for obs in CARPETAS_OBSOLETAS):
            continue
        dest_file = destino / rel_posix
        dest_file.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(archivo, dest_file)
        activos_copiados += 1

    revision_manual: list[dict[str, str]] = []
    stats = {
        "teorias_migradas": 0,
        "teorias_ya_v2": 0,
        "problemas_migrados": 0,
        "problemas_ya_v2": 0,
        "preguntas_totales_v2": 0,
        "preguntas_redistribuidas_agregadas": 0,
        "activos_copiados": activos_copiados,
    }

    for clave_rel, info in sorted(catalogo.items()):
        carp_src = origen / clave_rel
        carp_dst = destino / clave_rel
        carp_dst.mkdir(parents=True, exist_ok=True)

        ruta_teoria = carp_src / "teoria.json"
        if ruta_teoria.exists():
            datos_t = leer_json(ruta_teoria)
            if isinstance(datos_t, dict):
                era_v2 = datos_t.get("schemaVersion") == "2.0" and isinstance(datos_t.get("secciones"), list)
                teoria_v2 = migrar_teoria(datos_t, info, f"{args.destino}/{clave_rel}/teoria.json", revision_manual)
                escribir_json(carp_dst / "teoria.json", teoria_v2)
                if era_v2:
                    stats["teorias_ya_v2"] += 1
                else:
                    stats["teorias_migradas"] += 1

        ruta_prob = carp_src / "problemas.json"
        extras_v1 = bolsa_redist.get(clave_rel, [])
        datos_p = leer_json(ruta_prob) if ruta_prob.exists() else None

        if datos_p is not None or extras_v1:
            era_v2 = (
                isinstance(datos_p, dict)
                and datos_p.get("schemaVersion") == "2.0"
                and isinstance(datos_p.get("preguntas"), list)
            )

            if era_v2:
                tema_id_real = datos_p.get("temaId") or info["tema_id"]
                preguntas_v2 = list(datos_p["preguntas"])
                stats["problemas_ya_v2"] += 1
            else:
                tema_id_real = info["tema_id"]
                lista_base = (
                    datos_p
                    if isinstance(datos_p, list)
                    else (datos_p.get("preguntas") if isinstance(datos_p, dict) else [])
                )
                preguntas_v2 = []
                for idx, q in enumerate(lista_base, start=1):
                    if isinstance(q, dict):
                        conv = convertir_pregunta_v1(q, tema_id_real, info["niveles"], idx)
                        if conv:
                            preguntas_v2.append(conv)
                stats["problemas_migrados"] += 1

            ids_existentes = {q.get("id") for q in preguntas_v2}
            for idx_e, q_ext in enumerate(extras_v1, start=1):
                conv = convertir_pregunta_v1(q_ext, tema_id_real, info["niveles"], idx_e, origen_tag="r")
                if not conv:
                    continue
                while conv["id"] in ids_existentes:
                    conv["id"] += "x"
                ids_existentes.add(conv["id"])
                preguntas_v2.append(conv)
                stats["preguntas_redistribuidas_agregadas"] += 1

            escribir_json(
                carp_dst / "problemas.json",
                {
                    "schemaVersion": "2.0",
                    "temaId": tema_id_real,
                    "preguntas": preguntas_v2,
                },
            )
            stats["preguntas_totales_v2"] += len(preguntas_v2)

    ruta_rep = raiz / "migracion_revision_manual.json"
    escribir_json(
        ruta_rep,
        {
            "estadisticas": stats,
            "areas_en_temario_global": len(temario_global),
            "pendientes_revision_visual": revision_manual,
        },
    )

    print("\n" + "=" * 72)
    print("  MIGRACIÓN A ESQUEMA v2.0 COMPLETADA (v2.1)")
    print("=" * 72)
    print(f"Carpeta generada               : {destino.name}/ (origen '{origen.name}/' intacto)")
    print(f"Temario global regenerado      : {len(temario_global)} áreas")
    print(f"teoria.json migrados / ya v2   : {stats['teorias_migradas']} / {stats['teorias_ya_v2']}")
    print(f"problemas.json migrados / ya v2: {stats['problemas_migrados']} / {stats['problemas_ya_v2']}")
    print(f"Preguntas totales en data_v2   : {stats['preguntas_totales_v2']}")
    print(f"Preguntas redistribuidas       : {stats['preguntas_redistribuidas_agregadas']}")
    print(f"Imágenes/activos copiados      : {stats['activos_copiados']}")
    print(f"Secciones para revisión visual : {len(revision_manual)} (ver {ruta_rep.name})")
    print("=" * 72 + "\n")


if __name__ == "__main__":
    main()
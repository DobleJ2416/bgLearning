/**
 * Renderizador seguro de texto enriquecido (**negrita**, saltos de línea)
 * y expresiones LaTeX con KaTeX usando nodos del DOM (cero HTML crudo desde JSON).
 */

function renderizarKaTeX(latex, destino, displayMode = false) {
    const limpio = String(latex ?? "").trim();
    if (!limpio) return;

    if (window.katex && typeof window.katex.render === "function") {
        try {
            window.katex.render(limpio, destino, {
                displayMode,
                throwOnError: false,
                strict: "ignore"
            });
            return;
        } catch (err) {
            console.warn("KaTeX no pudo renderizar la expresión:", limpio, err);
        }
    }

    // Respaldo seguro si KaTeX aún no terminó de cargar
    destino.textContent = displayMode ? `$$${limpio}$$` : `$${limpio}$`;
}

/**
 * Convierte un segmento de texto plano en nodos seguros soportando **negrita** y \n.
 */
function crearNodosTextoPlano(texto) {
    const fragmento = document.createDocumentFragment();
    const lineas = texto.split("\n");

    lineas.forEach((linea, idxLinea) => {
        if (idxLinea > 0) {
            fragmento.appendChild(document.createElement("br"));
        }

        const partes = linea.split(/(\*\*[^*]+\*\*)/g);
        for (const parte of partes) {
            if (!parte) continue;
            if (parte.startsWith("**") && parte.endsWith("**") && parte.length > 4) {
                const strong = document.createElement("strong");
                strong.textContent = parte.slice(2, -2);
                fragmento.appendChild(strong);
            } else {
                fragmento.appendChild(document.createTextNode(parte));
            }
        }
    });

    return fragmento;
}

/**
 * Renderiza texto con matemáticas en línea ($...$) y formato mínimo seguro.
 */
export function renderizarTextoEnriquecido(texto, contenedor) {
    contenedor.replaceChildren();
    if (texto === null || texto === undefined || texto === "") return;

    const entrada = String(texto);
    const fragmento = document.createDocumentFragment();

    // Detecta expresiones $...$ ignorando \$ escapado
    const regexInline = /(?<!\\)\$(.+?)(?<!\\)\$/g;
    let ultimoIndice = 0;
    let coincidencia;

    while ((coincidencia = regexInline.exec(entrada)) !== null) {
        if (coincidencia.index > ultimoIndice) {
            const textoPrevio = entrada
                .slice(ultimoIndice, coincidencia.index)
                .replace(/\\\$/g, "$");
            fragmento.appendChild(crearNodosTextoPlano(textoPrevio));
        }

        const spanMath = document.createElement("span");
        spanMath.className = "math-inline";
        renderizarKaTeX(coincidencia[1], spanMath, false);
        fragmento.appendChild(spanMath);

        ultimoIndice = regexInline.lastIndex;
    }

    if (ultimoIndice < entrada.length) {
        const resto = entrada.slice(ultimoIndice).replace(/\\\$/g, "$");
        fragmento.appendChild(crearNodosTextoPlano(resto));
    }

    contenedor.appendChild(fragmento);
}

/**
 * Renderiza una fórmula pura en bloque centrado (sin delimitadores $$).
 */
export function renderizarBloqueLatex(latex, contenedor) {
    contenedor.replaceChildren();
    if (!latex) return;
    renderizarKaTeX(latex, contenedor, true);
}

/**
 * Renderiza una opción del quiz: fórmula pura si `esFormula` es true,
 * o texto enriquecido si es texto mixto.
 */
export function renderizarOpcionContenido(opcion, contenedor) {
    contenedor.replaceChildren();
    if (!opcion) return;

    if (opcion.esFormula) {
        const span = document.createElement("span");
        span.className = "math-option";
        renderizarKaTeX(opcion.texto, span, false);
        contenedor.appendChild(span);
    } else {
        renderizarTextoEnriquecido(opcion.texto, contenedor);
    }
}

/**
 * Estima la longitud visual de una opción limpiando comandos de LaTeX
 * para decidir correctamente entre cuadrícula (2 columnas) y lista (1 columna).
 */
export function estimarLongitudVisual(opcion) {
    const texto = String(opcion?.texto ?? "");
    if (!opcion?.esFormula) {
        return texto.replace(/\*\*/g, "").length;
    }

    return texto
        .replace(/\\[a-zA-Z]+/g, "X")
        .replace(/[{}^_\\]/g, "")
        .trim()
        .length;
}
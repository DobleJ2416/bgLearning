/**
 * Vista de lección teórica v2.0.
 * Renderiza de forma segura los 7 bloques declarativos (parrafo, formula,
 * comparacion, tabla, pasos, destacado, imagen) con soporte completo para
 * texto enriquecido y KaTeX en todos los campos de contenido.
 */
import { NIVELES_EDUCATIVOS } from "../core/config.js";
import { renderizarTextoEnriquecido, renderizarBloqueLatex } from "./mathRenderer.js";

const ICONOS_DESTACADO = {
    truco: "💡",
    advertencia: "⚠️",
    ejemplo: "📌",
    cita: "💬"
};

function el(tag, clase = "", texto = null) {
    const node = document.createElement(tag);
    if (clase) node.className = clase;
    if (texto !== null && texto !== undefined) node.textContent = String(texto);
    return node;
}

function elRich(tag, clase = "", texto = null) {
    const node = document.createElement(tag);
    if (clase) node.className = clase;
    if (texto !== null && texto !== undefined && String(texto) !== "") {
        renderizarTextoEnriquecido(String(texto), node);
    }
    return node;
}

function resolverRutaImagen(rutaTema, archivo) {
    const limpio = String(archivo || "").trim();
    if (!limpio) return "";
    if (/^https?:\/\//i.test(limpio)) return limpio;

    const sinBarra = limpio.replace(/^\/+/, "");
    const base = String(rutaTema || "").replace(/\/+$/, "");
    if (sinBarra.includes("/")) return `${base}/${sinBarra}`;
    return `${base}/imagenes/${sinBarra}`;
}

export class TheoryView {
    constructor(rootEl, callbacks = {}) {
        this.root = rootEl;
        this.callbacks = callbacks;
        this._highlightTimer = null;
    }

    render({
        teoria,
        rutaTema = "",
        nivel = "secundaria",
        modoActivo = "escolar",
        tienePreguntas = true,
        seccionInicialId = null
    }) {
        if (!this.root || !teoria) return;

        const meta = teoria.meta || {};
        const seccionesBase = Array.isArray(teoria.secciones) ? teoria.secciones : [];

        // Filtrar secciones por nivel y modo, con respaldo completo si el filtro dejara 0
        let secciones = seccionesBase.filter((sec) => {
            const okNivel = !Array.isArray(sec.niveles) || sec.niveles.length === 0 || sec.niveles.includes(nivel);
            const okModo = !Array.isArray(sec.modos) || sec.modos.length === 0 || sec.modos.includes(modoActivo);
            return okNivel && okModo;
        });
        if (secciones.length === 0) secciones = seccionesBase;

        const layout = el("div", "theory-layout");

        // 1. Cabecera de la lección
        layout.appendChild(this._crearCabecera({ meta, nivel, modoActivo }));

        // 2. Índice rápido de secciones (TOC)
        if (secciones.length > 1) {
            layout.appendChild(this._crearIndice(secciones));
        }

        // 3. Cuerpo de secciones
        const sectionsWrap = el("div", "theory-sections");
        secciones.forEach((seccion, idx) => {
            sectionsWrap.appendChild(this._crearSeccion(seccion, idx, rutaTema));
        });
        layout.appendChild(sectionsWrap);

        // 4. Pie con acciones (Video y Practicar)
        layout.appendChild(this._crearPie({ teoria, meta, rutaTema, tienePreguntas, modoActivo }));

        this.root.replaceChildren(layout);

        // Saltar y resaltar sección específica (ej. desde un fallo en quiz o resultados)
        if (seccionInicialId) {
            requestAnimationFrame(() => this.irASeccion(seccionInicialId));
        }
    }

    irASeccion(seccionId) {
        if (!this.root || !seccionId) return;
        const secciones = this.root.querySelectorAll(".theory-section[data-section-id]");
        const objetivo = Array.from(secciones).find((s) => s.dataset.sectionId === seccionId);
        if (!objetivo) return;

        objetivo.scrollIntoView({ behavior: "smooth", block: "start" });
        secciones.forEach((s) => s.classList.remove("section-highlight"));
        objetivo.classList.add("section-highlight");

        clearTimeout(this._highlightTimer);
        this._highlightTimer = setTimeout(() => {
            objetivo.classList.remove("section-highlight");
        }, 2200);
    }

    _crearCabecera({ meta, nivel, modoActivo }) {
        const header = el("header", "theory-header");
        const top = el("div", "theory-header-top");

        const btnVolver = el("button", "btn btn-secondary", "← Volver");
        btnVolver.type = "button";
        btnVolver.onclick = () => this.callbacks.onVolver?.();

        const badges = el("div", "theory-badges");
        const infoNivel = NIVELES_EDUCATIVOS[nivel] || NIVELES_EDUCATIVOS.secundaria;
        badges.appendChild(el("span", "pill pill-neutral", `${infoNivel.icono} ${infoNivel.texto}`));

        const esAdmision = modoActivo === "admision";
        badges.appendChild(
            el(
                "span",
                `pill ${esAdmision ? "pill-mode-admision" : "pill-mode-escolar"}`,
                esAdmision ? "🎓 Admisión" : "📚 Repaso Escolar"
            )
        );

        top.append(btnVolver, badges);
        header.appendChild(top);

        const rutaMiga = [meta.materia, meta.bloque].filter(Boolean).join(" · ");
        if (rutaMiga) {
            header.appendChild(elRich("p", "theory-breadcrumb", rutaMiga));
        }

        header.appendChild(elRich("h1", "theory-title", meta.tema || "Lección"));
        return header;
    }

    _crearIndice(secciones) {
        const nav = el("nav", "theory-toc");
        nav.setAttribute("aria-label", "Secciones de la lección");

        secciones.forEach((sec, idx) => {
            const chip = elRich("button", "toc-chip", `${idx + 1}. ${sec.titulo || `Sección ${idx + 1}`}`);
            chip.type = "button";
            chip.onclick = () => this.irASeccion(sec.id);
            nav.appendChild(chip);
        });

        return nav;
    }

    _crearSeccion(seccion, idx, rutaTema) {
        const article = el("article", "theory-section");
        if (seccion.id) article.dataset.sectionId = seccion.id;

        const head = el("div", "theory-section-head");
        head.appendChild(elRich("h2", "theory-section-title", `${idx + 1}. ${seccion.titulo || ""}`));

        if (
            Array.isArray(seccion.niveles) &&
            seccion.niveles.length === 1 &&
            seccion.niveles[0] === "uni"
        ) {
            head.appendChild(el("span", "pill pill-uni", "🎓 Nivel Universidad"));
        }

        article.appendChild(head);

        const bloques = Array.isArray(seccion.bloques) ? seccion.bloques : [];
        bloques.forEach((bloque) => {
            const nodo = this._renderBloque(bloque, rutaTema);
            if (nodo) article.appendChild(nodo);
        });

        if (Array.isArray(seccion.puntosClave) && seccion.puntosClave.length > 0) {
            const box = el("aside", "theory-keypoints");
            box.appendChild(el("h3", "theory-keypoints-title", "Puntos clave"));
            const ul = el("ul", "theory-keypoints-list");
            seccion.puntosClave.forEach((punto) => {
                ul.appendChild(elRich("li", "", punto));
            });
            box.appendChild(ul);
            article.appendChild(box);
        }

        return article;
    }

    _renderBloque(bloque, rutaTema) {
        if (!bloque || typeof bloque !== "object") return null;

        switch (bloque.tipo) {
            case "parrafo":
                return this._renderParrafo(bloque);
            case "formula":
                return this._renderFormula(bloque);
            case "comparacion":
                return this._renderComparacion(bloque);
            case "tabla":
                return this._renderTabla(bloque);
            case "pasos":
                return this._renderPasos(bloque);
            case "destacado":
                return this._renderDestacado(bloque);
            case "imagen":
                return this._renderImagen(bloque, rutaTema);
            default:
                return null;
        }
    }

    _renderParrafo(bloque) {
        if (!bloque.texto) return null;
        return elRich("p", "block-paragraph", bloque.texto);
    }

    _renderFormula(bloque) {
        const tono = bloque.tono ? `tone-${bloque.tono}` : "";
        const box = el("div", `block-formula ${tono}`.trim());

        if (bloque.etiqueta) {
            box.appendChild(elRich("span", "block-formula-label", bloque.etiqueta));
        }

        if (bloque.latex) {
            const mathWrap = el("div", "block-formula-math");
            renderizarBloqueLatex(String(bloque.latex), mathWrap);
            box.appendChild(mathWrap);
        }

        if (bloque.nota) {
            box.appendChild(elRich("p", "block-formula-note", bloque.nota));
        }

        return box;
    }

    _renderComparacion(bloque) {
        const wrap = el("div", "block-comparison");
        if (bloque.titulo) {
            wrap.appendChild(elRich("h3", "block-subtitle", bloque.titulo));
        }

        const grid = el("div", "comparison-grid");
        const items = Array.isArray(bloque.items) ? bloque.items : [];

        items.forEach((item) => {
            if (!item || typeof item !== "object") return;
            const tono = item.tono ? `tone-${item.tono}` : "";
            const card = el("div", `comparison-card ${tono}`.trim());

            if (item.titulo) {
                card.appendChild(elRich("h4", "comparison-title", item.titulo));
            }
            if (item.descripcion) {
                card.appendChild(elRich("p", "comparison-desc", item.descripcion));
            }
            if (item.ejemplo) {
                card.appendChild(elRich("div", "comparison-example", item.ejemplo));
            }

            grid.appendChild(card);
        });

        wrap.appendChild(grid);
        return wrap;
    }

    _renderTabla(bloque) {
        const wrap = el("div", "block-table");
        if (bloque.titulo) {
            wrap.appendChild(elRich("h3", "block-subtitle", bloque.titulo));
        }

        const scroll = el("div", "table-scroll");
        const table = el("table", "theory-table");

        const columnas = Array.isArray(bloque.columnas) ? bloque.columnas : [];
        if (columnas.length > 0) {
            const thead = el("thead");
            const trHead = el("tr");
            columnas.forEach((col) => {
                trHead.appendChild(elRich("th", "", col));
            });
            thead.appendChild(trHead);
            table.appendChild(thead);
        }

        const filas = Array.isArray(bloque.filas) ? bloque.filas : [];
        if (filas.length > 0) {
            const tbody = el("tbody");
            filas.forEach((fila) => {
                if (!Array.isArray(fila)) return;
                const tr = el("tr");
                fila.forEach((celda) => {
                    if (celda && typeof celda === "object") {
                        const td = el("td");
                        const tono = celda.etiquetaTono || "info";
                        td.appendChild(elRich("span", `pill tone-${tono}`, celda.texto));
                        tr.appendChild(td);
                    } else {
                        tr.appendChild(elRich("td", "", celda));
                    }
                });
                tbody.appendChild(tr);
            });
            table.appendChild(tbody);
        }

        scroll.appendChild(table);
        wrap.appendChild(scroll);

        if (bloque.notaPie) {
            wrap.appendChild(elRich("p", "block-table-footnote", bloque.notaPie));
        }

        return wrap;
    }

    _renderPasos(bloque) {
        const box = el("div", "block-steps");
        if (bloque.titulo) {
            box.appendChild(elRich("h3", "block-subtitle", bloque.titulo));
        }

        if (bloque.planteamiento) {
            const prob = el("div", "steps-problem");
            renderizarBloqueLatex(String(bloque.planteamiento), prob);
            box.appendChild(prob);
        }

        const lista = Array.isArray(bloque.lista) ? bloque.lista : [];
        if (lista.length > 0) {
            const ol = el("ol", "steps-list");
            lista.forEach((paso, idx) => {
                if (!paso || typeof paso !== "object") return;
                const tono = paso.tono ? `tone-${paso.tono}` : "";
                const li = el("li", `step-item ${tono}`.trim());

                li.appendChild(el("span", "step-number", String(idx + 1)));

                const body = el("div", "step-body");
                if (paso.titulo) {
                    body.appendChild(elRich("strong", "step-title", paso.titulo));
                }
                if (paso.detalle) {
                    body.appendChild(elRich("p", "step-detail", paso.detalle));
                }
                if (paso.latex) {
                    const mathBox = el("div", "step-math");
                    renderizarBloqueLatex(String(paso.latex), mathBox);
                    body.appendChild(mathBox);
                }

                li.appendChild(body);
                ol.appendChild(li);
            });
            box.appendChild(ol);
        }

        if (bloque.resultado) {
            const res = el("div", "steps-result");
            res.appendChild(el("span", "steps-result-label", "Resultado"));
            const resMath = el("div", "steps-result-math");
            renderizarBloqueLatex(String(bloque.resultado), resMath);
            res.appendChild(resMath);
            box.appendChild(res);
        }

        return box;
    }

    _renderDestacado(bloque) {
        const variante = bloque.variante || "ejemplo";
        const box = el("aside", `block-callout callout-${variante}`);
        const icono = ICONOS_DESTACADO[variante] || "📌";

        if (bloque.titulo) {
            const head = el("div", "callout-head");
            head.appendChild(el("span", "", icono));
            head.appendChild(elRich("strong", "", bloque.titulo));
            box.appendChild(head);
        } else {
            const head = el("div", "callout-head");
            head.appendChild(el("span", "", icono));
            box.appendChild(head);
        }

        if (bloque.texto) {
            box.appendChild(elRich("p", "callout-text", bloque.texto));
        }

        return box;
    }

    _renderImagen(bloque, rutaTema) {
        const fig = el("figure", "block-image");
        const src = resolverRutaImagen(rutaTema, bloque.archivo);

        if (src) {
            const img = document.createElement("img");
            img.src = src;
            img.alt = String(bloque.alt || "Ilustración de apoyo");
            img.loading = "lazy";
            img.onerror = () => {
                const fallback = el("div", "image-fallback", `🖼️ Imagen no disponible: ${bloque.archivo}`);
                img.replaceWith(fallback);
            };
            fig.appendChild(img);
        }

        if (bloque.pie) {
            fig.appendChild(elRich("figcaption", "block-image-caption", bloque.pie));
        }

        return fig;
    }

    _crearPie({ teoria, meta, rutaTema, tienePreguntas, modoActivo }) {
        const footer = el("footer", "theory-footer");

        if (meta.video && meta.video.youtubeId) {
            const duracion = meta.video.duracionMin ? ` (${meta.video.duracionMin} min)` : "";
            const btnVideo = el("button", "btn btn-outline-video", `📺 Ver video${duracion}`);
            btnVideo.type = "button";
            btnVideo.onclick = () => {
                this.callbacks.onAbrirVideo?.({
                    youtubeId: meta.video.youtubeId,
                    titulo: meta.video.titulo || meta.tema || "Video de apoyo"
                });
            };
            footer.appendChild(btnVideo);
        }

        if (tienePreguntas) {
            const textoQuiz = modoActivo === "admision" ? "🎓 Practicar modo admisión →" : "✏️ Practicar tema →";
            const btnQuiz = el("button", "btn btn-primary", textoQuiz);
            btnQuiz.type = "button";
            btnQuiz.onclick = () => {
                this.callbacks.onIniciarQuiz?.({ rutaTema, teoria });
            };
            footer.appendChild(btnQuiz);
        }

        return footer;
    }
}
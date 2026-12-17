/**
 * Vista interactiva del examen conectada a QuizEngine.
 * Soporta Modo Escolar (pistas, feedback inmediato, repaso teórico)
 * y Modo Admisión (temporizador, bandera de revisión, navegación libre).
 */
import {
    renderizarTextoEnriquecido,
    renderizarBloqueLatex,
    renderizarOpcionContenido,
    estimarLongitudVisual
} from "./mathRenderer.js";

const ETIQUETAS_DIFICULTAD = {
    basico: "Básico",
    intermedio: "Intermedio",
    avanzado: "Avanzado"
};

function formatearTiempo(segundos) {
    const s = Math.max(0, Math.floor(segundos));
    const min = String(Math.floor(s / 60)).padStart(2, "0");
    const seg = String(s % 60).padStart(2, "0");
    return `${min}:${seg}`;
}

function crearElemento(tag, clase = "", texto = null) {
    const el = document.createElement(tag);
    if (clase) el.className = clase;
    if (texto !== null) el.textContent = texto;
    return el;
}

export class QuizView {
    constructor(contenedorRaiz, engine, callbacks = {}) {
        this.root = contenedorRaiz;
        this.engine = engine;
        this.callbacks = callbacks;

        this._timerId = null;
        this._segundosRestantes = 0;
        this._rutaTemaActual = "";
        this._ultimoFeedback = null;
        this._enlazarEventos();
    }

    _enlazarEventos() {
        if (!this.root) return;

        this.root.addEventListener("click", (e) => {
            const target = e.target.closest("[data-action]");
            if (!target) return;

            const accion = target.dataset.action;

            if (accion === "salir") {
                const estado = this.engine.obtenerEstadoPublico();
                this.callbacks.onSolicitarSalida?.(estado);
            } else if (accion === "elegir-opcion") {
                this._manejarRespuesta(target.dataset.opcionId);
            } else if (accion === "usar-pista") {
                this._mostrarPista();
            } else if (accion === "marcar-revision") {
                this.engine.alternarMarcaRevision();
                this.render();
            } else if (accion === "ir-pregunta") {
                const idx = Number(target.dataset.indice);
                if (!Number.isNaN(idx)) {
                    this._ultimoFeedback = null;
                    this.engine.irAPregunta(idx);
                    this.render();
                }
            } else if (accion === "anterior") {
                this._ultimoFeedback = null;
                this.engine.anterior();
                this.render();
            } else if (accion === "siguiente") {
                this._ultimoFeedback = null;
                const sig = this.engine.siguiente();
                if (sig) this.render();
            } else if (accion === "finalizar") {
                this._finalizarSesion(false);
            } else if (accion === "repasar-teoria") {
                this._detenerTemporizador();
                this.callbacks.onRepasarTeoria?.({
                    rutaTema: this._rutaTemaActual,
                    seccionTeoriaId: target.dataset.seccionId || null
                });
            }
        });
    }

    iniciar({ rutaTema = "" } = {}) {
        this._rutaTemaActual = rutaTema;
        this._ultimoFeedback = null;
        this._detenerTemporizador();

        const estado = this.engine.obtenerEstadoPublico();
        if (!estado) return;

        if (estado.reglas.temporizadorActivo && estado.duracionLimiteSeg > 0) {
            this._segundosRestantes = estado.duracionLimiteSeg;
            this._iniciarTemporizador();
        }

        this.render();
    }

    _iniciarTemporizador() {
        this._detenerTemporizador();
        this._timerId = setInterval(() => {
            this._segundosRestantes--;
            const timerEl = this.root?.querySelector("[data-role='quiz-timer']");
            if (timerEl) {
                timerEl.textContent = `⏱ ${formatearTiempo(this._segundosRestantes)}`;
                timerEl.classList.toggle("is-urgent", this._segundosRestantes <= 60);
            }

            if (this._segundosRestantes <= 0) {
                this._finalizarSesion(true);
            }
        }, 1000);
    }

    _detenerTemporizador() {
        if (this._timerId) {
            clearInterval(this._timerId);
            this._timerId = null;
        }
    }

    destruir() {
        this._detenerTemporizador();
        this._ultimoFeedback = null;
    }

    _manejarRespuesta(opcionId) {
        const res = this.engine.responder(opcionId);
        if (!res.ok) return;

        if (res.revelada) {
            this._ultimoFeedback = res;
            this.callbacks.onReproducirSonido?.(res.esCorrecta ? "correct" : "wrong");
        } else {
            this.callbacks.onReproducirSonido?.("click");
        }

        this.render();
    }

    _mostrarPista() {
        const pista = this.engine.usarPista();
        if (!pista) return;

        const pistaBox = this.root?.querySelector("[data-role='hint-box']");
        const btnPista = this.root?.querySelector("[data-action='usar-pista']");
        if (pistaBox) {
            pistaBox.classList.remove("hidden");
            renderizarTextoEnriquecido(pista, pistaBox);
        }
        if (btnPista) {
            btnPista.disabled = true;
            btnPista.textContent = "💡 Pista revelada";
        }
    }

    _finalizarSesion(porTiempoAgotado) {
        this._detenerTemporizador();
        const resultado = this.engine.finalizar({ porTiempoAgotado });
        if (resultado) {
            this.callbacks.onFinalizar?.(resultado);
        }
    }

    render() {
        if (!this.root) return;
        const estado = this.engine.obtenerEstadoPublico();
        if (!estado) return;

        const {
            reglas,
            temaNombre,
            indiceActual,
            totalPreguntas,
            preguntaActual,
            estadoActual,
            mapaNavegacion
        } = estado;

        const shell = crearElemento("div", `quiz-shell mode-${estado.modo}`);

        // 1. Cabecera del examen
        shell.appendChild(this._crearCabecera(estado));

        // 2. Paleta de navegación (solo en modo Admisión / navegación libre)
        if (reglas.navegacionLibre) {
            shell.appendChild(this._crearMapaNavegacion(mapaNavegacion, indiceActual));
        }

        // 3. Cuerpo dividido (Enunciado | Opciones + Feedback)
        const cuerpo = crearElemento("div", "quiz-split");

        // --- Columna izquierda: Enunciado ---
        const colIzq = crearElemento("div", "quiz-question-pane");

        const metaRow = crearElemento("div", "quiz-meta-row");
        metaRow.appendChild(crearElemento("span", "pill pill-primary", temaNombre));
        if (preguntaActual.subtema) {
            metaRow.appendChild(crearElemento("span", "pill pill-neutral", preguntaActual.subtema));
        }
        if (preguntaActual.dificultad) {
            metaRow.appendChild(crearElemento(
                "span",
                `pill diff-${preguntaActual.dificultad}`,
                ETIQUETAS_DIFICULTAD[preguntaActual.dificultad] || preguntaActual.dificultad
            ));
        }
        colIzq.appendChild(metaRow);

        const enunciadoTexto = crearElemento("h2", "quiz-question-text");
        renderizarTextoEnriquecido(preguntaActual.enunciado?.texto || "", enunciadoTexto);
        colIzq.appendChild(enunciadoTexto);

        if (preguntaActual.enunciado?.formula) {
            const formulaBox = crearElemento("div", "quiz-question-formula");
            renderizarBloqueLatex(preguntaActual.enunciado.formula, formulaBox);
            colIzq.appendChild(formulaBox);
        }

        if (preguntaActual.enunciado?.imagen && this._rutaTemaActual) {
            const fig = crearElemento("figure", "quiz-question-image");
            const img = document.createElement("img");
            const archivo = preguntaActual.enunciado.imagen;
            img.src = archivo.includes("/")
                ? `${this._rutaTemaActual}/${archivo}`
                : `${this._rutaTemaActual}/imagenes/${archivo}`;
            img.alt = "Gráfico del problema";
            img.loading = "lazy";
            fig.appendChild(img);
            colIzq.appendChild(fig);
        }

        // Herramientas de apoyo (Pista en escolar / Bandera en admisión)
        const herramientas = crearElemento("div", "quiz-tools-row");
        if (preguntaActual.tienePista && !estadoActual.bloqueada) {
            const btnPista = crearElemento(
                "button",
                "btn btn-ghost",
                estadoActual.usoPista ? "💡 Pista revelada" : "💡 Ver pista"
            );
            btnPista.type = "button";
            btnPista.dataset.action = "usar-pista";
            btnPista.disabled = estadoActual.usoPista;
            herramientas.appendChild(btnPista);
        }
        if (reglas.navegacionLibre) {
            const btnMarca = crearElemento(
                "button",
                `btn btn-ghost ${estadoActual.marcadaParaRevisar ? "is-flagged" : ""}`,
                estadoActual.marcadaParaRevisar ? "🚩 Marcada para revisar" : "⚑ Marcar para revisar"
            );
            btnMarca.type = "button";
            btnMarca.dataset.action = "marcar-revision";
            herramientas.appendChild(btnMarca);
        }
        if (herramientas.childElementCount > 0) {
            colIzq.appendChild(herramientas);
        }

        const pistaBox = crearElemento("div", "quiz-hint-box hidden");
        pistaBox.dataset.role = "hint-box";
        colIzq.appendChild(pistaBox);

        // --- Columna derecha: Opciones y retroalimentación ---
        const colDer = crearElemento("div", "quiz-options-pane");
        colDer.appendChild(this._crearOpciones(preguntaActual.opciones, estadoActual, reglas));

        if (reglas.retroalimentacionInmediata && this._ultimoFeedback) {
            colDer.appendChild(this._crearPanelFeedback(this._ultimoFeedback));
        }

        colDer.appendChild(this._crearControlesPie(estado));

        cuerpo.append(colIzq, colDer);
        shell.appendChild(cuerpo);

        this.root.replaceChildren(shell);
    }

    _crearCabecera(estado) {
        const header = crearElemento("header", "quiz-header");

        const btnSalir = crearElemento("button", "btn-icon", "✕");
        btnSalir.type = "button";
        btnSalir.dataset.action = "salir";
        btnSalir.setAttribute("aria-label", "Salir del examen");

        const progresoWrap = crearElemento("div", "quiz-progress-wrap");
        const porcentaje = Math.round(((estado.indiceActual + 1) / estado.totalPreguntas) * 100);
        const track = crearElemento("div", "progress-track");
        const fill = crearElemento("div", "progress-fill");
        fill.style.width = `${porcentaje}%`;
        track.appendChild(fill);
        progresoWrap.appendChild(track);

        const contador = crearElemento(
            "span",
            "quiz-counter",
            `${estado.indiceActual + 1} / ${estado.totalPreguntas}`
        );

        header.append(btnSalir, progresoWrap, contador);

        if (estado.reglas.temporizadorActivo) {
            const timer = crearElemento(
                "span",
                `quiz-timer ${this._segundosRestantes <= 60 ? "is-urgent" : ""}`,
                `⏱ ${formatearTiempo(this._segundosRestantes)}`
            );
            timer.dataset.role = "quiz-timer";
            header.appendChild(timer);
        }

        return header;
    }

    _crearMapaNavegacion(mapa, indiceActual) {
        const nav = crearElemento("nav", "quiz-nav-palette");
        nav.setAttribute("aria-label", "Navegación de preguntas");

        for (const item of mapa) {
            const clases = ["palette-dot"];
            if (item.indice === indiceActual) clases.push("is-current");
            if (item.respondida) clases.push("is-answered");
            if (item.marcada) clases.push("is-flagged");

            const btn = crearElemento("button", clases.join(" "), String(item.indice + 1));
            btn.type = "button";
            btn.dataset.action = "ir-pregunta";
            btn.dataset.indice = String(item.indice);
            nav.appendChild(btn);
        }
        return nav;
    }

    _crearOpciones(opciones, estadoActual, reglas) {
        // Calcular diseño usando longitud visual real (sin penalizar comandos LaTeX)
        const algunaLarga = opciones.some((o) => estimarLongitudVisual(o) > 18);
        const grid = crearElemento("div", `options-container ${algunaLarga ? "layout-list" : "layout-grid"}`);

        opciones.forEach((op, idx) => {
            const btn = crearElemento("button", "option-btn");
            btn.type = "button";
            btn.dataset.action = "elegir-opcion";
            btn.dataset.opcionId = op.id;

            const esElegida = estadoActual.opcionElegida === op.id;

            if (reglas.retroalimentacionInmediata && this._ultimoFeedback) {
                btn.disabled = true;
                if (op.id === this._ultimoFeedback.correctaId) {
                    btn.classList.add("is-correct");
                } else if (esElegida && !this._ultimoFeedback.esCorrecta) {
                    btn.classList.add("is-wrong");
                }
            } else if (esElegida) {
                btn.classList.add("is-selected");
            }

            const letra = crearElemento("span", "option-letter", String.fromCharCode(65 + idx));
            const contenido = crearElemento("span", "option-content");
            renderizarOpcionContenido(op, contenido);

            btn.append(letra, contenido);
            grid.appendChild(btn);
        });

        return grid;
    }

    _crearPanelFeedback(fb) {
        const box = crearElemento("div", `quiz-feedback ${fb.esCorrecta ? "is-correct" : "is-wrong"}`);
        box.setAttribute("role", "status");

        const titulo = crearElemento(
            "strong",
            "feedback-title",
            fb.esCorrecta ? "✓ Respuesta correcta" : "✕ Respuesta incorrecta"
        );
        box.appendChild(titulo);

        if (fb.explicacion?.texto) {
            const p = crearElemento("p", "feedback-text");
            renderizarTextoEnriquecido(fb.explicacion.texto, p);
            box.appendChild(p);
        }

        if (Array.isArray(fb.explicacion?.pasos) && fb.explicacion.pasos.length > 0) {
            const ul = crearElemento("ul", "feedback-steps");
            for (const paso of fb.explicacion.pasos) {
                const li = document.createElement("li");
                renderizarTextoEnriquecido(paso, li);
                ul.appendChild(li);
            }
            box.appendChild(ul);
        }

        if (fb.explicacion?.formula) {
            const fBox = crearElemento("div", "feedback-formula");
            renderizarBloqueLatex(fb.explicacion.formula, fBox);
            box.appendChild(fBox);
        }

        if (!fb.esCorrecta && fb.seccionTeoriaId && this._rutaTemaActual) {
            const btnRepaso = crearElemento("button", "btn btn-link-theory", "📖 Repasar esta sección en la teoría");
            btnRepaso.type = "button";
            btnRepaso.dataset.action = "repasar-teoria";
            btnRepaso.dataset.seccionId = fb.seccionTeoriaId;
            box.appendChild(btnRepaso);
        }

        return box;
    }

    _crearControlesPie(estado) {
        const footer = crearElemento("div", "quiz-footer-actions");
        const esUltima = estado.indiceActual >= estado.totalPreguntas - 1;

        if (estado.reglas.navegacionLibre) {
            const btnPrev = crearElemento("button", "btn btn-secondary", "← Anterior");
            btnPrev.type = "button";
            btnPrev.dataset.action = "anterior";
            btnPrev.disabled = estado.indiceActual === 0;
            footer.appendChild(btnPrev);

            if (!esUltima) {
                const btnNext = crearElemento("button", "btn btn-primary", "Siguiente →");
                btnNext.type = "button";
                btnNext.dataset.action = "siguiente";
                footer.appendChild(btnNext);
            }

            const btnEntregar = crearElemento(
                "button",
                esUltima ? "btn btn-primary" : "btn btn-outline",
                `Entregar simulacro (${estado.respondidas}/${estado.totalPreguntas})`
            );
            btnEntregar.type = "button";
            btnEntregar.dataset.action = "finalizar";
            footer.appendChild(btnEntregar);
            return footer;
        }

        // Modo con retroalimentación inmediata: avanzar solo tras responder
        if (this._ultimoFeedback) {
            const btnAvanzar = crearElemento(
                "button",
                "btn btn-primary",
                esUltima ? "Ver resultados →" : "Siguiente pregunta →"
            );
            btnAvanzar.type = "button";
            btnAvanzar.dataset.action = esUltima ? "finalizar" : "siguiente";
            footer.appendChild(btnAvanzar);
        }

        return footer;
    }
}
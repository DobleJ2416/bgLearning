/**
 * Vista de resultados detallados tras finalizar una sesión.
 * Permite relanzar solo los errores o saltar directo a la sección teórica fallada.
 */
import { renderizarTextoEnriquecido, renderizarBloqueLatex, renderizarOpcionContenido } from "./mathRenderer.js";

function el(tag, clase = "", texto = null) {
    const node = document.createElement(tag);
    if (clase) node.className = clase;
    if (texto !== null) node.textContent = texto;
    return node;
}

function formatearDuracion(seg) {
    const m = Math.floor(seg / 60);
    const s = seg % 60;
    return m > 0 ? `${m} min ${s} s` : `${s} s`;
}

export class ResultsView {
    constructor(rootEl, callbacks = {}) {
        this.root = rootEl;
        this.callbacks = callbacks;
    }

    render({ resultado, recompensa }) {
        if (!this.root || !resultado) return;

        const layout = el("div", "results-layout");

        // 1. Tarjeta principal
        const hero = el("section", "results-hero-card");

        const titulos = {
            perfecto: "¡Perfección absoluta! 🏆",
            aprobado: "¡Muy buen trabajo! 🌟",
            repasar: "Buen intento, toca reforzar 💪"
        };
        hero.appendChild(el("h1", "", titulos[recompensa.nivelResultado] || "Sesión finalizada"));

        if (resultado.porTiempoAgotado) {
            hero.appendChild(el("span", "pill tone-alerta", "⏱ Tiempo agotado"));
        }

        const estrellas = el("div");
        estrellas.style.fontSize = "2rem";
        estrellas.style.margin = "8px 0";
        estrellas.textContent = "★".repeat(recompensa.estrellas) + "☆".repeat(3 - recompensa.estrellas);
        hero.appendChild(estrellas);

        hero.appendChild(el("div", "results-score-big", `${resultado.porcentaje}%`));
        hero.appendChild(el(
            "p",
            "",
            `${resultado.tema} · ${resultado.aciertos} aciertos de ${resultado.total} · ${formatearDuracion(resultado.tiempoTotalSeg)}`
        ));

        const xpBadge = el("span", "pill pill-primary", `+${recompensa.xpGanada} XP ganados`);
        xpBadge.style.marginTop = "10px";
        hero.appendChild(xpBadge);

        // Botones de acción directa
        const acciones = el("div", "results-actions-bar");

        const btnDashboard = el("button", "btn btn-secondary", "🏠 Volver al panel");
        btnDashboard.type = "button";
        btnDashboard.onclick = () => this.callbacks.onVolverPanel?.();
        acciones.appendChild(btnDashboard);

        if (resultado.idsFallados.length > 0 && resultado.rutaTema) {
            const btnErrores = el(
                "button",
                "btn btn-primary",
                `🎯 Practicar mis ${resultado.idsFallados.length} fallos`
            );
            btnErrores.type = "button";
            btnErrores.onclick = () => this.callbacks.onPracticarErroresTema?.(resultado);
            acciones.appendChild(btnErrores);
        }

        if (resultado.seccionesARepasar.length > 0 && resultado.rutaTema) {
            const btnTeoria = el("button", "btn btn-outline", "📖 Repasar teoría fallada");
            btnTeoria.type = "button";
            btnTeoria.onclick = () => this.callbacks.onRepasarTeoria?.({
                rutaTema: resultado.rutaTema,
                seccionTeoriaId: resultado.seccionesARepasar[0]
            });
            acciones.appendChild(btnTeoria);
        }

        hero.appendChild(acciones);
        layout.appendChild(hero);

        // 2. Desglose por dificultad y por subtema
        const grid = el("div", "results-breakdown-grid");

        const panelDif = el("section", "results-panel");
        panelDif.appendChild(el("h3", "", "Desempeño por dificultad"));
        const listaDif = el("div", "form-stack");
        listaDif.style.marginTop = "12px";

        const etiquetasDif = { basico: "Básico", intermedio: "Intermedio", avanzado: "Avanzado" };
        for (const [clave, datos] of Object.entries(resultado.porDificultad || {})) {
            if (datos.total === 0) continue;
            const pct = Math.round((datos.aciertos / datos.total) * 100);
            const fila = el("div", "history-item-btn");
            fila.appendChild(el("strong", "", etiquetasDif[clave] || clave));
            fila.appendChild(el("span", `pill diff-${clave}`, `${datos.aciertos}/${datos.total} (${pct}%)`));
            listaDif.appendChild(fila);
        }
        panelDif.appendChild(listaDif);

        const panelSub = el("section", "results-panel");
        panelSub.appendChild(el("h3", "", "Diagnóstico por subtema"));
        const listaSub = el("div", "form-stack");
        listaSub.style.marginTop = "12px";

        for (const [subtema, datos] of Object.entries(resultado.porSubtema || {})) {
            const pct = Math.round((datos.aciertos / datos.total) * 100);
            const fila = el("div", "history-item-btn");
            fila.appendChild(el("strong", "", subtema));
            const tono = pct >= 80 ? "tone-exito" : (pct >= 50 ? "diff-intermedio" : "tone-alerta");
            fila.appendChild(el("span", `pill ${tono}`, `${datos.aciertos}/${datos.total}`));
            listaSub.appendChild(fila);
        }
        panelSub.appendChild(listaSub);

        grid.append(panelDif, panelSub);
        layout.appendChild(grid);

        // 3. Revisión completa de preguntas
        const panelRev = el("section", "results-panel");
        panelRev.appendChild(el("h3", "", "Revisión de reactivos"));
        const stack = el("div", "form-stack");
        stack.style.marginTop = "14px";

        (resultado.detalles || []).forEach((item, idx) => {
            const card = el("div", `quiz-feedback ${item.estado === "correct" ? "is-correct" : "is-wrong"}`);
            card.style.marginTop = "0";

            const icono = item.estado === "correct" ? "✓" : (item.estado === "omitted" ? "•" : "✕");
            card.appendChild(el("strong", "feedback-title", `${icono} Pregunta ${idx + 1} · ${item.subtema}`));

            const enunc = el("p", "feedback-text");
            renderizarTextoEnriquecido(item.enunciado?.texto || "", enunc);
            card.appendChild(enunc);

            if (item.enunciado?.formula) {
                const f = el("div", "feedback-formula");
                renderizarBloqueLatex(item.enunciado.formula, f);
                card.appendChild(f);
            }

            if (item.opcionCorrecta) {
                const lineaResp = el("p", "feedback-text");
                lineaResp.appendChild(el("strong", "", "Respuesta correcta: "));
                const val = el("span");
                renderizarOpcionContenido(item.opcionCorrecta, val);
                lineaResp.appendChild(val);
                card.appendChild(lineaResp);
            }

            if (item.explicacion?.texto) {
                const exp = el("p", "feedback-text");
                renderizarTextoEnriquecido(item.explicacion.texto, exp);
                card.appendChild(exp);
            }

            if (item.estado !== "correct" && item.seccionTeoriaId && resultado.rutaTema) {
                const btnSec = el("button", "btn btn-link-theory", "📖 Ir a esta sección en la teoría");
                btnSec.type = "button";
                btnSec.onclick = () => this.callbacks.onRepasarTeoria?.({
                    rutaTema: resultado.rutaTema,
                    seccionTeoriaId: item.seccionTeoriaId
                });
                card.appendChild(btnSec);
            }

            stack.appendChild(card);
        });

        panelRev.appendChild(stack);
        layout.appendChild(panelRev);

        this.root.replaceChildren(layout);
    }
}
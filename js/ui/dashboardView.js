/**
 * Vista del panel principal y barra superior sincronizados con el Store.
 */
import { NIVELES_EDUCATIVOS } from "../core/config.js";
import { calcularNivelYProgreso, evaluarEstadoRacha } from "../engine/gamification.js";

function el(tag, clase = "", texto = null) {
    const node = document.createElement(tag);
    if (clase) node.className = clase;
    if (texto !== null) node.textContent = texto;
    return node;
}

export class DashboardView {
    constructor(callbacks = {}) {
        this.callbacks = callbacks;
        this._materias = [];
        this._materiaSeleccionada = null;
        this._temarioActual = null;
        this._enlazarEventos();
    }

    _enlazarEventos() {
        const dash = document.getElementById("view-dashboard");
        if (!dash) return;

        dash.addEventListener("click", (e) => {
            const btn = e.target.closest("[data-action]");
            if (!btn) return;

            const accion = btn.dataset.action;
            if (accion === "cambiar-modo") {
                this.callbacks.onCambiarModo?.(btn.dataset.modo);
            } else if (accion === "abrir-perfil") {
                this.callbacks.onAbrirPerfil?.();
            } else if (accion === "iniciar-diario") {
                this.callbacks.onIniciarDiario?.();
            } else if (accion === "repasar-errores") {
                this.callbacks.onRepasarErrores?.();
            } else if (accion === "abrir-simulacro") {
                this.callbacks.onAbrirSimulacro?.();
            } else if (accion === "abrir-ultimo-resumen") {
                this.callbacks.onAbrirUltimoResumen?.();
            } else if (accion === "abrir-indice-materia") {
                if (this._materiaSeleccionada && this._temarioActual) {
                    this.callbacks.onAbrirIndiceMateria?.({
                        materia: this._materiaSeleccionada,
                        temario: this._temarioActual
                    });
                }
            } else if (accion === "scroll-materias") {
                const ribbon = document.getElementById("subject-tabs");
                const dir = Number(btn.dataset.dir) || 1;
                ribbon?.scrollBy({ left: dir * 240, behavior: "smooth" });
            }
        });
    }

    sync(state) {
        const { auth, perfil, preferencias, progreso } = state;

        // 1. Atributos globales de tema y modo
        document.body.dataset.theme = preferencias.tema;
        document.body.dataset.mode = perfil.modoActivo;

        const btnTema = document.getElementById("btn-quick-theme");
        if (btnTema) btnTema.textContent = preferencias.tema === "oscuro" ? "☀️" : "🌙";

        // 2. Cabecera y menú de usuario
        const inicial = auth.autenticado
            ? (perfil.nombre || "E").charAt(0).toUpperCase()
            : "👤";

        const setText = (id, txt) => {
            const node = document.getElementById(id);
            if (node) node.textContent = txt;
        };

        setText("header-avatar", inicial);
        setText("menu-avatar", inicial);
        setText("header-username", auth.autenticado ? perfil.nombre : "Invitado");
        setText("menu-username", auth.autenticado ? perfil.nombre : "Invitado");
        setText("menu-role", auth.autenticado ? (auth.email || "Cuenta sincronizada") : "Modo local sin cuenta");

        document.getElementById("menu-btn-login")?.classList.toggle("hidden", auth.autenticado);
        document.getElementById("menu-btn-logout")?.classList.toggle("hidden", !auth.autenticado);

        // 3. Selector de enfoque dual + Copy del Hero
        const esAdmision = perfil.modoActivo === "admision";
        const tabEscolar = document.getElementById("tab-mode-escolar");
        const tabAdmision = document.getElementById("tab-mode-admision");

        tabEscolar?.classList.toggle("is-active", !esAdmision);
        tabEscolar?.setAttribute("aria-selected", String(!esAdmision));
        tabAdmision?.classList.toggle("is-active", esAdmision);
        tabAdmision?.setAttribute("aria-selected", String(esAdmision));

        setText(
            "dash-greeting",
            auth.autenticado ? `Hola, ${perfil.nombre}` : "Tu ruta bloque a bloque"
        );
        setText(
            "dash-headline",
            esAdmision ? "Prepárate para tu examen de admisión" : "Domina tus materias paso a paso"
        );
        setText(
            "dash-subtitle",
            esAdmision
                ? "Practica con simulacros cronometrados, sin pistas y diagnóstico por subtema."
                : "Repasa por grado con explicaciones claras, pistas guiadas y ejercicios equilibrados."
        );

        document.getElementById("card-simulacro")?.classList.toggle("hidden", !esAdmision);

        // 4. Nivel educativo
        const infoNivel = NIVELES_EDUCATIVOS[perfil.nivel] || NIVELES_EDUCATIVOS.secundaria;
        setText("dash-level-icon", infoNivel.icono);
        setText("dash-level-text", infoNivel.texto);

        // 5. Racha y Desafío Diario
        const racha = evaluarEstadoRacha(progreso.rachaActual, progreso.ultimaRachaISO);
        setText("dash-streak-text", `${racha.rachaVigente} ${racha.rachaVigente === 1 ? "día" : "días"}`);
        const streakIcon = document.getElementById("dash-streak-icon");
        streakIcon?.classList.toggle("is-inactive", !racha.completadoHoy);

        const dailyPill = document.getElementById("daily-status-pill");
        if (dailyPill) {
            dailyPill.textContent = racha.completadoHoy ? "Completado" : "Pendiente";
            dailyPill.className = `pill ${racha.completadoHoy ? "tone-exito" : "pill-neutral"}`;
        }
        setText(
            "daily-subtitle",
            racha.completadoHoy ? "¡Racha asegurada por hoy!" : "Mantén tu racha activa (+1 día)"
        );

        // 6. Barra de XP
        const xpInfo = calcularNivelYProgreso(progreso.xp);
        setText("dash-xp-level", String(xpInfo.nivel));
        setText("dash-xp-rank", xpInfo.rango);
        setText("dash-xp-numbers", `${xpInfo.xpEnNivel} / ${xpInfo.xpNecesaria} XP`);
        const fill = document.getElementById("dash-xp-fill");
        if (fill) fill.style.width = `${xpInfo.porcentaje}%`;

        // 7. Tarjeta de errores activos
        const totalErrores = progreso.erroresActivos.length;
        const errPill = document.getElementById("errors-count-pill");
        if (errPill) {
            errPill.textContent = String(totalErrores);
            errPill.className = `pill ${totalErrores > 0 ? "tone-alerta" : "pill-neutral"}`;
        }
        setText(
            "errors-subtitle",
            totalErrores > 0
                ? `${totalErrores} reactivo${totalErrores === 1 ? "" : "s"} por reforzar`
                : "Sin fallos pendientes"
        );

        // 8. Último repaso
        const ultimo = progreso.historial[0] || null;
        if (ultimo) {
            setText("last-session-title", ultimo.tema || "Último repaso");
            const fecha = ultimo.fecha ? new Date(ultimo.fecha).toLocaleDateString() : "";
            setText("last-session-meta", `${fecha} · ${ultimo.puntaje || ""}`);
            setText("last-session-score", `${Math.round(ultimo.porcentaje || 0)}%`);
        } else {
            setText("last-session-title", "Último repaso");
            setText("last-session-meta", "Completa tu primera práctica");
            setText("last-session-score", "--");
        }

        // Re-filtrar bloques visibles si ya hay una materia seleccionada
        if (this._temarioActual) {
            this.renderBloques(this._temarioActual, perfil.nivel);
        }
    }

    renderMaterias(materias, onSeleccionar) {
        this._materias = materias || [];
        const container = document.getElementById("subject-tabs");
        if (!container) return;

        container.replaceChildren();
        this._materias.forEach((m) => {
            const btn = el("button", "subject-tab");
            btn.type = "button";
            btn.role = "tab";
            btn.appendChild(el("span", "", m.icono || "📘"));
            btn.appendChild(el("span", "", m.titulo));

            btn.onclick = () => {
                container.querySelectorAll(".subject-tab").forEach((b) => b.classList.remove("is-active"));
                btn.classList.add("is-active");
                this._materiaSeleccionada = m;
                onSeleccionar(m);
            };
            container.appendChild(btn);
        });
    }

    mostrarCargandoBloques() {
        const empty = document.getElementById("subject-empty-state");
        const grid = document.getElementById("blocks-grid");
        empty?.classList.add("hidden");
        if (grid) {
            grid.classList.remove("hidden");
            const msg = el("div", "empty-state-box", "Cargando bloques...");
            msg.style.gridColumn = "1 / -1";
            grid.replaceChildren(msg);
        }
    }

    renderBloques(temario, nivelUsuario) {
        this._temarioActual = temario;
        const empty = document.getElementById("subject-empty-state");
        const grid = document.getElementById("blocks-grid");
        const btnIndice = document.getElementById("btn-indice-materia");
        if (!grid) return;

        empty?.classList.add("hidden");
        grid.classList.remove("hidden");
        grid.replaceChildren();

        const bloques = temario?.bloques || [];
        let visibles = 0;

        bloques.forEach((bloque) => {
            const temasAptos = (bloque.temas || []).filter(
                (t) => !t.niveles || t.niveles.includes(nivelUsuario)
            );
            if (temasAptos.length === 0) return;

            visibles++;
            const card = el("button", "block-card");
            card.type = "button";
            card.appendChild(el("span", "block-card-icon", bloque.icono || "📚"));
            card.appendChild(el("h3", "", bloque.titulo_corto));
            card.appendChild(el("p", "", bloque.descripcion || ""));
            card.appendChild(el(
                "span",
                "pill pill-primary",
                `${temasAptos.length} ${temasAptos.length === 1 ? "lección" : "lecciones"}`
            ));

            card.onclick = () => {
                this.callbacks.onAbrirBloque?.({
                    bloque,
                    temas: temasAptos,
                    rutaBase: temario.rutaBase
                });
            };
            grid.appendChild(card);
        });

        btnIndice?.classList.toggle("hidden", visibles === 0);

        if (visibles === 0) {
            const vacio = el("div", "empty-state-box");
            vacio.style.gridColumn = "1 / -1";
            vacio.appendChild(el("h3", "", "Sin temas para este nivel"));
            vacio.appendChild(el("p", "", "Cambia tu nivel escolar desde tu perfil para explorar más contenido."));
            grid.appendChild(vacio);
        }
    }
}
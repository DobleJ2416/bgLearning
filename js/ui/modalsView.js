/**
 * Host unificado de modales (#modal-root).
 * Gestiona Auth, Perfil, Subtemas, Historial, Configuración, Simulacro,
 * Temarios, Video 16:9 y diálogos de confirmación.
 */
import { NIVELES_EDUCATIVOS, METAS_USUARIO } from "../core/config.js";
import { renderizarTextoEnriquecido, renderizarBloqueLatex } from "./mathRenderer.js";

function el(tag, clase = "", texto = null) {
    const node = document.createElement(tag);
    if (clase) node.className = clase;
    if (texto !== null) node.textContent = texto;
    return node;
}

export class ModalsView {
    constructor(rootEl) {
        this.root = rootEl;
        this._onCloseHook = null;
        this._enlazarBase();
    }

    _enlazarBase() {
        if (!this.root) return;

        this.root.addEventListener("click", (e) => {
            if (e.target === this.root || e.target.closest("[data-modal-close]")) {
                this.cerrar();
            }
        });

        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && !this.root.classList.contains("hidden")) {
                this.cerrar();
            }
        });
    }

    _abrirPanel({ titulo, cuerpo, pie = null, variante = "", onClose = null }) {
        if (!this.root) return;
        this._onCloseHook = onClose;

        const panel = el("div", `modal-panel ${variante}`.trim());

        const header = el("header", "modal-header");
        header.appendChild(el("h2", "", titulo));
        const btnCerrar = el("button", "btn-icon", "✕");
        btnCerrar.type = "button";
        btnCerrar.dataset.modalClose = "true";
        btnCerrar.setAttribute("aria-label", "Cerrar ventana");
        header.appendChild(btnCerrar);

        const body = el("div", "modal-body");
        if (cuerpo) body.appendChild(cuerpo);

        panel.append(header, body);

        if (pie) {
            const footer = el("footer", "modal-footer");
            footer.appendChild(pie);
            panel.appendChild(footer);
        }

        this.root.replaceChildren(panel);
        this.root.classList.remove("hidden");
        this.root.setAttribute("aria-hidden", "false");
    }

    cerrar() {
        if (!this.root) return;
        const hook = this._onCloseHook;
        this._onCloseHook = null;
        this.root.classList.add("hidden");
        this.root.setAttribute("aria-hidden", "true");
        this.root.replaceChildren();
        hook?.();
    }

    confirmar({ titulo, mensaje, textoConfirmar = "Confirmar", textoCancelar = "Cancelar", peligro = false }) {
        return new Promise((resolve) => {
            let resuelto = false;
            const finalizar = (valor) => {
                if (resuelto) return;
                resuelto = true;
                this.cerrar();
                resolve(valor);
            };

            const p = el("p", "", mensaje);
            const pie = document.createDocumentFragment();

            const btnCancel = el("button", "btn btn-secondary", textoCancelar);
            btnCancel.type = "button";
            btnCancel.onclick = () => finalizar(false);

            const btnOk = el("button", `btn ${peligro ? "btn-danger" : "btn-primary"}`, textoConfirmar);
            btnOk.type = "button";
            btnOk.onclick = () => finalizar(true);

            pie.append(btnCancel, btnOk);
            this._abrirPanel({
                titulo,
                cuerpo: p,
                pie,
                onClose: () => {
                    if (!resuelto) resolve(false);
                }
            });
        });
    }

    abrirAuth({ modoInicial = "login", onLogin, onRegistro }) {
        let modo = modoInicial;

        const renderFormulario = () => {
            const esRegistro = modo === "registro";
            const form = el("form", "form-stack");

            if (esRegistro) {
                const gNombre = el("div", "field-group");
                gNombre.appendChild(el("label", "", "Tu nombre"));
                const inpNombre = el("input");
                inpNombre.type = "text";
                inpNombre.name = "nombre";
                inpNombre.required = true;
                inpNombre.maxLength = 24;
                inpNombre.placeholder = "Ej. Sofía";
                gNombre.appendChild(inpNombre);
                form.appendChild(gNombre);
            }

            const gEmail = el("div", "field-group");
            gEmail.appendChild(el("label", "", "Correo electrónico"));
            const inpEmail = el("input");
            inpEmail.type = "email";
            inpEmail.name = "email";
            inpEmail.required = true;
            inpEmail.placeholder = "correo@ejemplo.com";
            gEmail.appendChild(inpEmail);

            const gPass = el("div", "field-group");
            gPass.appendChild(el("label", "", "Contraseña"));
            const inpPass = el("input");
            inpPass.type = "password";
            inpPass.name = "password";
            inpPass.required = true;
            inpPass.minLength = 6;
            inpPass.placeholder = "Mínimo 6 caracteres";
            gPass.appendChild(inpPass);

            const errorBox = el("p", "hidden");
            errorBox.style.color = "var(--danger)";
            errorBox.style.fontWeight = "700";

            const btnSubmit = el("button", "btn btn-primary", esRegistro ? "Crear cuenta gratis" : "Entrar");
            btnSubmit.type = "submit";

            const btnSwitch = el(
                "button",
                "btn btn-ghost",
                esRegistro ? "¿Ya tienes cuenta? Inicia sesión" : "¿Sin cuenta? Regístrate gratis"
            );
            btnSwitch.type = "button";
            btnSwitch.onclick = () => {
                modo = esRegistro ? "login" : "registro";
                renderFormulario();
            };

            form.append(gEmail, gPass, errorBox, btnSubmit, btnSwitch);

            form.onsubmit = async (e) => {
                e.preventDefault();
                errorBox.classList.add("hidden");
                btnSubmit.disabled = true;
                btnSubmit.textContent = "Procesando...";

                const fd = new FormData(form);
                const email = String(fd.get("email") || "").trim();
                const password = String(fd.get("password") || "");
                const nombre = String(fd.get("nombre") || "").trim();

                const res = esRegistro
                    ? await onRegistro({ email, password, nombre })
                    : await onLogin({ email, password });

                if (res?.exito) {
                    this.cerrar();
                } else {
                    errorBox.textContent = res?.mensaje || "No se pudo completar la operación.";
                    errorBox.classList.remove("hidden");
                    btnSubmit.disabled = false;
                    btnSubmit.textContent = esRegistro ? "Crear cuenta gratis" : "Entrar";
                }
            };

            this._abrirPanel({
                titulo: esRegistro ? "📝 Crear cuenta" : "🔐 Iniciar sesión",
                cuerpo: form
            });
        };

        renderFormulario();
    }

    abrirPerfil({ state, onGuardar }) {
        const { perfil, auth } = state;
        const form = el("form", "form-stack");

        const resumen = el("div", "empty-state-box");
        resumen.style.padding = "18px";
        resumen.appendChild(el("h3", "", perfil.nombre));
        resumen.appendChild(el("p", "", auth.autenticado ? auth.email : "Modo local (sin cuenta sincronizada)"));
        form.appendChild(resumen);

        const gNivel = el("div", "field-group");
        gNivel.appendChild(el("label", "", "Nivel educativo"));
        const selNivel = el("select");
        selNivel.name = "nivel";
        Object.values(NIVELES_EDUCATIVOS).forEach((n) => {
            const opt = el("option", "", `${n.icono} ${n.texto}`);
            opt.value = n.id;
            if (n.id === perfil.nivel) opt.selected = true;
            selNivel.appendChild(opt);
        });
        gNivel.appendChild(selNivel);

        const gMeta = el("div", "field-group");
        gMeta.appendChild(el("label", "", "Objetivo principal"));
        const selMeta = el("select");
        selMeta.name = "meta";
        Object.values(METAS_USUARIO).forEach((m) => {
            const opt = el("option", "", `${m.icono} ${m.texto}`);
            opt.value = m.id;
            if (m.id === perfil.meta) opt.selected = true;
            selMeta.appendChild(opt);
        });
        gMeta.appendChild(selMeta);

        const btnGuardar = el("button", "btn btn-primary", "Guardar cambios");
        btnGuardar.type = "submit";

        form.append(gNivel, gMeta, btnGuardar);
        form.onsubmit = async (e) => {
            e.preventDefault();
            const fd = new FormData(form);
            await onGuardar({
                nivel: String(fd.get("nivel")),
                meta: String(fd.get("meta"))
            });
            this.cerrar();
        };

        this._abrirPanel({ titulo: "👤 Mi Perfil", cuerpo: form });
    }

    abrirSubtemas({ bloque, temas, rutaBase, onElegirTema }) {
        const grid = el("div", "blocks-grid");

        temas.forEach((tema) => {
            const card = el("button", "block-card");
            card.type = "button";
            card.appendChild(el("span", "block-card-icon", tema.icono || "📘"));
            card.appendChild(el("h3", "", tema.nombre));
            card.appendChild(el("p", "", "Abre teoría y ejercicios de este tema."));
            card.onclick = () => {
                const ruta = `${rutaBase}/${bloque.carpeta}/${tema.carpeta}`;
                this.cerrar();
                onElegirTema({ ruta, nombre: tema.nombre });
            };
            grid.appendChild(card);
        });

        this._abrirPanel({
            titulo: `${bloque.icono || "📂"} ${bloque.titulo_corto}`,
            cuerpo: grid,
            variante: "is-wide"
        });
    }

    abrirHistorial({ historial, indiceInicial = 0, onLimpiar }) {
        if (!historial || historial.length === 0) {
            const vacio = el("div", "empty-state-box");
            vacio.appendChild(el("p", "empty-emoji", "📭"));
            vacio.appendChild(el("h3", "", "Aún no hay sesiones registradas"));
            vacio.appendChild(el("p", "", "Completa tu primera práctica para ver tus métricas aquí."));
            this._abrirPanel({ titulo: "📜 Historial y métricas", cuerpo: vacio });
            return;
        }

        const split = el("div", "history-split");
        const lista = el("div", "history-list");
        const detalle = el("div", "history-detail");

        const pintarDetalle = (reg) => {
            detalle.replaceChildren();

            const cab = el("div", "results-panel");
            cab.appendChild(el("h3", "", reg.tema || "Sesión"));
            const fechaTexto = reg.fecha ? new Date(reg.fecha).toLocaleString() : "";
            cab.appendChild(el("p", "", `${fechaTexto} · Puntaje: ${reg.puntaje || "--"} (${Math.round(reg.porcentaje || 0)}%)`));
            detalle.appendChild(cab);

            const items = Array.isArray(reg.detalles) ? reg.detalles : [];
            if (items.length === 0) {
                detalle.appendChild(el("p", "", "Sin detalle individual de preguntas."));
                return;
            }

            const stack = el("div", "form-stack");
            stack.style.marginTop = "14px";

            items.forEach((d, idx) => {
                const row = el("div", `quiz-feedback ${d.estado === "correct" ? "is-correct" : "is-wrong"}`);
                row.style.marginTop = "0";
                row.appendChild(el(
                    "strong",
                    "feedback-title",
                    `${d.estado === "correct" ? "✓" : "✕"} Pregunta ${idx + 1} · ${d.subtema || d.etiqueta || "General"}`
                ));

                const p = el("p", "feedback-text");
                const textoPregunta = d.enunciado?.texto || d.pregunta || "";
                renderizarTextoEnriquecido(textoPregunta, p);
                row.appendChild(p);

                if (d.enunciado?.formula) {
                    const f = el("div", "feedback-formula");
                    renderizarBloqueLatex(d.enunciado.formula, f);
                    row.appendChild(f);
                }
                stack.appendChild(row);
            });
            detalle.appendChild(stack);
        };

        historial.forEach((reg, i) => {
            const btn = el("button", `history-item-btn ${i === indiceInicial ? "is-active" : ""}`);
            btn.type = "button";

            const info = el("div");
            info.appendChild(el("strong", "", reg.tema || "Práctica"));
            const fecha = el("small", "", reg.fecha ? new Date(reg.fecha).toLocaleDateString() : "");
            fecha.style.display = "block";
            fecha.style.color = "var(--text-muted)";
            info.appendChild(fecha);

            const score = el("span", "pill pill-primary", `${Math.round(reg.porcentaje || 0)}%`);
            btn.append(info, score);

            btn.onclick = () => {
                lista.querySelectorAll(".history-item-btn").forEach((b) => b.classList.remove("is-active"));
                btn.classList.add("is-active");
                pintarDetalle(reg);
            };
            lista.appendChild(btn);
        });

        pintarDetalle(historial[indiceInicial] || historial[0]);
        split.append(lista, detalle);

        const pie = el("button", "btn btn-danger", "🗑️ Limpiar historial");
        pie.type = "button";
        pie.onclick = () => onLimpiar?.();

        this._abrirPanel({
            titulo: "📜 Historial completo",
            cuerpo: split,
            pie,
            variante: "is-wide"
        });
    }

    abrirConfig({ state, onGuardarNombre, onToggleSonido, onEliminarCuenta }) {
        const cont = el("div", "form-stack");

        const formNombre = el("form", "form-stack");
        const gNom = el("div", "field-group");
        gNom.appendChild(el("label", "", "Nombre visible"));
        const inpNom = el("input");
        inpNom.type = "text";
        inpNom.maxLength = 24;
        inpNom.value = state.auth.autenticado ? state.perfil.nombre : "";
        inpNom.placeholder = state.auth.autenticado ? "Tu nombre" : "Inicia sesión para personalizar";
        inpNom.disabled = !state.auth.autenticado;
        gNom.appendChild(inpNom);

        const btnNom = el("button", "btn btn-primary", "Guardar nombre");
        btnNom.type = "submit";
        btnNom.disabled = !state.auth.autenticado;
        formNombre.append(gNom, btnNom);

        formNombre.onsubmit = async (e) => {
            e.preventDefault();
            const nuevo = inpNom.value.trim();
            if (!nuevo) return;
            await onGuardarNombre(nuevo);
            this.cerrar();
        };

        const filaSonido = el("label", "history-item-btn");
        filaSonido.style.cursor = "pointer";
        filaSonido.appendChild(el("strong", "", "🔊 Efectos de sonido"));
        const chkSonido = el("input");
        chkSonido.type = "checkbox";
        chkSonido.checked = state.preferencias.sonidoActivo;
        chkSonido.onchange = () => onToggleSonido(chkSonido.checked);
        filaSonido.appendChild(chkSonido);

        cont.append(formNombre, filaSonido);

        if (state.auth.autenticado) {
            const zonaPeligro = el("div", "block-callout callout-advertencia");
            zonaPeligro.appendChild(el("strong", "", "Zona de peligro"));
            zonaPeligro.appendChild(el("p", "callout-text", "Eliminar tu cuenta borrará tu perfil y todo tu historial de forma permanente."));
            const btnDel = el("button", "btn btn-danger", "🗑️ Eliminar mi cuenta");
            btnDel.type = "button";
            btnDel.style.marginTop = "12px";
            btnDel.onclick = () => onEliminarCuenta();
            zonaPeligro.appendChild(btnDel);
            cont.appendChild(zonaPeligro);
        }

        this._abrirPanel({ titulo: "⚙️ Configuración", cuerpo: cont });
    }

    abrirSimulacro({ materias, onIniciarSimulacro }) {
        const form = el("form", "form-stack");

        const gMat = el("div", "field-group");
        gMat.appendChild(el("label", "", "Materia del simulacro"));
        const selMat = el("select");
        selMat.name = "materia";
        materias.forEach((m, idx) => {
            const opt = el("option", "", `${m.icono || "📘"} ${m.titulo}`);
            opt.value = String(idx);
            selMat.appendChild(opt);
        });
        gMat.appendChild(selMat);

        const gCant = el("div", "field-group");
        gCant.appendChild(el("label", "", "Cantidad de reactivos"));
        const selCant = el("select");
        selCant.name = "cantidad";
        [5, 10, 15, 20].forEach((n) => {
            const opt = el("option", "", `${n} preguntas (${Math.round((n * 90) / 60)} min aprox.)`);
            opt.value = String(n);
            if (n === 10) opt.selected = true;
            selCant.appendChild(opt);
        });
        gCant.appendChild(selCant);

        const nota = el("p", "", "Sin pistas y con calificación al entregar. Puedes marcar reactivos para revisar antes de terminar.");
        nota.style.color = "var(--text-muted)";
        nota.style.fontSize = "0.88rem";

        const btn = el("button", "btn btn-primary", "⏱️ Comenzar simulacro");
        btn.type = "submit";

        form.append(gMat, gCant, nota, btn);
        form.onsubmit = (e) => {
            e.preventDefault();
            const fd = new FormData(form);
            const materia = materias[Number(fd.get("materia"))];
            const cantidad = Number(fd.get("cantidad")) || 10;
            this.cerrar();
            onIniciarSimulacro({ materia, cantidad });
        };

        this._abrirPanel({ titulo: "🎓 Configurar Simulacro de Admisión", cuerpo: form });
    }

    abrirTemarioGlobal(datos) {
        const cont = el("div", "form-stack");

        (datos || []).forEach((area) => {
            const det = el("details", "results-panel");
            const sum = el("summary");
            sum.style.cursor = "pointer";
            sum.style.fontWeight = "800";
            sum.textContent = `${area.icono || "📌"} ${area.area}${area.subtitulo ? ` — ${area.subtitulo}` : ""}`;
            det.appendChild(sum);

            const lista = el("div", "form-stack");
            lista.style.marginTop = "12px";

            (area.bloques || []).forEach((bloque) => {
                lista.appendChild(el("strong", "", `${bloque.icono || "🔹"} ${bloque.titulo_corto}`));
                const ul = el("ul", "theory-keypoints-list");
                (bloque.temas || []).forEach((t) => {
                    ul.appendChild(el("li", "", `${t.icono || "•"} ${t.nombre}`));
                });
                lista.appendChild(ul);
            });

            det.appendChild(lista);
            cont.appendChild(det);
        });

        this._abrirPanel({ titulo: "🗺️ Mapa global de temas", cuerpo: cont, variante: "is-wide" });
    }

    abrirIndiceMateria({ materiaTitulo, bloques, rutaBase, nivel, onElegirTema }) {
        const cont = el("div", "form-stack");

        (bloques || []).forEach((bloque) => {
            const temasAptos = (bloque.temas || []).filter((t) => !t.niveles || t.niveles.includes(nivel));
            if (temasAptos.length === 0) return;

            const panel = el("div", "results-panel");
            panel.appendChild(el("h3", "", `${bloque.icono || "🔹"} ${bloque.titulo_corto}`));
            if (bloque.descripcion) {
                const d = el("p", "", bloque.descripcion);
                d.style.color = "var(--text-muted)";
                d.style.marginBottom = "10px";
                panel.appendChild(d);
            }

            const lista = el("div", "form-stack");
            temasAptos.forEach((tema) => {
                const btn = el("button", "history-item-btn");
                btn.type = "button";
                btn.appendChild(el("span", "", `${tema.icono || "📘"} ${tema.nombre}`));
                btn.appendChild(el("span", "pill pill-primary", "Abrir →"));
                btn.onclick = () => {
                    this.cerrar();
                    onElegirTema({
                        ruta: `${rutaBase}/${bloque.carpeta}/${tema.carpeta}`,
                        nombre: tema.nombre
                    });
                };
                lista.appendChild(btn);
            });

            panel.appendChild(lista);
            cont.appendChild(panel);
        });

        this._abrirPanel({
            titulo: `📋 Índice: ${materiaTitulo}`,
            cuerpo: cont,
            variante: "is-wide"
        });
    }

    abrirVideo({ youtubeId, titulo }) {
        const wrap = el("div", "video-frame-wrap");
        const iframe = document.createElement("iframe");
        iframe.src = `https://www.youtube.com/embed/${encodeURIComponent(youtubeId)}?autoplay=1`;
        iframe.title = titulo || "Video educativo";
        iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
        iframe.allowFullscreen = true;
        wrap.appendChild(iframe);

        this._abrirPanel({
            titulo: `📺 ${titulo || "Video de apoyo"}`,
            cuerpo: wrap,
            variante: "is-video",
            onClose: () => {
                iframe.src = "";
            }
        });
    }
}
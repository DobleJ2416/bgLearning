/**
 * Flujo de bienvenida y configuración inicial (3 pasos rápidos).
 */
import { METAS_USUARIO, NIVELES_EDUCATIVOS } from "../core/config.js";

function el(tag, clase = "", texto = null) {
    const node = document.createElement(tag);
    if (clase) node.className = clase;
    if (texto !== null) node.textContent = texto;
    return node;
}

export class OnboardingView {
    constructor(rootEl, callbacks = {}) {
        this.root = rootEl;
        this.callbacks = callbacks;
        this._paso = 1;
        this._meta = "refuerzo";
        this._nivel = "secundaria";
    }

    render() {
        if (!this.root) return;
        const card = el("div", "onboarding-card");

        if (this._paso === 1) {
            card.appendChild(el("p", "empty-emoji", "🧊"));
            card.appendChild(el("h1", "hero-title", "Bienvenido a BG Learning"));
            const desc = el(
                "p",
                "hero-subtitle",
                "Estudia tus materias escolares bloque a bloque o prepárate con simulacros cronometrados para admisión universitaria."
            );
            desc.style.margin = "10px auto 24px";
            card.appendChild(desc);

            const acciones = el("div", "results-actions-bar");
            const btnEmpezar = el("button", "btn btn-primary", "Configurar mi ruta →");
            btnEmpezar.type = "button";
            btnEmpezar.onclick = () => {
                this._paso = 2;
                this.render();
            };

            const btnLogin = el("button", "btn btn-secondary", "Ya tengo cuenta");
            btnLogin.type = "button";
            btnLogin.onclick = () => this.callbacks.onSaltarALogin?.();

            acciones.append(btnEmpezar, btnLogin);
            card.appendChild(acciones);
        } else if (this._paso === 2) {
            card.appendChild(el("h2", "hero-title", "¿Cómo vas a estudiar?"));
            card.appendChild(el("p", "", "Podrás cambiar de modo y grado en cualquier momento."));

            const gridMetas = el("div", "choice-grid");
            Object.values(METAS_USUARIO).forEach((m) => {
                const btn = el("button", `choice-card ${this._meta === m.id ? "is-selected" : ""}`);
                btn.type = "button";
                btn.appendChild(el("span", "", m.icono));
                btn.appendChild(el("strong", "", m.texto));
                btn.onclick = () => {
                    this._meta = m.id;
                    this.render();
                };
                gridMetas.appendChild(btn);
            });

            const tituloNivel = el("h3", "", "Tu nivel actual");
            tituloNivel.style.marginTop = "14px";

            const gridNiveles = el("div", "choice-grid");
            Object.values(NIVELES_EDUCATIVOS).forEach((n) => {
                const btn = el("button", `choice-card ${this._nivel === n.id ? "is-selected" : ""}`);
                btn.type = "button";
                btn.appendChild(el("span", "", n.icono));
                btn.appendChild(el("strong", "", n.texto));
                btn.onclick = () => {
                    this._nivel = n.id;
                    this.render();
                };
                gridNiveles.appendChild(btn);
            });

            const nav = el("div", "results-actions-bar");
            const btnAtras = el("button", "btn btn-secondary", "← Atrás");
            btnAtras.type = "button";
            btnAtras.onclick = () => {
                this._paso = 1;
                this.render();
            };

            const btnSig = el("button", "btn btn-primary", "Continuar →");
            btnSig.type = "button";
            btnSig.onclick = () => {
                this._paso = 3;
                this.render();
            };

            nav.append(btnAtras, btnSig);
            card.append(gridMetas, tituloNivel, gridNiveles, nav);
        } else {
            card.appendChild(el("p", "empty-emoji", "🚀"));
            card.appendChild(el("h2", "hero-title", "¿Cómo quieres guardar tu avance?"));

            const grid = el("div", "choice-grid");

            const btnCuenta = el("button", "choice-card is-selected");
            btnCuenta.type = "button";
            btnCuenta.appendChild(el("strong", "", "☁️ Crear cuenta gratis"));
            btnCuenta.appendChild(el("small", "", "Sincroniza tu XP, racha e historial en la nube."));
            btnCuenta.onclick = () => {
                this.callbacks.onCompletar?.({
                    meta: this._meta,
                    nivel: this._nivel,
                    abrirRegistro: true
                });
            };

            const btnInvitado = el("button", "choice-card");
            btnInvitado.type = "button";
            btnInvitado.appendChild(el("strong", "", "👤 Entrar como invitado"));
            btnInvitado.appendChild(el("small", "", "Prueba la plataforma ahora en modo local."));
            btnInvitado.onclick = () => {
                this.callbacks.onCompletar?.({
                    meta: this._meta,
                    nivel: this._nivel,
                    abrirRegistro: false
                });
            };

            grid.append(btnCuenta, btnInvitado);

            const btnAtras = el("button", "btn btn-ghost", "← Cambiar preferencias");
            btnAtras.type = "button";
            btnAtras.onclick = () => {
                this._paso = 2;
                this.render();
            };

            card.append(grid, btnAtras);
        }

        this.root.replaceChildren(card);
    }
}
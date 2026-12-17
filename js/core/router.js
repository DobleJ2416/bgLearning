/**
 * Controlador de vistas, pantalla de carga y notificaciones (toasts).
 */
import { store } from "./store.js";

class Router {
    constructor() {
        this._vistas = new Map();
        this._header = null;
        this._loader = null;
        this._loaderMsg = null;
        this._toastContainer = null;
        this._onLeaveVista = null;
    }

    inicializar({ onLeaveVista = null } = {}) {
        this._onLeaveVista = onLeaveVista;
        this._header = document.getElementById("app-header");
        this._loader = document.getElementById("app-loader");
        this._loaderMsg = document.getElementById("loader-message");
        this._toastContainer = document.getElementById("toast-container");

        document.querySelectorAll(".app-view[data-view]").forEach((el) => {
            this._vistas.set(el.dataset.view, el);
        });
    }

    irA(nombreVista) {
        if (!this._vistas.has(nombreVista)) {
            console.warn(`Vista desconocida: ${nombreVista}`);
            return;
        }

        const vistaPrevia = store.getState().navegacion.vistaActual;
        if (vistaPrevia && vistaPrevia !== nombreVista) {
            this._onLeaveVista?.(vistaPrevia, nombreVista);
        }

        for (const [nombre, el] of this._vistas.entries()) {
            el.classList.toggle("hidden", nombre !== nombreVista);
        }

        if (this._header) {
            this._header.classList.toggle("hidden", nombreVista === "onboarding");
        }

        store.setNavegacion({ vistaActual: nombreVista });
        window.scrollTo({ top: 0, behavior: "instant" });
    }

    mostrarLoader(mensaje = "Cargando...") {
        if (this._loaderMsg) this._loaderMsg.textContent = mensaje;
        if (this._loader) this._loader.classList.remove("hidden");
    }

    ocultarLoader() {
        if (this._loader) this._loader.classList.add("hidden");
    }

    mostrarToast(mensaje, tipo = "info", duracionMs = 3200) {
        if (!this._toastContainer) return;

        const toast = document.createElement("div");
        toast.className = `toast is-${tipo}`;
        toast.textContent = mensaje;
        this._toastContainer.appendChild(toast);

        setTimeout(() => {
            toast.remove();
        }, duracionMs);
    }
}

export const router = new Router();
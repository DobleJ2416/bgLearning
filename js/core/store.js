/**
 * Estado global reactivo (única fuente de verdad).
 * Sincroniza persistencia local y notifica cambios a cualquier vista suscrita.
 */
import { STORAGE_KEYS, GAMIFICACION, METAS_USUARIO } from "./config.js";

function crearEstadoInicial() {
    return {
        auth: {
            cargando: true,
            autenticado: false,
            uid: null,
            email: null
        },
        perfil: {
            nombre: "Invitado",
            nivel: "secundaria",
            meta: "refuerzo",
            modoActivo: "escolar"
        },
        preferencias: {
            tema: "claro",       // "claro" | "oscuro"
            sonidoActivo: true
        },
        progreso: {
            xp: 0,
            rachaActual: 0,
            ultimaRachaISO: null,
            historial: [],
            erroresActivos: [],  // IDs de preguntas falladas aún no dominadas
            vistosRecientes: []  // Cola FIFO para evitar repetición inmediata
        },
        navegacion: {
            vistaActual: "dashboard", // onboarding | dashboard | theory | quiz | results
            materiaActiva: null,
            temaActivo: null
        }
    };
}

class Store {
    constructor() {
        this._state = crearEstadoInicial();
        this._listeners = new Set();
        this._cargarDesdeLocal();
    }

    getState() {
        return this._state;
    }

    subscribe(listener) {
        this._listeners.add(listener);
        return () => this._listeners.delete(listener);
    }

    _emit(evento = "state:changed") {
        this._guardarEnLocal();
        for (const listener of this._listeners) {
            try {
                listener(this._state, evento);
            } catch (err) {
                console.error("Error en listener del Store:", err);
            }
        }
    }

    _cargarDesdeLocal() {
        try {
            const raw = localStorage.getItem(STORAGE_KEYS.STATE);
            if (!raw) return;
            const parsed = JSON.parse(raw);

            this._state = {
                ...this._state,
                perfil: { ...this._state.perfil, ...(parsed.perfil || {}) },
                preferencias: { ...this._state.preferencias, ...(parsed.preferencias || {}) },
                progreso: { ...this._state.progreso, ...(parsed.progreso || {}) }
            };
        } catch (err) {
            console.warn("No se pudo leer el estado local; usando valores por defecto.", err);
        }
    }

    _guardarEnLocal() {
        try {
            const persistible = {
                perfil: this._state.perfil,
                preferencias: this._state.preferencias,
                progreso: this._state.progreso
            };
            localStorage.setItem(STORAGE_KEYS.STATE, JSON.stringify(persistible));
        } catch (err) {
            console.warn("No se pudo guardar en localStorage:", err);
        }
    }

    // --- Acciones de Autenticación y Nube ---

    setAuth(authParcial) {
        this._state = {
            ...this._state,
            auth: { ...this._state.auth, ...authParcial }
        };
        this._emit("auth:changed");
    }

    /**
     * Hidrata el estado completo desde Firestore sin sumar doble XP.
     */
    hidratarDesdeNube({ perfil, preferencias, progreso }) {
        this._state = {
            ...this._state,
            perfil: { ...this._state.perfil, ...(perfil || {}) },
            preferencias: { ...this._state.preferencias, ...(preferencias || {}) },
            progreso: { ...this._state.progreso, ...(progreso || {}) }
        };
        this._emit("cloud:hydrated");
    }

    resetAInvitado() {
        const temaActual = this._state.preferencias.tema;
        const nuevo = crearEstadoInicial();
        nuevo.auth.cargando = false;
        nuevo.preferencias.tema = temaActual;
        this._state = nuevo;
        localStorage.removeItem(STORAGE_KEYS.STATE);
        this._emit("auth:reset");
    }

    // --- Acciones de Perfil y Preferencias ---

    setModoActivo(modo) {
        if (modo !== "escolar" && modo !== "admision") return;
        this._state = {
            ...this._state,
            perfil: { ...this._state.perfil, modoActivo: modo }
        };
        this._emit("perfil:modo");
    }

    setNivel(nivel) {
        this._state = {
            ...this._state,
            perfil: { ...this._state.perfil, nivel }
        };
        this._emit("perfil:nivel");
    }

    setMeta(meta) {
        const modoSugerido = METAS_USUARIO[meta]?.modoSugerido || this._state.perfil.modoActivo;
        this._state = {
            ...this._state,
            perfil: { ...this._state.perfil, meta, modoActivo: modoSugerido }
        };
        this._emit("perfil:meta");
    }

    setNombre(nombre) {
        this._state = {
            ...this._state,
            perfil: { ...this._state.perfil, nombre }
        };
        this._emit("perfil:nombre");
    }

    setTema(tema) {
        this._state = {
            ...this._state,
            preferencias: { ...this._state.preferencias, tema }
        };
        this._emit("preferencias:tema");
    }

    setSonidoActivo(sonidoActivo) {
        this._state = {
            ...this._state,
            preferencias: { ...this._state.preferencias, sonidoActivo: Boolean(sonidoActivo) }
        };
        this._emit("preferencias:sonido");
    }

    // --- Acciones de Progreso y Antirrepetición ---

    registrarResultadoSesion({ registroHistorial, xpGanada = 0, idsFallados = [], idsAcertados = [], idsVistos = [] }) {
        const progreso = this._state.progreso;

        // 1. Actualizar historial acotado
        const historial = [registroHistorial, ...progreso.historial]
            .slice(0, GAMIFICACION.maxHistorialLocal);

        // 2. Actualizar errores activos: quitar los ya dominados, añadir los nuevos fallos
        const setErrores = new Set(progreso.erroresActivos);
        idsAcertados.forEach((id) => setErrores.delete(id));
        idsFallados.forEach((id) => setErrores.add(id));

        // 3. Actualizar cola FIFO de preguntas vistas recientemente
        const vistosLimpios = progreso.vistosRecientes.filter((id) => !idsVistos.includes(id));
        const vistosRecientes = [...vistosLimpios, ...idsVistos]
            .slice(-GAMIFICACION.maxVistosRecientes);

        this._state = {
            ...this._state,
            progreso: {
                ...progreso,
                xp: progreso.xp + xpGanada,
                historial,
                erroresActivos: Array.from(setErrores),
                vistosRecientes
            }
        };
        this._emit("progreso:sesion");
    }

    actualizarRacha(rachaActual, ultimaRachaISO) {
        this._state = {
            ...this._state,
            progreso: {
                ...this._state.progreso,
                rachaActual,
                ultimaRachaISO
            }
        };
        this._emit("progreso:racha");
    }

    limpiarHistorial() {
        this._state = {
            ...this._state,
            progreso: {
                ...this._state.progreso,
                historial: []
            }
        };
        this._emit("progreso:historial_limpio");
    }

    // --- Navegación ---

    setNavegacion(parcial) {
        this._state = {
            ...this._state,
            navegacion: { ...this._state.navegacion, ...parcial }
        };
        this._emit("navegacion:changed");
    }
}

export const store = new Store();
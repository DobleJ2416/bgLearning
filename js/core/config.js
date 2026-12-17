/**
 * Configuración central de BG Learning v2.0
 */

export const FIREBASE_CONFIG = {
    apiKey: "AIzaSyBdoH6e9JSLOGnIsdk8264MPTCYMPOSl8g",
    authDomain: "bg-learning-24932.firebaseapp.com",
    projectId: "bg-learning-24932",
    storageBucket: "bg-learning-24932.firebasestorage.app",
    messagingSenderId: "730451582842",
    appId: "1:730451582842:web:3cef57bb567a2d53cec0c3"
};

export const STORAGE_KEYS = Object.freeze({
    STATE: "bg_v2_state",
    ONBOARDING_VISTO: "bg_v2_onboarding_visto"
});

export const MODOS_ESTUDIO = Object.freeze({
    escolar: {
        id: "escolar",
        nombre: "Repaso Escolar",
        permitePistas: true,
        retroalimentacionInmediata: true,
        navegacionLibre: false,
        temporizadorActivo: false,
        segundosPorPregunta: 0,
        minimoPreguntas: 3,
        cantidadPorDefecto: 5,
        distribucionDificultad: { basico: 0.4, intermedio: 0.4, avanzado: 0.2 }
    },
    admision: {
        id: "admision",
        nombre: "Admisión Universitaria",
        permitePistas: false,
        retroalimentacionInmediata: false,
        navegacionLibre: true,
        temporizadorActivo: true,
        segundosPorPregunta: 90,
        minimoPreguntas: 5,
        cantidadPorDefecto: 10,
        distribucionDificultad: { basico: 0.25, intermedio: 0.45, avanzado: 0.3 }
    },
    diario: {
        id: "diario",
        nombre: "Desafío Diario",
        permitePistas: false,
        retroalimentacionInmediata: true,
        navegacionLibre: false,
        temporizadorActivo: false,
        segundosPorPregunta: 0,
        minimoPreguntas: 1,
        cantidadPorDefecto: 1,
        distribucionDificultad: { basico: 0.34, intermedio: 0.33, avanzado: 0.33 }
    }
});

export const NIVELES_EDUCATIVOS = Object.freeze({
    secundaria: { id: "secundaria", texto: "Secundaria", icono: "🎒" },
    prepa: { id: "prepa", texto: "Bachillerato", icono: "🏫" },
    uni: { id: "uni", texto: "Universidad", icono: "🏛️" }
});

export const METAS_USUARIO = Object.freeze({
    examen: { id: "examen", texto: "Examen de Admisión", icono: "🎓", modoSugerido: "admision" },
    refuerzo: { id: "refuerzo", texto: "Reforzar Materias", icono: "🧠", modoSugerido: "escolar" },
    curiosidad: { id: "curiosidad", texto: "Aprender por Gusto", icono: "⚡", modoSugerido: "escolar" }
});

export const GAMIFICACION = Object.freeze({
    xpPorAcierto: 10,
    xpPorCompletar: 20,
    xpBonoPerfecto: 50,
    maxHistorialLocal: 50,
    maxVistosRecientes: 40,
    rangos: [
        { nivelMin: 100, titulo: "Leyenda" },
        { nivelMin: 50, titulo: "Genio" },
        { nivelMin: 30, titulo: "Erudito" },
        { nivelMin: 20, titulo: "Intelectual" },
        { nivelMin: 10, titulo: "Aprendiz Avanzado" },
        { nivelMin: 5, titulo: "Estudiante Dedicado" },
        { nivelMin: 1, titulo: "Explorador Novato" }
    ]
});

export const RUTAS_AUDIO = Object.freeze({
    correct: "assets/sonidos/correct.mp3",
    wrong: "assets/sonidos/wrong.mp3",
    win: "assets/sonidos/win.mp3",
    click: "assets/sonidos/click.mp3"
});
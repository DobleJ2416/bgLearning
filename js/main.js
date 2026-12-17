/**
 * Punto de entrada y orquestador principal de BG Learning v2.0.
 */
import { STORAGE_KEYS, RUTAS_AUDIO } from "./core/config.js";
import { store } from "./core/store.js";
import { router } from "./core/router.js";
import { authService } from "./services/authService.js";
import { userRepository } from "./services/userRepository.js";
import { contentService } from "./services/contentService.js";
import { QuizEngine } from "./engine/quizEngine.js";
import { calcularXPSesion, calcularNuevaRacha, evaluarEstadoRacha } from "./engine/gamification.js";
import { TheoryView } from "./ui/theoryView.js";
import { QuizView } from "./ui/quizView.js";
import { DashboardView } from "./ui/dashboardView.js";
import { ResultsView } from "./ui/resultsView.js";
import { ModalsView } from "./ui/modalsView.js";
import { OnboardingView } from "./ui/onboardingView.js";

const quizEngine = new QuizEngine();
let theoryView, quizView, dashboardView, resultsView, modalsView, onboardingView;
let materiasCache = [];

function reproducirSonido(tipo) {
    if (!store.getState().preferencias.sonidoActivo) return;
    const ruta = RUTAS_AUDIO[tipo];
    if (!ruta) return;
    new Audio(ruta).play().catch(() => {});
}

function esTeoriaV2(teoria) {
    return Boolean(teoria && Array.isArray(teoria.secciones));
}

function esProblemasV2(banco) {
    if (!banco) return false;
    const lista = Array.isArray(banco) ? banco : banco.preguntas;
    if (!Array.isArray(lista) || lista.length === 0) return false;
    return Boolean(lista[0].enunciado && typeof lista[0].enunciado === "object");
}

async function sincronizarPerfilEnNube(campos) {
    const { auth } = store.getState();
    if (!auth.autenticado || !auth.uid) return;
    try {
        await userRepository.actualizarPerfil(auth.uid, campos);
    } catch (err) {
        console.warn("No se pudo sincronizar el cambio en la nube:", err);
    }
}

async function abrirTema({ ruta, nombre = "", seccionInicialId = null }) {
    router.mostrarLoader("Cargando lección...");
    try {
        const { teoria, problemas } = await contentService.obtenerTemaCompleto(ruta);

        if (!teoria && !problemas) {
            router.mostrarToast("Este tema aún no tiene archivos cargados.", "warning");
            return;
        }

        const teoriaValida = esTeoriaV2(teoria);
        const problemasValidos = esProblemasV2(problemas);

        if ((teoria && !teoriaValida) || (problemas && !problemasValidos)) {
            router.mostrarToast("Este tema sigue en formato v1 y necesita migrarse al esquema v2.0.", "warning", 4500);
            if (!teoriaValida && !problemasValidos) return;
        }

        const estado = store.getState();
        store.setNavegacion({ temaActivo: { ruta, nombre: teoria?.meta?.tema || nombre } });

        if (teoriaValida) {
            theoryView.render({
                teoria,
                rutaTema: ruta,
                nivel: estado.perfil.nivel,
                modoActivo: estado.perfil.modoActivo,
                tienePreguntas: problemasValidos,
                seccionInicialId
            });
            router.irA("theory");
        } else if (problemasValidos) {
            await lanzarQuizTema({ rutaTema: ruta, nombreTema: nombre });
        }
    } catch (err) {
        console.error(err);
        router.mostrarToast("Error al abrir la lección.", "danger");
    } finally {
        router.ocultarLoader();
    }
}

async function lanzarQuizTema({ rutaTema, nombreTema = "Práctica", soloErrores = false, cantidad = null }) {
    const problemas = await contentService.obtenerProblemas(rutaTema);
    if (!esProblemasV2(problemas)) {
        router.mostrarToast("Este tema no tiene preguntas en formato v2.0 todavía.", "warning");
        return;
    }

    const { perfil, progreso } = store.getState();
    const inicio = quizEngine.crearSesion({
        bancoPreguntas: problemas,
        modo: perfil.modoActivo,
        nivel: perfil.nivel,
        cantidadSolicitada: cantidad,
        soloErrores,
        erroresIds: progreso.erroresActivos,
        vistosRecientesIds: progreso.vistosRecientes,
        temaNombre: nombreTema,
        rutaTema
    });

    if (!inicio.ok) {
        const msg = inicio.codigo === "SIN_ERRORES_PENDIENTES"
            ? "Ya dominaste todos los reactivos fallados de este tema."
            : `Se necesitan al menos ${inicio.minimoRequerido} reactivos válidos (disponibles: ${inicio.disponibles}).`;
        router.mostrarToast(msg, "warning", 4000);
        return;
    }

    if (inicio.ajustadaPorBanco) {
        router.mostrarToast(`Sesión ajustada a ${inicio.cantidadFinal} preguntas disponibles.`, "info");
    }

    quizView.iniciar({ rutaTema });
    router.irA("quiz");
}

async function iniciarDesafioDiario() {
    const { progreso, perfil } = store.getState();
    const estadoRacha = evaluarEstadoRacha(progreso.rachaActual, progreso.ultimaRachaISO);
    if (estadoRacha.completadoHoy) {
        router.mostrarToast("Ya completaste el Ejercicio del Día. ¡Vuelve mañana!", "success");
        return;
    }

    router.mostrarLoader("Generando Ejercicio del Día...");
    try {
        const candidato = await contentService.obtenerBancoDesafioDiario(perfil.nivel);
        if (!candidato || !esProblemasV2(candidato.bancoPreguntas)) {
            router.mostrarToast("Aún no hay bancos v2.0 suficientes para el desafío.", "warning");
            return;
        }

        const inicio = quizEngine.crearSesion({
            bancoPreguntas: candidato.bancoPreguntas,
            modo: "diario",
            nivel: perfil.nivel,
            cantidadSolicitada: 1,
            erroresIds: progreso.erroresActivos,
            vistosRecientesIds: progreso.vistosRecientes,
            temaNombre: `Desafío Diario · ${candidato.temaNombre}`,
            rutaTema: candidato.rutaTema
        });

        if (!inicio.ok) {
            router.mostrarToast("No se pudo generar el desafío diario.", "warning");
            return;
        }

        quizView.iniciar({ rutaTema: candidato.rutaTema });
        router.irA("quiz");
    } finally {
        router.ocultarLoader();
    }
}

async function iniciarRepasoErroresGlobal() {
    const { progreso, perfil, navegacion } = store.getState();
    if (progreso.erroresActivos.length === 0) {
        router.mostrarToast("No tienes errores pendientes por repasar.", "success");
        return;
    }

    // Recopilar rutas recientes conocidas donde existan reactivos fallados
    const rutasSet = new Set();
    if (navegacion.temaActivo?.ruta) rutasSet.add(navegacion.temaActivo.ruta);
    progreso.historial.forEach((h) => {
        if (h.rutaTema) rutasSet.add(h.rutaTema);
    });

    if (rutasSet.size === 0) {
        router.mostrarToast("Abre un tema primero para repasar tus fallos.", "info");
        return;
    }

    router.mostrarLoader("Reuniendo tus reactivos fallados...");
    try {
        const temas = Array.from(rutasSet).map((ruta) => ({ ruta }));
        const banco = await contentService.obtenerBancoSimulacro(temas);
        const bancoV2 = banco.filter((p) => p?.enunciado && typeof p.enunciado === "object");

        const inicio = quizEngine.crearSesion({
            bancoPreguntas: bancoV2,
            modo: "escolar",
            nivel: null,
            soloErrores: true,
            cantidadSolicitada: Math.min(10, progreso.erroresActivos.length),
            erroresIds: progreso.erroresActivos,
            temaNombre: "Repaso de Errores",
            rutaTema: ""
        });

        if (!inicio.ok) {
            router.mostrarToast("No se encontraron reactivos v2.0 para tus fallos recientes.", "warning");
            return;
        }

        quizView.iniciar({ rutaTema: "" });
        router.irA("quiz");
    } finally {
        router.ocultarLoader();
    }
}

async function iniciarSimulacroAdmision({ materia, cantidad }) {
    if (!materia) return;
    router.mostrarLoader(`Armando simulacro de ${materia.titulo}...`);

    try {
        const temario = await contentService.obtenerTemarioMateria(materia.ruta_temario);
        const temas = [];
        for (const b of (temario.bloques || [])) {
            for (const t of (b.temas || [])) {
                temas.push({
                    ruta: `${temario.rutaBase}/${b.carpeta}/${t.carpeta}`,
                    nombre: t.nombre
                });
            }
        }

        const banco = await contentService.obtenerBancoSimulacro(temas);
        const bancoV2 = banco.filter((p) => p?.enunciado && typeof p.enunciado === "object");

        const { progreso } = store.getState();
        const inicio = quizEngine.crearSesion({
            bancoPreguntas: bancoV2,
            modo: "admision",
            nivel: null,
            cantidadSolicitada: cantidad,
            erroresIds: progreso.erroresActivos,
            vistosRecientesIds: progreso.vistosRecientes,
            temaNombre: `Simulacro · ${materia.titulo}`,
            rutaTema: ""
        });

        if (!inicio.ok) {
            router.mostrarToast(
                `Se requieren al menos ${inicio.minimoRequerido} reactivos v2.0 en ${materia.titulo} (disponibles: ${inicio.disponibles}).`,
                "warning",
                4500
            );
            return;
        }

        if (inicio.ajustadaPorBanco) {
            router.mostrarToast(`Simulacro ajustado a ${inicio.cantidadFinal} preguntas disponibles.`, "info");
        }

        quizView.iniciar({ rutaTema: "" });
        router.irA("quiz");
    } catch (err) {
        console.error(err);
        router.mostrarToast("No se pudo armar el simulacro.", "danger");
    } finally {
        router.ocultarLoader();
    }
}

async function manejarFinSesion(resultado) {
    const recompensa = calcularXPSesion(resultado);
    if (recompensa.estrellas >= 2) reproducirSonido("win");

    const registroHistorial = {
        modo: resultado.modo,
        tema: resultado.tema,
        rutaTema: resultado.rutaTema,
        fecha: resultado.fecha,
        porcentaje: resultado.porcentaje,
        nota: resultado.nota,
        puntaje: resultado.puntaje,
        tiempoTotalSeg: resultado.tiempoTotalSeg,
        detalles: resultado.detalles
    };

    store.registrarResultadoSesion({
        registroHistorial,
        xpGanada: recompensa.xpGanada,
        idsFallados: resultado.idsFallados,
        idsAcertados: resultado.idsAcertados,
        idsVistos: resultado.idsVistos
    });

    let rachaNueva = null;
    if (resultado.modo === "diario") {
        const { progreso } = store.getState();
        const calc = calcularNuevaRacha(progreso.rachaActual, progreso.ultimaRachaISO);
        if (calc.cambio) {
            store.actualizarRacha(calc.rachaActual, calc.ultimaRachaISO);
            rachaNueva = calc;
            router.mostrarToast(`🔥 ¡Racha aumentada a ${calc.rachaActual} días!`, "success");
        }
    }

    const estadoActual = store.getState();
    if (estadoActual.auth.autenticado && estadoActual.auth.uid) {
        try {
            await userRepository.registrarSesionCompleta(estadoActual.auth.uid, {
                registroHistorial,
                xpTotal: estadoActual.progreso.xp,
                erroresActivos: estadoActual.progreso.erroresActivos,
                vistosRecientes: estadoActual.progreso.vistosRecientes,
                rachaActual: rachaNueva ? rachaNueva.rachaActual : null,
                ultimaRachaISO: rachaNueva ? rachaNueva.ultimaRachaISO : null
            });
        } catch (err) {
            console.warn("Error guardando sesión en Firestore:", err);
        }
    }

    resultsView.render({ resultado, recompensa });
    router.irA("results");
}

function enlazarHeaderGlobal() {
    const header = document.getElementById("app-header");
    const dropdown = document.getElementById("user-dropdown");
    const trigger = document.getElementById("btn-user-menu");

    const cerrarMenu = () => {
        dropdown?.classList.add("hidden");
        trigger?.setAttribute("aria-expanded", "false");
    };

    document.addEventListener("click", (e) => {
        if (!dropdown || dropdown.classList.contains("hidden")) return;
        if (!dropdown.contains(e.target) && !trigger?.contains(e.target)) {
            cerrarMenu();
        }
    });

    header?.addEventListener("click", async (e) => {
        const btn = e.target.closest("[data-action]");
        if (!btn) return;

        const accion = btn.dataset.action;

        if (accion === "ir-dashboard") {
            cerrarMenu();
            if (store.getState().navegacion.vistaActual === "quiz") {
                const ok = await modalsView.confirmar({
                    titulo: "¿Salir del examen?",
                    mensaje: "Perderás el progreso de la sesión en curso.",
                    textoConfirmar: "Sí, salir",
                    peligro: true
                });
                if (!ok) return;
            }
            router.irA("dashboard");
        } else if (accion === "toggle-tema") {
            const actual = store.getState().preferencias.tema;
            const nuevo = actual === "oscuro" ? "claro" : "oscuro";
            store.setTema(nuevo);
            sincronizarPerfilEnNube({ tema: nuevo });
        } else if (accion === "toggle-menu") {
            const abierto = dropdown?.classList.toggle("hidden") === false;
            trigger?.setAttribute("aria-expanded", String(abierto));
        } else if (accion === "abrir-temario-global") {
            cerrarMenu();
            try {
                const datos = await contentService.obtenerTemarioGlobal();
                modalsView.abrirTemarioGlobal(datos);
            } catch {
                router.mostrarToast("No se pudo cargar el mapa global de temas.", "warning");
            }
        } else if (accion === "abrir-perfil") {
            cerrarMenu();
            abrirModalPerfil();
        } else if (accion === "abrir-historial") {
            cerrarMenu();
            abrirModalHistorial(0);
        } else if (accion === "abrir-config") {
            cerrarMenu();
            abrirModalConfig();
        } else if (accion === "abrir-auth") {
            cerrarMenu();
            abrirModalAuth("login");
        } else if (accion === "cerrar-sesion") {
            cerrarMenu();
            const ok = await modalsView.confirmar({
                titulo: "¿Cerrar sesión?",
                mensaje: "Tu progreso permanece seguro en la nube.",
                textoConfirmar: "Cerrar sesión",
                peligro: true
            });
            if (ok) {
                await authService.cerrarSesion();
                router.mostrarToast("Sesión cerrada.", "info");
                router.irA("dashboard");
            }
        }
    });
}

function abrirModalAuth(modoInicial = "login") {
    modalsView.abrirAuth({
        modoInicial,
        onLogin: async ({ email, password }) => {
            const res = await authService.iniciarSesion(email, password);
            if (res.exito) {
                localStorage.setItem(STORAGE_KEYS.ONBOARDING_VISTO, "true");
                router.mostrarToast("¡Bienvenido de vuelta!", "success");
                router.irA("dashboard");
            }
            return res;
        },
        onRegistro: async ({ email, password, nombre }) => {
            const res = await authService.registrarse(email, password, nombre);
            if (res.exito) {
                localStorage.setItem(STORAGE_KEYS.ONBOARDING_VISTO, "true");
                router.mostrarToast("Cuenta creada y sincronizada.", "success");
                router.irA("dashboard");
            }
            return res;
        }
    });
}

function abrirModalPerfil() {
    modalsView.abrirPerfil({
        state: store.getState(),
        onGuardar: async ({ nivel, meta }) => {
            store.setNivel(nivel);
            store.setMeta(meta);
            const { modoActivo } = store.getState().perfil;
            await sincronizarPerfilEnNube({ nivel, meta, modoActivo });
            router.mostrarToast("Perfil actualizado.", "success");
        }
    });
}

function abrirModalHistorial(indiceInicial = 0) {
    modalsView.abrirHistorial({
        historial: store.getState().progreso.historial,
        indiceInicial,
        onLimpiar: async () => {
            const ok = await modalsView.confirmar({
                titulo: "¿Borrar historial?",
                mensaje: "Se eliminarán todos los registros de sesiones anteriores.",
                textoConfirmar: "Borrar todo",
                peligro: true
            });
            if (!ok) return;
            const { auth } = store.getState();
            if (auth.autenticado && auth.uid) {
                await userRepository.limpiarHistorial(auth.uid);
            }
            store.limpiarHistorial();
            router.mostrarToast("Historial limpiado.", "info");
        }
    });
}

function abrirModalConfig() {
    modalsView.abrirConfig({
        state: store.getState(),
        onGuardarNombre: async (nuevoNombre) => {
            store.setNombre(nuevoNombre);
            await sincronizarPerfilEnNube({ nombre: nuevoNombre });
            router.mostrarToast("Nombre actualizado.", "success");
        },
        onToggleSonido: (activo) => {
            store.setSonidoActivo(activo);
            sincronizarPerfilEnNube({ sonidoActivo: activo });
            if (activo) reproducirSonido("click");
        },
        onEliminarCuenta: async () => {
            const ok = await modalsView.confirmar({
                titulo: "¿Eliminar cuenta permanentemente?",
                mensaje: "Esta acción no se puede deshacer y borrará tu historial y progreso.",
                textoConfirmar: "Sí, eliminar mi cuenta",
                peligro: true
            });
            if (!ok) return;

            const res = await authService.eliminarCuenta();
            if (res.exito) {
                router.mostrarToast("Cuenta eliminada.", "info");
                router.irA("dashboard");
            } else if (res.mensaje === "REQUIERE_RELOGIN") {
                router.mostrarToast("Por seguridad, vuelve a iniciar sesión antes de eliminar tu cuenta.", "warning", 4500);
            } else {
                router.mostrarToast(res.mensaje || "No se pudo eliminar la cuenta.", "danger");
            }
        }
    });
}

async function arrancar() {
    router.inicializar({
        onLeaveVista: (vistaPrevia) => {
            if (vistaPrevia === "quiz") quizView?.destruir();
        }
    });

    modalsView = new ModalsView(document.getElementById("modal-root"));

    theoryView = new TheoryView(document.getElementById("view-theory"), {
        onVolver: () => router.irA("dashboard"),
        onAbrirVideo: ({ youtubeId, titulo }) => modalsView.abrirVideo({ youtubeId, titulo }),
        onIniciarQuiz: ({ rutaTema, teoria }) => {
            lanzarQuizTema({
                rutaTema,
                nombreTema: teoria?.meta?.tema || "Práctica"
            });
        }
    });

    quizView = new QuizView(document.getElementById("view-quiz"), quizEngine, {
        onReproducirSonido: reproducirSonido,
        onFinalizar: manejarFinSesion,
        onRepasarTeoria: ({ rutaTema, seccionTeoriaId }) => {
            abrirTema({ ruta: rutaTema, seccionInicialId: seccionTeoriaId });
        },
        onSolicitarSalida: async (estado) => {
            if (estado && estado.respondidas > 0) {
                const ok = await modalsView.confirmar({
                    titulo: "¿Salir del examen?",
                    mensaje: "Perderás el avance de esta sesión.",
                    textoConfirmar: "Sí, salir",
                    peligro: true
                });
                if (!ok) return;
            }
            quizView.destruir();
            quizEngine.reiniciar();
            router.irA("dashboard");
        }
    });

    resultsView = new ResultsView(document.getElementById("view-results"), {
        onVolverPanel: () => router.irA("dashboard"),
        onPracticarErroresTema: (res) => {
            lanzarQuizTema({
                rutaTema: res.rutaTema,
                nombreTema: `${res.tema} (Repaso de fallos)`,
                soloErrores: true
            });
        },
        onRepasarTeoria: ({ rutaTema, seccionTeoriaId }) => {
            abrirTema({ ruta: rutaTema, seccionInicialId: seccionTeoriaId });
        }
    });

    dashboardView = new DashboardView({
        onCambiarModo: (modo) => {
            store.setModoActivo(modo);
            sincronizarPerfilEnNube({ modoActivo: modo });
        },
        onAbrirPerfil: abrirModalPerfil,
        onIniciarDiario: iniciarDesafioDiario,
        onRepasarErrores: iniciarRepasoErroresGlobal,
        onAbrirSimulacro: () => {
            if (materiasCache.length === 0) {
                router.mostrarToast("Aún no se cargaron las materias.", "warning");
                return;
            }
            modalsView.abrirSimulacro({
                materias: materiasCache,
                onIniciarSimulacro: iniciarSimulacroAdmision
            });
        },
        onAbrirUltimoResumen: () => abrirModalHistorial(0),
        onAbrirBloque: ({ bloque, temas, rutaBase }) => {
            modalsView.abrirSubtemas({
                bloque,
                temas,
                rutaBase,
                onElegirTema: (tema) => abrirTema(tema)
            });
        },
        onAbrirIndiceMateria: ({ materia, temario }) => {
            modalsView.abrirIndiceMateria({
                materiaTitulo: materia.titulo,
                bloques: temario.bloques,
                rutaBase: temario.rutaBase,
                nivel: store.getState().perfil.nivel,
                onElegirTema: (tema) => abrirTema(tema)
            });
        }
    });

    onboardingView = new OnboardingView(document.getElementById("view-onboarding"), {
        onSaltarALogin: () => {
            localStorage.setItem(STORAGE_KEYS.ONBOARDING_VISTO, "true");
            router.irA("dashboard");
            abrirModalAuth("login");
        },
        onCompletar: ({ meta, nivel, abrirRegistro }) => {
            store.setNivel(nivel);
            store.setMeta(meta);
            localStorage.setItem(STORAGE_KEYS.ONBOARDING_VISTO, "true");
            router.irA("dashboard");
            if (abrirRegistro) abrirModalAuth("registro");
        }
    });

    enlazarHeaderGlobal();

    // Sincronización reactiva del Dashboard ante cualquier cambio de estado
    store.subscribe((estado) => dashboardView.sync(estado));

    router.mostrarLoader("Conectando tu espacio de estudio...");

    try {
        const [, materias] = await Promise.all([
            authService.inicializar(),
            contentService.obtenerMaterias().catch(() => [])
        ]);

        materiasCache = materias;
        dashboardView.sync(store.getState());

        dashboardView.renderMaterias(materiasCache, async (materia) => {
            dashboardView.mostrarCargandoBloques();
            try {
                const temario = await contentService.obtenerTemarioMateria(materia.ruta_temario);
                dashboardView.renderBloques(temario, store.getState().perfil.nivel);
            } catch (err) {
                console.error(err);
                router.mostrarToast(`No se pudo cargar ${materia.titulo}.`, "danger");
            }
        });

        const onboardingVisto = localStorage.getItem(STORAGE_KEYS.ONBOARDING_VISTO) === "true";
        const autenticado = store.getState().auth.autenticado;

        if (!onboardingVisto && !autenticado) {
            onboardingView.render();
            router.irA("onboarding");
        } else {
            router.irA("dashboard");
        }
    } catch (err) {
        console.error("Error durante el arranque:", err);
        router.mostrarToast("Hubo un problema al iniciar la aplicación.", "danger");
        router.irA("dashboard");
    } finally {
        router.ocultarLoader();
    }
}

document.addEventListener("DOMContentLoaded", arrancar);
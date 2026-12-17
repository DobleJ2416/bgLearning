/**
 * Repositorio de datos del usuario en Firestore.
 * Agrupa escrituras con writeBatch y gestiona fusión sin duplicar XP.
 */
import {
    doc,
    getDoc,
    getDocs,
    setDoc,
    updateDoc,
    collection,
    query,
    orderBy,
    limit,
    writeBatch,
    Timestamp,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { db, firebaseDisponible } from "./firebase.js";
import { GAMIFICACION } from "../core/config.js";
import { evaluarEstadoRacha } from "../engine/gamification.js";

const TAMANO_LOTE_BORRADO = 450;

function normalizarFechaISO(valor) {
    if (!valor) return null;
    if (typeof valor.toDate === "function") return valor.toDate().toISOString();
    const d = new Date(valor);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function aTimestampONull(iso) {
    if (!iso) return null;
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? null : Timestamp.fromDate(d);
}

class UserRepository {
    _docUsuario(uid) {
        return doc(db, "usuarios", uid);
    }

    _colHistorial(uid) {
        return collection(db, "usuarios", uid, "historial");
    }

    /**
     * Descarga el perfil y el historial reciente; si recibe progreso de invitado,
     * fusiona en una sola operación controlada sin duplicar experiencia.
     */
    async cargarOFusionarUsuario(user, snapshotInvitado = null, nombreRegistro = null) {
        if (!firebaseDisponible || !user) return null;

        const userRef = this._docUsuario(user.uid);
        const snap = await getDoc(userRef);

        // Caso 1: Usuario nuevo en Firestore
        if (!snap.exists()) {
            const basePerfil = snapshotInvitado?.perfil || {};
            const basePrefs = snapshotInvitado?.preferencias || {};
            const baseProg = snapshotInvitado?.progreso || {};

            const rachaEval = evaluarEstadoRacha(baseProg.rachaActual, baseProg.ultimaRachaISO);
            const rachaFinal = rachaEval.rachaVigente;
            const fechaRachaFinal = rachaFinal > 0 ? baseProg.ultimaRachaISO : null;

            const docNuevo = {
                email: user.email || "",
                nombre: nombreRegistro || user.displayName || "Estudiante",
                nivel: basePerfil.nivel || "secundaria",
                meta: basePerfil.meta || "refuerzo",
                modo_activo: basePerfil.modoActivo || "escolar",
                tema_preferido: basePrefs.tema || "claro",
                preferencia_sonido_mute: basePrefs.sonidoActivo === false,
                xp: Number(baseProg.xp || 0),
                racha_actual: rachaFinal,
                ultima_racha_fecha: aTimestampONull(fechaRachaFinal),
                errores_activos: Array.isArray(baseProg.erroresActivos) ? baseProg.erroresActivos : [],
                vistos_recientes: Array.isArray(baseProg.vistosRecientes) ? baseProg.vistosRecientes : [],
                fecha_registro: serverTimestamp()
            };

            const batch = writeBatch(db);
            batch.set(userRef, docNuevo);

            const historialLocal = Array.isArray(baseProg.historial) ? baseProg.historial.slice(0, 20) : [];
            for (const reg of historialLocal) {
                const regRef = doc(this._colHistorial(user.uid));
                batch.set(regRef, { ...reg, timestamp: serverTimestamp() });
            }

            await batch.commit();

            return {
                perfil: {
                    nombre: docNuevo.nombre,
                    nivel: docNuevo.nivel,
                    meta: docNuevo.meta,
                    modoActivo: docNuevo.modo_activo
                },
                preferencias: {
                    tema: docNuevo.tema_preferido,
                    sonidoActivo: !docNuevo.preferencia_sonido_mute
                },
                progreso: {
                    xp: docNuevo.xp,
                    rachaActual: rachaFinal,
                    ultimaRachaISO: fechaRachaFinal,
                    historial: historialLocal,
                    erroresActivos: docNuevo.errores_activos,
                    vistosRecientes: docNuevo.vistos_recientes
                }
            };
        }

        // Caso 2: Usuario existente en Firestore
        const nube = snap.data();
        const fechaNubeISO = normalizarFechaISO(nube.ultima_racha_fecha);
        const evalNube = evaluarEstadoRacha(nube.racha_actual, fechaNubeISO);

        let xpFinal = Number(nube.xp || 0);
        let rachaFinal = evalNube.rachaVigente;
        let fechaRachaFinal = rachaFinal > 0 ? fechaNubeISO : null;
        let erroresFinal = Array.isArray(nube.errores_activos) ? nube.errores_activos : [];
        let vistosFinal = Array.isArray(nube.vistos_recientes) ? nube.vistos_recientes : [];

        const actualizaciones = {};
        if (evalNube.expirada) {
            actualizaciones.racha_actual = 0;
        }

        const historialInvitado = [];

        // Fusionar progreso de invitado únicamente cuando viene de una sesión invitada real
        if (snapshotInvitado?.progreso) {
            const local = snapshotInvitado.progreso;
            const xpLocal = Number(local.xp || 0);
            if (xpLocal > 0) {
                xpFinal += xpLocal;
                actualizaciones.xp = xpFinal;
            }

            const evalLocal = evaluarEstadoRacha(local.rachaActual, local.ultimaRachaISO);
            if (evalLocal.rachaVigente > rachaFinal) {
                rachaFinal = evalLocal.rachaVigente;
                fechaRachaFinal = local.ultimaRachaISO;
                actualizaciones.racha_actual = rachaFinal;
                actualizaciones.ultima_racha_fecha = aTimestampONull(fechaRachaFinal);
            }

            if (Array.isArray(local.erroresActivos) && local.erroresActivos.length > 0) {
                erroresFinal = Array.from(new Set([...erroresFinal, ...local.erroresActivos]));
                actualizaciones.errores_activos = erroresFinal;
            }

            if (Array.isArray(local.vistosRecientes) && local.vistosRecientes.length > 0) {
                const combinados = [...vistosFinal, ...local.vistosRecientes];
                vistosFinal = Array.from(new Set(combinados)).slice(-GAMIFICACION.maxVistosRecientes);
                actualizaciones.vistos_recientes = vistosFinal;
            }

            if (Array.isArray(local.historial) && local.historial.length > 0) {
                historialInvitado.push(...local.historial.slice(0, 15));
            }
        }

        if (Object.keys(actualizaciones).length > 0 || historialInvitado.length > 0) {
            const batch = writeBatch(db);
            if (Object.keys(actualizaciones).length > 0) {
                batch.update(userRef, actualizaciones);
            }
            for (const reg of historialInvitado) {
                const regRef = doc(this._colHistorial(user.uid));
                batch.set(regRef, { ...reg, timestamp: serverTimestamp() });
            }
            await batch.commit();
        }

        const historialNube = await this.obtenerHistorial(user.uid);

        return {
            perfil: {
                nombre: nube.nombre || user.displayName || (user.email ? user.email.split("@")[0] : "Estudiante"),
                nivel: nube.nivel || "secundaria",
                meta: nube.meta || "refuerzo",
                modoActivo: nube.modo_activo || (nube.meta === "examen" ? "admision" : "escolar")
            },
            preferencias: {
                tema: nube.tema_preferido || "claro",
                sonidoActivo: nube.preferencia_sonido_mute !== true
            },
            progreso: {
                xp: xpFinal,
                rachaActual: rachaFinal,
                ultimaRachaISO: fechaRachaFinal,
                historial: historialNube,
                erroresActivos: erroresFinal,
                vistosRecientes: vistosFinal
            }
        };
    }

    async obtenerHistorial(uid, limite = 25) {
        if (!firebaseDisponible || !uid) return [];
        const q = query(this._colHistorial(uid), orderBy("fecha", "desc"), limit(limite));
        const snap = await getDocs(q);
        return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    }

    /**
     * Guarda historial, XP, errores activos, vistos recientes y racha opcional
     * en una sola operación atómica de escritura.
     */
    async registrarSesionCompleta(uid, { registroHistorial, xpTotal, erroresActivos, vistosRecientes, rachaActual = null, ultimaRachaISO = null }) {
        if (!firebaseDisponible || !uid) return;

        const batch = writeBatch(db);
        const userRef = this._docUsuario(uid);
        const histRef = doc(this._colHistorial(uid));

        const camposUsuario = {
            xp: Number(xpTotal || 0),
            errores_activos: erroresActivos || [],
            vistos_recientes: vistosRecientes || []
        };

        if (rachaActual !== null) {
            camposUsuario.racha_actual = Number(rachaActual);
            camposUsuario.ultima_racha_fecha = aTimestampONull(ultimaRachaISO);
        }

        batch.update(userRef, camposUsuario);
        batch.set(histRef, {
            ...registroHistorial,
            timestamp: serverTimestamp()
        });

        await batch.commit();
    }

    async actualizarPerfil(uid, campos) {
        if (!firebaseDisponible || !uid) return;
        const payload = {};
        if (campos.nombre !== undefined) payload.nombre = campos.nombre;
        if (campos.nivel !== undefined) payload.nivel = campos.nivel;
        if (campos.meta !== undefined) payload.meta = campos.meta;
        if (campos.modoActivo !== undefined) payload.modo_activo = campos.modoActivo;
        if (campos.tema !== undefined) payload.tema_preferido = campos.tema;
        if (campos.sonidoActivo !== undefined) payload.preferencia_sonido_mute = !campos.sonidoActivo;

        if (Object.keys(payload).length === 0) return;
        await updateDoc(this._docUsuario(uid), payload);
    }

    async limpiarHistorial(uid) {
        if (!firebaseDisponible || !uid) return;
        const snap = await getDocs(query(this._colHistorial(uid)));
        if (snap.empty) return;

        for (let i = 0; i < snap.docs.length; i += TAMANO_LOTE_BORRADO) {
            const batch = writeBatch(db);
            snap.docs.slice(i, i + TAMANO_LOTE_BORRADO).forEach((d) => batch.delete(d.ref));
            await batch.commit();
        }
    }

    /**
     * Elimina primero toda la subcolección historial y después el documento principal.
     */
    async eliminarDatosUsuario(uid) {
        if (!firebaseDisponible || !uid) return;
        await this.limpiarHistorial(uid);
        const batch = writeBatch(db);
        batch.delete(this._docUsuario(uid));
        await batch.commit();
    }
}

export const userRepository = new UserRepository();
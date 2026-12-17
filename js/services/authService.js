/**
 * Gestión de autenticación y ciclo de vida de sesión.
 * Coordina Firebase Auth con el Store y UserRepository sin condiciones de carrera.
 */
import {
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    signOut,
    onAuthStateChanged,
    updateProfile,
    deleteUser
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { auth, firebaseDisponible } from "./firebase.js";
import { store } from "../core/store.js";
import { userRepository } from "./userRepository.js";

function mapearErrorAuth(error) {
    const mapa = {
        "auth/invalid-credential": "Correo o contraseña incorrectos.",
        "auth/email-already-in-use": "Este correo ya está registrado.",
        "auth/weak-password": "La contraseña debe tener al menos 6 caracteres.",
        "auth/invalid-email": "El formato del correo no es válido.",
        "auth/too-many-requests": "Demasiados intentos. Espera unos minutos.",
        "auth/network-request-failed": "Sin conexión a internet.",
        "auth/requires-recent-login": "REQUIERE_RELOGIN"
    };
    return mapa[error?.code] || error?.message || "Error de autenticación.";
}

function capturarSnapshotInvitado() {
    const estado = store.getState();
    if (estado.auth.autenticado) return null;

    const p = estado.progreso;
    const tieneAvance = p.xp > 0
        || p.rachaActual > 0
        || p.historial.length > 0
        || p.erroresActivos.length > 0;

    return {
        perfil: { ...estado.perfil },
        preferencias: { ...estado.preferencias },
        progreso: tieneAvance
            ? {
                xp: p.xp,
                rachaActual: p.rachaActual,
                ultimaRachaISO: p.ultimaRachaISO,
                historial: [...p.historial],
                erroresActivos: [...p.erroresActivos],
                vistosRecientes: [...p.vistosRecientes]
            }
            : null
    };
}

class AuthService {
    constructor() {
        this._manejoManualEnCurso = false;
        this._inicializado = false;
    }

    /**
     * Se suscribe una sola vez a Firebase Auth y resuelve tras el primer estado.
     */
    inicializar() {
        if (!firebaseDisponible || !auth) {
            store.setAuth({ cargando: false, autenticado: false, uid: null, email: null });
            return Promise.resolve(false);
        }

        return new Promise((resolve) => {
            onAuthStateChanged(auth, async (user) => {
                // Si iniciarSesion o registrarse están fusionando datos, evitar doble hidratación
                if (this._manejoManualEnCurso) return;

                try {
                    if (user) {
                        const datosNube = await userRepository.cargarOFusionarUsuario(user, null);
                        store.setAuth({
                            cargando: false,
                            autenticado: true,
                            uid: user.uid,
                            email: user.email
                        });
                        if (datosNube) store.hidratarDesdeNube(datosNube);
                    } else {
                        store.setAuth({
                            cargando: false,
                            autenticado: false,
                            uid: null,
                            email: null
                        });
                    }
                } catch (err) {
                    console.warn("Error sincronizando estado inicial:", err);
                    store.setAuth({ cargando: false });
                } finally {
                    if (!this._inicializado) {
                        this._inicializado = true;
                        resolve(Boolean(user));
                    }
                }
            });
        });
    }

    async iniciarSesion(email, password) {
        if (!firebaseDisponible) return { exito: false, mensaje: "Servicio no disponible." };

        const snapshotInvitado = capturarSnapshotInvitado();
        this._manejoManualEnCurso = true;

        try {
            const cred = await signInWithEmailAndPassword(auth, email, password);
            const datosNube = await userRepository.cargarOFusionarUsuario(cred.user, snapshotInvitado);

            store.setAuth({
                cargando: false,
                autenticado: true,
                uid: cred.user.uid,
                email: cred.user.email
            });
            if (datosNube) store.hidratarDesdeNube(datosNube);

            return { exito: true };
        } catch (error) {
            return { exito: false, mensaje: mapearErrorAuth(error) };
        } finally {
            this._manejoManualEnCurso = false;
        }
    }

    async registrarse(email, password, nombre) {
        if (!firebaseDisponible) return { exito: false, mensaje: "Servicio no disponible." };

        const snapshotInvitado = capturarSnapshotInvitado();
        this._manejoManualEnCurso = true;

        try {
            const cred = await createUserWithEmailAndPassword(auth, email, password);
            await updateProfile(cred.user, { displayName: nombre });

            const datosNube = await userRepository.cargarOFusionarUsuario(
                cred.user,
                snapshotInvitado,
                nombre
            );

            store.setAuth({
                cargando: false,
                autenticado: true,
                uid: cred.user.uid,
                email: cred.user.email
            });
            if (datosNube) store.hidratarDesdeNube(datosNube);

            return { exito: true };
        } catch (error) {
            return { exito: false, mensaje: mapearErrorAuth(error) };
        } finally {
            this._manejoManualEnCurso = false;
        }
    }

    async cerrarSesion() {
        if (firebaseDisponible && auth) {
            await signOut(auth);
        }
        store.resetAInvitado();
    }

    async eliminarCuenta() {
        if (!firebaseDisponible || !auth?.currentUser) {
            return { exito: false, mensaje: "No hay una sesión activa." };
        }

        const user = auth.currentUser;
        try {
            await userRepository.eliminarDatosUsuario(user.uid);
            await deleteUser(user);
            store.resetAInvitado();
            return { exito: true };
        } catch (error) {
            return { exito: false, mensaje: mapearErrorAuth(error) };
        }
    }
}

export const authService = new AuthService();
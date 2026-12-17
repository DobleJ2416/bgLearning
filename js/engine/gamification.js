/**
 * Lógica pura de XP, niveles, rangos y rachas.
 * Sin dependencias del DOM ni de Firebase.
 */
import { GAMIFICACION } from "../core/config.js";

/**
 * Convierte una fecha (Date o ISO) a clave local YYYY-MM-DD
 * para comparar días calendario sin errores por huso horario.
 */
export function obtenerClaveDiaLocal(fecha = new Date()) {
    const d = fecha instanceof Date ? fecha : new Date(fecha);
    if (Number.isNaN(d.getTime())) return null;
    const anio = d.getFullYear();
    const mes = String(d.getMonth() + 1).padStart(2, "0");
    const dia = String(d.getDate()).padStart(2, "0");
    return `${anio}-${mes}-${dia}`;
}

function diferenciaDiasLocal(fechaAnterior, fechaActual = new Date()) {
    const a = fechaAnterior instanceof Date ? new Date(fechaAnterior) : new Date(fechaAnterior);
    const b = fechaActual instanceof Date ? new Date(fechaActual) : new Date(fechaActual);
    if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return Infinity;

    const inicioA = new Date(a.getFullYear(), a.getMonth(), a.getDate());
    const inicioB = new Date(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((inicioB - inicioA) / (1000 * 60 * 60 * 24));
}

/**
 * Calcula nivel, rango y avance porcentual a partir de XP total.
 */
export function calcularNivelYProgreso(xpTotal = 0) {
    const xp = Math.max(0, Math.floor(Number(xpTotal) || 0));
    const nivel = Math.floor(Math.sqrt(xp / 100)) + 1;

    const xpBaseNivel = 100 * Math.pow(nivel - 1, 2);
    const xpSiguienteNivel = 100 * Math.pow(nivel, 2);
    const xpEnNivel = xp - xpBaseNivel;
    const xpNecesaria = xpSiguienteNivel - xpBaseNivel;
    const porcentaje = Math.min(100, Math.round((xpEnNivel / xpNecesaria) * 100));

    const rangoObj = GAMIFICACION.rangos.find((r) => nivel >= r.nivelMin)
        || GAMIFICACION.rangos[GAMIFICACION.rangos.length - 1];

    return {
        xpTotal: xp,
        nivel,
        rango: rangoObj.titulo,
        xpEnNivel,
        xpNecesaria,
        porcentaje
    };
}

/**
 * Calcula la recompensa de XP y estrellas de una sesión finalizada.
 */
export function calcularXPSesion({ aciertos = 0, total = 0, porcentaje = 0, modo = "escolar" }) {
    if (total <= 0) {
        return { xpGanada: 0, estrellas: 0, nivelResultado: "sin_datos" };
    }

    const baseAciertos = aciertos * GAMIFICACION.xpPorAcierto;
    const bonoModo = modo === "admision" ? 15 : 0;

    if (porcentaje === 100) {
        return {
            xpGanada: baseAciertos + GAMIFICACION.xpBonoPerfecto + bonoModo,
            estrellas: 3,
            nivelResultado: "perfecto"
        };
    }

    if (porcentaje >= 60) {
        return {
            xpGanada: baseAciertos + GAMIFICACION.xpPorCompletar + bonoModo,
            estrellas: 2,
            nivelResultado: "aprobado"
        };
    }

    return {
        xpGanada: Math.max(5, baseAciertos),
        estrellas: 1,
        nivelResultado: "repasar"
    };
}

/**
 * Evalúa si la racha sigue viva, ya se completó hoy o expiró por inactividad.
 */
export function evaluarEstadoRacha(rachaActual = 0, ultimaRachaISO = null, ahora = new Date()) {
    const racha = Math.max(0, Number(rachaActual) || 0);
    if (!ultimaRachaISO || racha === 0) {
        return {
            rachaVigente: 0,
            completadoHoy: false,
            expirada: false
        };
    }

    const diff = diferenciaDiasLocal(ultimaRachaISO, ahora);

    if (diff === 0) {
        return { rachaVigente: racha, completadoHoy: true, expirada: false };
    }
    if (diff === 1) {
        return { rachaVigente: racha, completadoHoy: false, expirada: false };
    }
    return { rachaVigente: 0, completadoHoy: false, expirada: true };
}

/**
 * Calcula la nueva racha al completar el Desafío Diario (evita sumar doble el mismo día).
 */
export function calcularNuevaRacha(rachaActual = 0, ultimaRachaISO = null, ahora = new Date()) {
    const estado = evaluarEstadoRacha(rachaActual, ultimaRachaISO, ahora);

    if (estado.completadoHoy) {
        return {
            cambio: false,
            rachaActual: estado.rachaVigente,
            ultimaRachaISO
        };
    }

    return {
        cambio: true,
        rachaActual: estado.rachaVigente + 1,
        ultimaRachaISO: ahora.toISOString()
    };
}
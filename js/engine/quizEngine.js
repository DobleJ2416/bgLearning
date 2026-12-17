/**
 * Motor puro de exámenes para BG Learning (Esquema JSON v2.0).
 * Sin dependencias del DOM: gestiona selección, balance de dificultad,
 * antirrepetición, límites mínimos y reglas de modo escolar vs admisión.
 */
import { MODOS_ESTUDIO } from "../core/config.js";

const ORDEN_DIFICULTAD = ["basico", "intermedio", "avanzado"];

const REDISTRIBUCION_ADYACENTE = {
    basico: ["intermedio", "avanzado"],
    intermedio: ["basico", "avanzado"],
    avanzado: ["intermedio", "basico"]
};

/**
 * Barajado imparcial Fisher-Yates (no muta el arreglo original).
 */
export function barajarFisherYates(lista) {
    const copia = [...lista];
    for (let i = copia.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copia[i], copia[j]] = [copia[j], copia[i]];
    }
    return copia;
}

/**
 * Normaliza entradas v2.0 ({ preguntas: [...] }) o arreglos directos.
 */
function normalizarBanco(banco) {
    if (!banco) return [];
    const lista = Array.isArray(banco) ? banco : (banco.preguntas || []);
    return lista.filter((p) => p && p.id && Array.isArray(p.opciones) && p.opciones.length >= 2);
}

/**
 * Ordena preguntas dentro de una misma dificultad en 3 cubetas de prioridad:
 * 1) Falladas previamente -> 2) No vistas recientemente -> 3) Vistas recientemente.
 */
function ordenarPorPrioridad(preguntas, setErrores, setVistos) {
    const falladas = [];
    const nuevas = [];
    const vistas = [];

    for (const p of preguntas) {
        if (setErrores.has(p.id)) falladas.push(p);
        else if (!setVistos.has(p.id)) nuevas.push(p);
        else vistas.push(p);
    }

    return [
        ...barajarFisherYates(falladas),
        ...barajarFisherYates(nuevas),
        ...barajarFisherYates(vistas)
    ];
}

/**
 * Selecciona exactamente `cantidad` preguntas sin duplicados,
 * respetando la distribución de dificultad y redistribuyendo faltantes.
 */
function seleccionarConBalance(elegibles, cantidad, distribucion, setErrores, setVistos) {
    const cubetas = { basico: [], intermedio: [], avanzado: [] };

    for (const pregunta of elegibles) {
        const dif = ORDEN_DIFICULTAD.includes(pregunta.dificultad)
            ? pregunta.dificultad
            : "intermedio";
        cubetas[dif].push(pregunta);
    }

    // Priorizar cada cubeta internamente
    for (const dif of ORDEN_DIFICULTAD) {
        cubetas[dif] = ordenarPorPrioridad(cubetas[dif], setErrores, setVistos);
    }

    // Calcular cuotas iniciales por dificultad
    const cuotas = {
        basico: Math.floor(cantidad * (distribucion.basico ?? 0.34)),
        intermedio: Math.floor(cantidad * (distribucion.intermedio ?? 0.33)),
        avanzado: Math.floor(cantidad * (distribucion.avanzado ?? 0.33))
    };

    // Ajustar residuo por redondeo priorizando dificultad intermedia
    let asignadas = cuotas.basico + cuotas.intermedio + cuotas.avanzado;
    const ordenResiduo = ["intermedio", "basico", "avanzado"];
    let idx = 0;
    while (asignadas < cantidad) {
        cuotas[ordenResiduo[idx % ordenResiduo.length]]++;
        asignadas++;
        idx++;
    }

    const seleccionadas = [];
    let faltantes = 0;

    // Primera pasada: tomar lo disponible de cada cuota
    for (const dif of ORDEN_DIFICULTAD) {
        const tomar = Math.min(cuotas[dif], cubetas[dif].length);
        seleccionadas.push(...cubetas[dif].splice(0, tomar));
        if (tomar < cuotas[dif]) {
            faltantes += (cuotas[dif] - tomar);
        }
    }

    // Segunda pasada: redistribuir faltantes desde dificultades adyacentes
    if (faltantes > 0) {
        for (const difBase of ORDEN_DIFICULTAD) {
            if (faltantes === 0) break;
            for (const difAlterna of REDISTRIBUCION_ADYACENTE[difBase]) {
                if (faltantes === 0) break;
                const disponibles = cubetas[difAlterna];
                if (disponibles.length > 0) {
                    const tomar = Math.min(faltantes, disponibles.length);
                    seleccionadas.push(...disponibles.splice(0, tomar));
                    faltantes -= tomar;
                }
            }
        }
    }

    // Barajar orden final y barajar opciones de cada reactivo
    return barajarFisherYates(seleccionadas).map((p) => ({
        ...p,
        opciones: barajarFisherYates(p.opciones)
    }));
}

export class QuizEngine {
    constructor() {
        this._sesion = null;
    }

    /**
     * Inicia una sesión configurada y valida límites mínimos del banco.
     */
    crearSesion({
        bancoPreguntas,
        modo = "escolar",
        nivel = null,
        cantidadSolicitada = null,
        soloErrores = false,
        erroresIds = [],
        vistosRecientesIds = [],
        temaNombre = "Práctica",
        rutaTema = ""
    }) {
        const reglas = MODOS_ESTUDIO[modo] || MODOS_ESTUDIO.escolar;
        const todas = normalizarBanco(bancoPreguntas);
        const setErrores = new Set(erroresIds);
        const setVistos = new Set(vistosRecientesIds);

        // 1. Filtrar por grado y modo (en diario se aceptan ambos modos)
        let elegibles = todas.filter((p) => {
            const cumpleNivel = !nivel || !Array.isArray(p.niveles) || p.niveles.includes(nivel);
            const cumpleModo = modo === "diario" || !Array.isArray(p.modos) || p.modos.includes(modo);
            return cumpleNivel && cumpleModo;
        });

        // 2. Si es sesión de repaso de errores, acotar solo a fallos activos
        if (soloErrores) {
            elegibles = elegibles.filter((p) => setErrores.has(p.id));
        }

        // 3. Validar mínimo operable sin duplicar reactivos
        const minimoRequerido = soloErrores ? 1 : reglas.minimoPreguntas;
        if (elegibles.length < minimoRequerido) {
            this._sesion = null;
            return {
                ok: false,
                codigo: soloErrores ? "SIN_ERRORES_PENDIENTES" : "BANCO_INSUFICIENTE",
                disponibles: elegibles.length,
                minimoRequerido
            };
        }

        const objetivo = Math.max(minimoRequerido, cantidadSolicitada || reglas.cantidadPorDefecto);
        const cantidadFinal = Math.min(objetivo, elegibles.length);
        const ajustadaPorBanco = cantidadFinal < objetivo;

        // 4. Construir cola equilibrada
        const preguntas = seleccionarConBalance(
            elegibles,
            cantidadFinal,
            reglas.distribucionDificultad,
            setErrores,
            setVistos
        );

        const duracionLimiteSeg = reglas.temporizadorActivo
            ? cantidadFinal * reglas.segundosPorPregunta
            : 0;

        this._sesion = {
            estado: "en_curso", // en_curso | finalizada
            modo: reglas.id,
            reglas,
            soloErrores,
            temaNombre,
            rutaTema,
            preguntas,
            indiceActual: 0,
            respuestas: new Map(), // preguntaId -> { opcionId, usoPista, marcadaParaRevisar, respondidaEn }
            iniciadaEn: Date.now(),
            finalizadaEn: null,
            duracionLimiteSeg
        };

        return {
            ok: true,
            ajustadaPorBanco,
            cantidadSolicitada: objetivo,
            cantidadFinal,
            estado: this.obtenerEstadoPublico()
        };
    }

    obtenerEstadoPublico() {
        if (!this._sesion) return null;
        const {
            estado,
            modo,
            reglas,
            temaNombre,
            preguntas,
            indiceActual,
            respuestas,
            duracionLimiteSeg,
            iniciadaEn
        } = this._sesion;

        const actual = preguntas[indiceActual];
        const registroActual = respuestas.get(actual.id) || null;

        return {
            estado,
            modo,
            reglas,
            temaNombre,
            indiceActual,
            totalPreguntas: preguntas.length,
            respondidas: Array.from(respuestas.values()).filter((r) => r.opcionId !== null).length,
            duracionLimiteSeg,
            iniciadaEn,
            preguntaActual: {
                id: actual.id,
                tipo: actual.tipo,
                dificultad: actual.dificultad,
                subtema: actual.subtema,
                seccionTeoriaId: actual.seccionTeoriaId || null,
                enunciado: actual.enunciado,
                opciones: actual.opciones,
                tienePista: Boolean(actual.pista && reglas.permitePistas)
            },
            estadoActual: {
                opcionElegida: registroActual?.opcionId ?? null,
                usoPista: Boolean(registroActual?.usoPista),
                marcadaParaRevisar: Boolean(registroActual?.marcadaParaRevisar),
                bloqueada: Boolean(reglas.retroalimentacionInmediata && registroActual?.opcionId)
            },
            mapaNavegacion: preguntas.map((p, idx) => {
                const r = respuestas.get(p.id);
                return {
                    indice: idx,
                    id: p.id,
                    respondida: Boolean(r?.opcionId),
                    marcada: Boolean(r?.marcadaParaRevisar)
                };
            })
        };
    }

    usarPista() {
        if (!this._sesion || this._sesion.estado !== "en_curso") return null;
        if (!this._sesion.reglas.permitePistas) return null;

        const actual = this._sesion.preguntas[this._sesion.indiceActual];
        if (!actual.pista) return null;

        const previo = this._sesion.respuestas.get(actual.id) || {
            opcionId: null,
            usoPista: false,
            marcadaParaRevisar: false,
            respondidaEn: null
        };
        previo.usoPista = true;
        this._sesion.respuestas.set(actual.id, previo);

        return actual.pista;
    }

    alternarMarcaRevision() {
        if (!this._sesion || this._sesion.estado !== "en_curso") return false;
        const actual = this._sesion.preguntas[this._sesion.indiceActual];

        const previo = this._sesion.respuestas.get(actual.id) || {
            opcionId: null,
            usoPista: false,
            marcadaParaRevisar: false,
            respondidaEn: null
        };
        previo.marcadaParaRevisar = !previo.marcadaParaRevisar;
        this._sesion.respuestas.set(actual.id, previo);

        return previo.marcadaParaRevisar;
    }

    responder(opcionId) {
        if (!this._sesion || this._sesion.estado !== "en_curso") {
            return { ok: false, motivo: "SESION_NO_ACTIVA" };
        }

        const { preguntas, indiceActual, respuestas, reglas } = this._sesion;
        const actual = preguntas[indiceActual];
        const previo = respuestas.get(actual.id) || {
            opcionId: null,
            usoPista: false,
            marcadaParaRevisar: false,
            respondidaEn: null
        };

        // En modo con retroalimentación inmediata no se permite cambiar tras responder
        if (reglas.retroalimentacionInmediata && previo.opcionId !== null) {
            return { ok: false, motivo: "PREGUNTA_YA_RESPONDIDA" };
        }

        const opcionValida = actual.opciones.some((o) => o.id === opcionId);
        if (!opcionValida) {
            return { ok: false, motivo: "OPCION_INVALIDA" };
        }

        previo.opcionId = opcionId;
        previo.respondidaEn = Date.now();
        respuestas.set(actual.id, previo);

        if (reglas.retroalimentacionInmediata) {
            const esCorrecta = opcionId === actual.correcta;
            return {
                ok: true,
                revelada: true,
                esCorrecta,
                correctaId: actual.correcta,
                explicacion: actual.explicacion || null,
                seccionTeoriaId: actual.seccionTeoriaId || null,
                esUltima: indiceActual >= preguntas.length - 1
            };
        }

        // En modo admisión (simulacro) la respuesta queda registrada sin revelarse aún
        return {
            ok: true,
            revelada: false,
            opcionGuardada: opcionId,
            esUltima: indiceActual >= preguntas.length - 1
        };
    }

    irAPregunta(nuevoIndice) {
        if (!this._sesion || this._sesion.estado !== "en_curso") return null;
        if (!this._sesion.reglas.navegacionLibre) return null;
        if (nuevoIndice < 0 || nuevoIndice >= this._sesion.preguntas.length) return null;

        this._sesion.indiceActual = nuevoIndice;
        return this.obtenerEstadoPublico();
    }

    siguiente() {
        if (!this._sesion || this._sesion.estado !== "en_curso") return null;
        if (this._sesion.indiceActual < this._sesion.preguntas.length - 1) {
            this._sesion.indiceActual++;
            return this.obtenerEstadoPublico();
        }
        return null;
    }

    anterior() {
        if (!this._sesion || this._sesion.estado !== "en_curso") return null;
        if (!this._sesion.reglas.navegacionLibre) return null;
        if (this._sesion.indiceActual > 0) {
            this._sesion.indiceActual--;
            return this.obtenerEstadoPublico();
        }
        return null;
    }

    finalizar({ porTiempoAgotado = false } = {}) {
        if (!this._sesion) return null;
        this._sesion.estado = "finalizada";
        this._sesion.finalizadaEn = Date.now();

        const { preguntas, respuestas, modo, temaNombre, rutaTema, iniciadaEn, finalizadaEn } = this._sesion;

        let aciertos = 0;
        let fallos = 0;
        let omitidas = 0;

        const idsAcertados = [];
        const idsFallados = [];
        const idsVistos = [];
        const seccionesRepasoSet = new Set();
        const porDificultad = {
            basico: { total: 0, aciertos: 0 },
            intermedio: { total: 0, aciertos: 0 },
            avanzado: { total: 0, aciertos: 0 }
        };
        const porSubtema = {};

        const detalles = preguntas.map((p) => {
            const reg = respuestas.get(p.id);
            const opcionElegida = reg?.opcionId ?? null;
            const esCorrecta = opcionElegida === p.correcta;
            const fueOmitida = opcionElegida === null;

            idsVistos.push(p.id);

            const difKey = ORDEN_DIFICULTAD.includes(p.dificultad) ? p.dificultad : "intermedio";
            porDificultad[difKey].total++;

            const subtemaKey = p.subtema || "General";
            if (!porSubtema[subtemaKey]) {
                porSubtema[subtemaKey] = { total: 0, aciertos: 0, seccionTeoriaId: p.seccionTeoriaId || null };
            }
            porSubtema[subtemaKey].total++;

            if (esCorrecta) {
                aciertos++;
                porDificultad[difKey].aciertos++;
                porSubtema[subtemaKey].aciertos++;
                idsAcertados.push(p.id);
            } else {
                if (fueOmitida) omitidas++;
                else fallos++;
                idsFallados.push(p.id);
                if (p.seccionTeoriaId) seccionesRepasoSet.add(p.seccionTeoriaId);
            }

            const opcionCorrectaObj = p.opciones.find((o) => o.id === p.correcta) || null;
            const opcionElegidaObj = p.opciones.find((o) => o.id === opcionElegida) || null;

            return {
                id: p.id,
                subtema: subtemaKey,
                dificultad: difKey,
                enunciado: p.enunciado,
                estado: esCorrecta ? "correct" : (fueOmitida ? "omitted" : "wrong"),
                opcionElegida: opcionElegidaObj,
                opcionCorrecta: opcionCorrectaObj,
                usoPista: Boolean(reg?.usoPista),
                explicacion: p.explicacion || null,
                seccionTeoriaId: p.seccionTeoriaId || null
            };
        });

        const total = preguntas.length;
        const porcentaje = total > 0 ? Math.round((aciertos / total) * 100) : 0;
        const nota = total > 0 ? ((aciertos / total) * 10).toFixed(1) : "0.0";
        const tiempoTotalSeg = Math.max(1, Math.round((finalizadaEn - iniciadaEn) / 1000));

        return {
            modo,
            tema: temaNombre,
            rutaTema,
            fecha: new Date(finalizadaEn).toISOString(),
            porTiempoAgotado,
            tiempoTotalSeg,
            total,
            aciertos,
            fallos,
            omitidas,
            porcentaje,
            nota,
            puntaje: `${aciertos}/${total}`,
            porDificultad,
            porSubtema,
            idsAcertados,
            idsFallados,
            idsVistos,
            seccionesARepasar: Array.from(seccionesRepasoSet),
            detalles
        };
    }

    reiniciar() {
        this._sesion = null;
    }
}
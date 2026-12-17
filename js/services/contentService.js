/**
 * Carga y caché en memoria de materias, temarios, teoría y bancos de preguntas.
 * Soporta lecciones individuales, simulacros multi-tema y Desafío Diario.
 */

class ContentService {
    constructor() {
        this._materiasCache = null;
        this._temarioGlobalCache = null;
        this._temariosPorRuta = new Map();
        this._teoriasPorRuta = new Map();
        this._problemasPorRuta = new Map();
    }

    async _fetchJSON(ruta) {
        const res = await fetch(ruta);
        if (!res.ok) {
            throw new Error(`HTTP ${res.status} al cargar ${ruta}`);
        }
        return res.json();
    }

    async obtenerMaterias() {
        if (this._materiasCache) return this._materiasCache;
        const data = await this._fetchJSON("data/index_materias.json");
        this._materiasCache = Array.isArray(data) ? data : [];
        return this._materiasCache;
    }

    async obtenerTemarioGlobal() {
        if (this._temarioGlobalCache) return this._temarioGlobalCache;
        const data = await this._fetchJSON("data/temario.json");
        this._temarioGlobalCache = Array.isArray(data) ? data : [];
        return this._temarioGlobalCache;
    }

    async obtenerTemarioMateria(rutaTemario) {
        if (this._temariosPorRuta.has(rutaTemario)) {
            return this._temariosPorRuta.get(rutaTemario);
        }
        const data = await this._fetchJSON(rutaTemario);
        const rutaBase = data.ruta_base || rutaTemario.substring(0, rutaTemario.lastIndexOf("/"));
        const normalizado = { ...data, rutaBase };
        this._temariosPorRuta.set(rutaTemario, normalizado);
        return normalizado;
    }

    async obtenerTeoria(rutaTema) {
        if (this._teoriasPorRuta.has(rutaTema)) {
            return this._teoriasPorRuta.get(rutaTema);
        }
        try {
            const data = await this._fetchJSON(`${rutaTema}/teoria.json`);
            this._teoriasPorRuta.set(rutaTema, data);
            return data;
        } catch {
            return null;
        }
    }

    async obtenerProblemas(rutaTema) {
        if (this._problemasPorRuta.has(rutaTema)) {
            return this._problemasPorRuta.get(rutaTema);
        }
        try {
            const data = await this._fetchJSON(`${rutaTema}/problemas.json`);
            this._problemasPorRuta.set(rutaTema, data);
            return data;
        } catch {
            return null;
        }
    }

    async obtenerTemaCompleto(rutaTema) {
        const [teoria, problemas] = await Promise.all([
            this.obtenerTeoria(rutaTema),
            this.obtenerProblemas(rutaTema)
        ]);
        return { teoria, problemas };
    }

    /**
     * Reúne reactivos de múltiples temas para simulacros de Admisión,
     * ignorando temas que aún no tengan problemas.json sin abortar la carga.
     */
    async obtenerBancoSimulacro(temasSeleccionados) {
        const resultados = await Promise.allSettled(
            temasSeleccionados.map(async (item) => {
                const banco = await this.obtenerProblemas(item.ruta);
                if (!banco) return [];
                const lista = Array.isArray(banco) ? banco : (banco.preguntas || []);
                return lista.map((p) => ({
                    ...p,
                    _rutaTema: item.ruta,
                    _temaNombre: item.nombre || p.subtema || "General"
                }));
            })
        );

        const preguntas = [];
        for (const r of resultados) {
            if (r.status === "fulfilled" && Array.isArray(r.value)) {
                preguntas.push(...r.value);
            }
        }
        return preguntas;
    }

    /**
     * Selecciona un tema válido con preguntas disponibles para el Desafío Diario.
     */
    async obtenerBancoDesafioDiario(nivel = null) {
        const materias = await this.obtenerMaterias();
        if (materias.length === 0) return null;

        const materiasMezcladas = [...materias].sort(() => Math.random() - 0.5);

        for (const materia of materiasMezcladas) {
            try {
                const temario = await this.obtenerTemarioMateria(materia.ruta_temario);
                const candidatos = [];

                for (const bloque of (temario.bloques || [])) {
                    for (const tema of (bloque.temas || [])) {
                        const aplicaNivel = !nivel || !tema.niveles || tema.niveles.includes(nivel);
                        if (aplicaNivel) {
                            candidatos.push({
                                ruta: `${temario.rutaBase}/${bloque.carpeta}/${tema.carpeta}`,
                                nombre: tema.nombre
                            });
                        }
                    }
                }

                // Probar hasta 3 temas aleatorios dentro de la materia
                const muestra = candidatos.sort(() => Math.random() - 0.5).slice(0, 3);
                for (const candidato of muestra) {
                    const banco = await this.obtenerProblemas(candidato.ruta);
                    const lista = Array.isArray(banco) ? banco : (banco?.preguntas || []);
                    if (lista.length > 0) {
                        return {
                            temaNombre: candidato.nombre,
                            rutaTema: candidato.ruta,
                            bancoPreguntas: lista
                        };
                    }
                }
            } catch {
                // Continuar con la siguiente materia si una falla
            }
        }

        return null;
    }

    limpiarCache() {
        this._materiasCache = null;
        this._temarioGlobalCache = null;
        this._temariosPorRuta.clear();
        this._teoriasPorRuta.clear();
        this._problemasPorRuta.clear();
    }
}

export const contentService = new ContentService();
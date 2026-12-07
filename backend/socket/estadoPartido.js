import pool from '../db.js';
import { urlFotoJugador } from '../utils/token.js';

// Tiempo restante EXACTO (con fracción). Antes se truncaba lo transcurrido
// a segundos enteros, y cada pausa guardaba ese valor truncado: el reloj se
// corría casi 1 s por cada play/pausa. La referencia de tiempo es siempre
// la hora de ESTE proceso (Date.now()), también al escribirla en la base
// (ver ahoraParaDb), para no mezclar el reloj de Node con el de Postgres.
export function relojActual(partido) {
  const base = Number(partido.reloj_segundos) || 0;
  if (!partido.reloj_corriendo || !partido.reloj_referencia_en) return base;
  const transcurrido = (Date.now() - new Date(partido.reloj_referencia_en).getTime()) / 1000;
  return Math.max(0, base - transcurrido);
}

// Reloj de posesión (24"): corre solo mientras corre el reloj de juego.
export function relojPosesionActual(partido) {
  const base = Number(partido.posesion_segundos ?? 24);
  if (!partido.posesion_corriendo || !partido.posesion_referencia_en) return Math.max(0, base);
  return Math.max(0, base - (Date.now() - new Date(partido.posesion_referencia_en).getTime()) / 1000);
}

// Para las columnas enteras de eventos (reloj_segundos_evento).
const relojEvento = (partido) => Math.round(relojActual(partido));
const ahoraParaDb = () => new Date(Date.now());

// ── Reglamento FIBA ──
// Descalificación: 5 faltas (personales + técnicas + antideportivas), 2
// técnicas, 2 antideportivas, 1 técnica + 1 antideportiva, o 1 descalificante.
export function esDescalificado(j) {
  return j.faltasPersonales + j.faltasTecnicas + j.faltasAntideportivas >= 5
    || j.faltasTecnicas >= 2 || j.faltasAntideportivas >= 2
    || (j.faltasTecnicas >= 1 && j.faltasAntideportivas >= 1)
    || j.faltasDescalificantes >= 1;
}
// Penalización por faltas de equipo: desde la 4ª falta del cuarto, cada
// falta siguiente se sanciona con tiros libres (FIBA art. 41).
export const FALTAS_BONUS = 4;
// Tiempos muertos: 2 en la 1ª mitad, 3 en la 2ª mitad, 1 por prórroga; los
// no usados no pasan a la mitad/prórroga siguiente.
export const timeoutsIniciales = (periodo) => (periodo <= 2 ? 2 : periodo <= 4 ? 3 : 1);
export const tramoDeTimeouts = (periodo) => (periodo <= 2 ? 'mitad1' : periodo <= 4 ? 'mitad2' : `prorroga${periodo}`);
// En los últimos 2:00 del 4º cuarto un equipo puede usar como máximo 2
// tiempos muertos (si llegó con 3, uno se pierde).
export function timeoutsDisponibles(partido, equipo) {
  const actual = equipo === 'local' ? partido.timeouts_local : partido.timeouts_visita;
  if (Number(partido.periodo) === 4 && relojActual(partido) <= 120) return Math.min(actual, 2);
  return actual;
}

function totalesEquipo(roster) {
  return roster.reduce(
    (acc, j) => ({
      pts: acc.pts + j.pts,
      reb: acc.reb + j.reb,
      ast: acc.ast + j.ast,
      stl: acc.stl + j.stl,
      to: acc.to + j.to,
      faltas: acc.faltas + j.faltas,
    }),
    { pts: 0, reb: 0, ast: 0, stl: 0, to: 0, faltas: 0 }
  );
}

// `convocadosIds` (opcional): si el partido tiene una lista de convocados
// para este equipo (Mesa de control → "Elegir convocados", máx. 12
// sugerido), el roster que se usa para JUGAR queda restringido a esa
// lista — el plantel guardado del equipo (jugadores.equipo_id) sigue
// intacto, esto no borra ni desengancha a nadie, solo decide quién
// aparece acá para anotarle jugadas hoy. Array vacío = sin restricción
// (todo el plantel juega), el comportamiento de siempre.
async function cargarRoster(equipoId, partidoId, minutosPorJugador = new Map(), convocadosIds = [], ajustesFaltas = {}) {
  const resultado = await pool.query(
    `SELECT j.id, j.dorsal, j.nombre, j.tiene_foto, j.foto_token,
       COALESCE(SUM(CASE WHEN e.tipo IN ('PUNTO', 'TIRO_LIBRE') THEN e.puntos ELSE 0 END), 0)::int AS pts,
       COALESCE(SUM(CASE WHEN e.tipo = 'REBOTE' THEN 1 ELSE 0 END), 0)::int AS reb,
       COALESCE(SUM(CASE WHEN e.tipo = 'REBOTE' AND e.metadata->>'tipoRebote' = 'ofensivo' THEN 1 ELSE 0 END), 0)::int AS oreb,
       COALESCE(SUM(CASE WHEN e.tipo = 'REBOTE' AND e.metadata->>'tipoRebote' = 'defensivo' THEN 1 ELSE 0 END), 0)::int AS dreb,
       COALESCE(SUM(CASE WHEN e.tipo = 'TAPON' THEN 1 ELSE 0 END), 0)::int AS blk,
       COALESCE(SUM(CASE WHEN e.tipo = 'TIRO_FALLADO' AND e.puntos = 2 THEN 1 ELSE 0 END), 0)::int AS fg2f,
       COALESCE(SUM(CASE WHEN e.tipo = 'TIRO_FALLADO' AND e.puntos = 3 THEN 1 ELSE 0 END), 0)::int AS fg3f,
       COALESCE(SUM(CASE WHEN e.tipo = 'ASISTENCIA' THEN 1 ELSE 0 END), 0)::int AS ast,
       COALESCE(SUM(CASE WHEN e.tipo = 'ROBO' THEN 1 ELSE 0 END), 0)::int AS stl,
       COALESCE(SUM(CASE WHEN e.tipo = 'PERDIDA' THEN 1 ELSE 0 END), 0)::int AS "to",
       COALESCE(SUM(CASE WHEN e.tipo = 'TIRO_LIBRE' THEN (e.metadata->>'convertidos')::int ELSE 0 END), 0)::int AS ftm,
       COALESCE(SUM(CASE WHEN e.tipo = 'TIRO_LIBRE' THEN (e.metadata->>'intentos')::int ELSE 0 END), 0)::int AS fta,
       COALESCE(SUM(CASE WHEN e.tipo = 'PUNTO' AND e.puntos = 2 THEN 1 ELSE 0 END), 0)::int AS fg2m,
       COALESCE(SUM(CASE WHEN e.tipo = 'PUNTO' AND e.puntos = 3 THEN 1 ELSE 0 END), 0)::int AS fg3m,
       COALESCE(SUM(CASE WHEN e.tipo = 'FALTA' AND COALESCE(e.metadata->>'tipoFalta', 'personal') = 'personal' THEN 1 ELSE 0 END), 0)::int AS faltas_personales,
       COALESCE(SUM(CASE WHEN e.tipo = 'FALTA' AND e.metadata->>'tipoFalta' = 'tecnica' THEN 1 ELSE 0 END), 0)::int AS faltas_tecnicas,
       COALESCE(SUM(CASE WHEN e.tipo = 'FALTA' AND e.metadata->>'tipoFalta' = 'antideportiva' THEN 1 ELSE 0 END), 0)::int AS faltas_antideportivas,
       COALESCE(SUM(CASE WHEN e.tipo = 'FALTA' AND e.metadata->>'tipoFalta' = 'descalificante' THEN 1 ELSE 0 END), 0)::int AS faltas_descalificantes,
       COALESCE(SUM(CASE WHEN e.tipo = 'FALTA' THEN 1 ELSE 0 END), 0)::int AS faltas
     FROM jugadores j
     LEFT JOIN eventos_partido e ON e.jugador_id = j.id AND e.partido_id = $2
     WHERE j.equipo_id = $1 AND (j.temporal = false OR j.partido_id = $2)
       AND (COALESCE(array_length($3::int[], 1), 0) = 0 OR j.id = ANY($3::int[]))
     GROUP BY j.id
     ORDER BY j.dorsal ASC NULLS LAST, j.nombre ASC`,
    [equipoId, partidoId, convocadosIds]
  );

  return resultado.rows.map((j) => {
    // Ajuste manual de faltas personales (ver corregirFaltas) — vive en el
    // PARTIDO (`partidos.faltas_ajuste`, mapa jugadorId → delta), no en el
    // jugador: así una corrección no se arrastra al próximo partido.
    const ajuste = Number(ajustesFaltas?.[j.id]) || 0;
    const faltasPersonales = Math.max(0, j.faltas_personales + ajuste);
    const jugador = {
      id: j.id,
      dorsal: j.dorsal,
      nombre: j.nombre,
      fotoUrl: urlFotoJugador(j),
      pts: j.pts,
      reb: j.reb,
      ast: j.ast,
      stl: j.stl,
      to: j.to,
      ftm: j.ftm,
      fta: j.fta,
      fg2m: j.fg2m,
      fg3m: j.fg3m,
      // Intentos = convertidos + fallados (los fallados se cargan aparte desde la Mesa).
      fg2a: j.fg2m + j.fg2f,
      fg3a: j.fg3m + j.fg3f,
      oreb: j.oreb,
      dreb: j.dreb,
      blk: j.blk,
      faltas: Math.max(0, j.faltas + ajuste),
      faltasPersonales,
      faltasTecnicas: j.faltas_tecnicas,
      faltasAntideportivas: j.faltas_antideportivas,
      faltasDescalificantes: j.faltas_descalificantes,
      segundosJugados: minutosPorJugador.get(j.id) || 0,
    };
    return { ...jugador, descalificado: esDescalificado(jugador) };
  });
}

export async function cargarPartidoPorToken(publicToken) {
  const resultado = await pool.query('SELECT * FROM partidos WHERE public_token = $1', [publicToken]);
  return resultado.rows[0] || null;
}

export async function cargarPartidoPorId(id) {
  const resultado = await pool.query('SELECT * FROM partidos WHERE id = $1', [id]);
  return resultado.rows[0] || null;
}

// Busca un logo "de fondo" (categoria='fondo') que tenga el MISMO nombre
// que el logo normal ya asignado al equipo — así un club con dos versiones
// de su escudo (color + blanco y negro, p. ej.) no necesita elegir nada a
// mano por diseño: el emparejamiento es automático, por nombre, cada vez
// que se arma el estado del partido. `logoUrl` es la URL completa ya
// guardada en `equipos.logo_url` (la arma el frontend con urlLogo(),
// termina en `/logos/file/<filename>`) — para no necesitar saber acá la
// URL base del backend, se reusa la MISMA URL cambiándole nada más el
// nombre de archivo del final.
async function logoFondoPara(logoUrl, userId) {
  if (!logoUrl) return null;
  const filename = logoUrl.split('/').pop();
  if (!filename) return null;
  const resultado = await pool.query(
    `SELECT l2.filename FROM logos l1
     JOIN logos l2 ON l2.nombre = l1.nombre AND l2.user_id = l1.user_id AND l2.categoria = 'fondo'
     WHERE l1.filename = $1 AND l1.user_id = $2
     LIMIT 1`,
    [filename, userId]
  );
  if (resultado.rows.length === 0) return null;
  return logoUrl.replace(/[^/]+$/, resultado.rows[0].filename);
}

export async function construirEstado(partido) {
  const minutosPorJugador = await minutosJugados(partido);
  const [equipoLocal, equipoVisita] = await Promise.all([
    pool.query('SELECT id, nombre, color, logo_url, codigo, quinteto_inicial_ids, borrador, categoria, rama FROM equipos WHERE id = $1', [partido.equipo_local_id]),
    pool.query('SELECT id, nombre, color, logo_url, codigo, quinteto_inicial_ids, borrador, categoria, rama FROM equipos WHERE id = $1', [partido.equipo_visita_id]),
  ]);

  const ajustesFaltas = partido.faltas_ajuste || {};
  const [rosterLocal, rosterVisita, patrocinadores, logoFondoLocal, logoFondoVisita, porPeriodo, ultima] = await Promise.all([
    cargarRoster(partido.equipo_local_id, partido.id, minutosPorJugador, partido.convocados_local_ids, ajustesFaltas),
    cargarRoster(partido.equipo_visita_id, partido.id, minutosPorJugador, partido.convocados_visita_ids, ajustesFaltas),
    pool.query(
      'SELECT id, nombre, imagen_url, duracion_segundos FROM patrocinadores WHERE user_id = $1 AND activo = true ORDER BY orden ASC',
      [partido.user_id]
    ),
    logoFondoPara(equipoLocal.rows[0]?.logo_url, partido.user_id),
    logoFondoPara(equipoVisita.rows[0]?.logo_url, partido.user_id),
    puntosPorPeriodo(partido.id),
    ultimaJugada(partido.id),
  ]);
  const tiros = await tirosConUbicacion(partido.id);

  return {
    id: partido.id,
    // La última jugada que se puede deshacer (botón "Deshacer" de la Mesa).
    ultimaJugada: ultima,
    publicToken: partido.public_token,
    estado: partido.estado,
    periodo: partido.periodo,
    // Entero para mostrar (mm:ss trunca, como un reloj de cancha) — la
    // fracción exacta viaja en relojSegundosBase + relojReferenciaEn.
    relojSegundos: Math.floor(relojActual(partido) + 1e-6),
    // Para el conteo con décimas del último minuto en el frontend (ver
    // useRelojVivo): el entero de arranque de ESTE tramo corriendo/pausado
    // y cuándo arrancó — con eso alcanza para recalcular el tiempo exacto
    // entre un tick de 1s y el siguiente, sin mandar un tick por frame.
    relojSegundosBase: partido.reloj_segundos,
    relojReferenciaEn: partido.reloj_corriendo ? partido.reloj_referencia_en : null,
    // Hora del servidor al armar este estado: el cliente la usa para
    // corregir la diferencia con SU propio reloj antes de interpolar.
    servidorAhora: Date.now(),
    posesionSegundos: Math.floor(relojPosesionActual(partido) + 1e-6),
    posesionSegundosBase: Number(partido.posesion_segundos ?? 24),
    posesionReferenciaEn: partido.posesion_corriendo ? partido.posesion_referencia_en : null,
    posesionCorriendo: Boolean(partido.posesion_corriendo),
    relojCorriendo: partido.reloj_corriendo,
    minutosPeriodo: partido.minutos_periodo,
    minutosProrroga: partido.minutos_prorroga,
    ptsLocal: partido.pts_local,
    ptsVisita: partido.pts_visita,
    faltasLocal: partido.faltas_local,
    faltasVisita: partido.faltas_visita,
    faltasPeriodoLocal: partido.faltas_periodo_local,
    faltasPeriodoVisita: partido.faltas_periodo_visita,
    bonusLocal: partido.faltas_periodo_local >= FALTAS_BONUS,
    bonusVisita: partido.faltas_periodo_visita >= FALTAS_BONUS,
    timeoutsLocal: timeoutsDisponibles(partido, 'local'),
    timeoutsVisita: timeoutsDisponibles(partido, 'visita'),
    posesion: partido.posesion,
    quintetoLocalIds: partido.quinteto_local_ids,
    quintetoVisitaIds: partido.quinteto_visita_ids,
    sincronizacionCamara: partido.sincronizacion_camara || {},
    convocadosLocalIds: partido.convocados_local_ids,
    convocadosVisitaIds: partido.convocados_visita_ids,
    equipoLocal: { ...equipoLocal.rows[0], roster: rosterLocal, totales: totalesEquipo(rosterLocal), logoFondoUrl: logoFondoLocal },
    equipoVisita: { ...equipoVisita.rows[0], roster: rosterVisita, totales: totalesEquipo(rosterVisita), logoFondoUrl: logoFondoVisita },
    patrocinadores: patrocinadores.rows,
    // Puntos por cuarto (para el Intertanto y Estadísticas) — viaja en
    // cada estado para que cualquier capa lo tenga siempre al día, sin
    // depender de que la Mesa lo pida aparte.
    puntosPorPeriodo: porPeriodo,
    // Tiros marcados en la Cancha 2D (mapa de tiros del Resumen y del acta).
    tiros,
    // Sin las firmas (imágenes): esto viaja también a OBS. Se leen con GET /partidos/:id/acta.
    // Ya guardado en "Partidos → Guardados" (solo se guarda si el usuario lo pide).
    guardado: Boolean(partido.archivado_id),
    acta: partido.acta ? { cerrada: Boolean(partido.acta.cerrada), cerradaEn: partido.acta.cerradaEn || null } : null,
  };
}

// Ubicación de un tiro en la Cancha 2D: x/y entre 0 y 1 (x a lo ancho, y
// desde la línea de fondo hasta mitad de cancha). Cualquier otra cosa: sin ubicación.
export function ubicacionValida(u) {
  const x = Number(u?.x);
  const y = Number(u?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return null;
  return { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
}

async function tirosConUbicacion(partidoId) {
  const r = await pool.query(
    `SELECT id, tipo, equipo, jugador_id, puntos, periodo, metadata->'ubicacion' AS ubicacion
     FROM eventos_partido WHERE partido_id = $1 AND tipo IN ('PUNTO', 'TIRO_FALLADO') AND metadata ? 'ubicacion'
     ORDER BY id`,
    [partidoId]
  );
  return r.rows.map((t) => ({ id: t.id, equipo: t.equipo, jugadorId: t.jugador_id, puntos: t.puntos, periodo: t.periodo, convertido: t.tipo === 'PUNTO', x: t.ubicacion.x, y: t.ubicacion.y }));
}

// A diferencia de registrarPunto (que suma), esto FIJA el marcador a un
// valor exacto — para corregir un error de carga sin tener que deshacer
// jugada por jugada. No genera un evento de jugada (no debe anunciarse
// como una acción de juego), pero sí queda registrado en eventos_partido
// para tener rastro de auditoría.
export async function corregirPuntos(partido, { equipo, puntos }) {
  const campo = equipo === 'local' ? 'pts_local' : 'pts_visita';
  const anterior = Number(partido[campo]) || 0;
  const resultado = await pool.query(
    `UPDATE partidos SET ${campo} = $1, actualizado_en = now() WHERE id = $2 RETURNING *`,
    [puntos, partido.id]
  );
  // `puntos` guarda la DIFERENCIA aplicada: así los puntos por cuarto
  // (puntosPorPeriodo) siempre suman el marcador real, incluso cuando el
  // marcador lo maneja la cámara o se corrigió a mano.
  const evento = await pool.query(
    'INSERT INTO eventos_partido (partido_id, tipo, equipo, detalle, periodo, reloj_segundos_evento, puntos) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id',
    [partido.id, 'CORRECCION_MARCADOR', equipo, `Marcador corregido a ${puntos}`, partido.periodo, relojEvento(partido), puntos - anterior]
  );
  // Datos para "¿qué jugadora anotó?" (marcador por cámara): no es columna.
  return { ...resultado.rows[0], __correccion: { eventoId: evento.rows[0].id, equipo, delta: puntos - anterior } };
}

// Corrige a mano el total de FALTAS PERSONALES de un jugador — mismo
// espíritu que corregirPuntos (arreglar un error de carga sin deshacer
// jugada por jugada), pero acá no hay una columna base que pisar: las
// faltas se calculan siempre sumando eventos_partido (ver cargarRoster). Por
// eso se guarda como un AJUSTE en el partido (`partidos.faltas_ajuste`,
// mapa jugadorId → delta): la diferencia entre lo que se pidió dejar y lo
// que ya sale de contar los eventos reales DE ESTE PARTIDO. Antes el conteo
// no filtraba por partido (sumaba faltas de partidos anteriores del mismo
// jugador) y el ajuste se guardaba en el jugador, así que se arrastraba al
// partido siguiente.
export async function corregirFaltas(partido, { equipo, jugadorId, faltas }) {
  const jugador = await pool.query(
    'SELECT id FROM jugadores WHERE id = $1 AND equipo_id = ANY($2::int[])',
    [jugadorId, [partido.equipo_local_id, partido.equipo_visita_id]]
  );
  if (jugador.rows.length === 0) throw new Error('Jugador no encontrado');
  const crudas = await pool.query(
    `SELECT COUNT(*)::int AS cantidad FROM eventos_partido
     WHERE partido_id = $1 AND jugador_id = $2 AND tipo = 'FALTA' AND COALESCE(metadata->>'tipoFalta', 'personal') = 'personal'`,
    [partido.id, jugadorId]
  );
  const ajuste = faltas - crudas.rows[0].cantidad;
  const resultado = await pool.query(
    `UPDATE partidos SET faltas_ajuste = COALESCE(faltas_ajuste, '{}'::jsonb) || jsonb_build_object($1::text, $2::int), actualizado_en = now()
     WHERE id = $3 RETURNING *`,
    [String(jugadorId), ajuste, partido.id]
  );
  await pool.query(
    'INSERT INTO eventos_partido (partido_id, tipo, jugador_id, equipo, detalle, periodo, reloj_segundos_evento) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [partido.id, 'CORRECCION_FALTAS', jugadorId, equipo, `Faltas personales corregidas a ${faltas}`, partido.periodo, relojEvento(partido)]
  );
  return resultado.rows[0];
}

// Faltas de EQUIPO del período (distintas de las personales de arriba) —
// las que disparan el bonus (ver `bonusLocal`/`bonusVisita` en
// construirEstado, >= 5). A diferencia de las personales, acá sí hay una
// columna directa (`faltas_periodo_*`, la misma que incrementa
// registrarFalta) — no hace falta un "ajuste" por delta, se pisa tal cual,
// mismo patrón que corregirPuntos. Solo toca el contador del PERÍODO (el
// que se resetea a 0 en cada período nuevo y maneja el bonus) — el total
// acumulado del partido (faltas_local/faltas_visita, que no resetea) sigue
// sumando solo por jugada, como siempre.
export async function corregirFaltasEquipo(partido, { equipo, faltas }) {
  const campoPeriodo = equipo === 'local' ? 'faltas_periodo_local' : 'faltas_periodo_visita';
  const resultado = await pool.query(
    `UPDATE partidos SET ${campoPeriodo} = $1, actualizado_en = now() WHERE id = $2 RETURNING *`,
    [faltas, partido.id]
  );
  await pool.query(
    'INSERT INTO eventos_partido (partido_id, tipo, equipo, detalle, periodo, reloj_segundos_evento) VALUES ($1, $2, $3, $4, $5, $6)',
    [partido.id, 'CORRECCION_FALTAS_EQUIPO', equipo, `Faltas de equipo del período corregidas a ${faltas}`, partido.periodo, relojEvento(partido)]
  );
  return resultado.rows[0];
}

// `sumarMarcador: false` — el marcador lo maneja la cámara (lector del
// marcador físico): la jugada se registra igual (estadísticas del jugador)
// pero el total del equipo no se toca, para no contar dos veces.
// Suma al partido y guarda la jugada en UNA sola sentencia: si la jugada no
// se puede guardar (p. ej. la jugadora fue borrada en otra pestaña), el
// marcador tampoco cambia — antes quedaba sumado, la Mesa mostraba error y
// al reintentar se sumaba dos veces.
async function sumarYRegistrar(partidoId, setSql, setParams, evento) {
  const columnas = Object.keys(evento);
  const desde = setParams.length + 2;
  const valores = columnas.map((c, i) => `$${desde + i}${c === 'metadata' ? '::jsonb' : ''}`);
  const resultado = await pool.query(
    `WITH ev AS (INSERT INTO eventos_partido (${columnas.join(', ')}) VALUES (${valores.join(', ')}))
     UPDATE partidos SET ${setSql}, actualizado_en = now() WHERE id = $${setParams.length + 1} RETURNING *`,
    [...setParams, partidoId, ...Object.values(evento)]
  );
  return resultado.rows[0];
}

export async function registrarPunto(partido, { equipo, jugadorId, puntos, ubicacion = null }, { sumarMarcador = true } = {}) {
  const campo = equipo === 'local' ? 'pts_local' : 'pts_visita';
  return sumarYRegistrar(partido.id, `${campo} = ${campo} + $1`, [sumarMarcador ? puntos : 0], {
    partido_id: partido.id, tipo: 'PUNTO', jugador_id: jugadorId || null, equipo, puntos, periodo: partido.periodo, reloj_segundos_evento: relojEvento(partido),
    metadata: JSON.stringify({ sumado: sumarMarcador, ...(ubicacion ? { ubicacion } : {}) }),
  });
}

export async function registrarTiroLibre(partido, { equipo, jugadorId, convertidos, intentos }, { sumarMarcador = true } = {}) {
  const campo = equipo === 'local' ? 'pts_local' : 'pts_visita';
  return sumarYRegistrar(partido.id, `${campo} = ${campo} + $1`, [sumarMarcador ? convertidos : 0], {
    partido_id: partido.id, tipo: 'TIRO_LIBRE', jugador_id: jugadorId || null, equipo, puntos: convertidos,
    metadata: JSON.stringify({ convertidos, intentos, sumado: sumarMarcador }), periodo: partido.periodo, reloj_segundos_evento: relojEvento(partido),
  });
}

// Puntos anotados por cuarto/prórroga, por equipo — se arma sumando los
// eventos de puntaje (PUNTO/TIRO_LIBRE) agrupados por el período en el que
// pasaron. Solo cuenta jugadas reales: una corrección manual del marcador
// (PUNTOS_CORREGIR) no queda reflejada acá, a propósito — es un ajuste
// puntual, no una jugada de un cuarto en particular.
export async function puntosPorPeriodo(partidoId) {
  const resultado = await pool.query(
    `SELECT periodo, equipo, COALESCE(SUM(puntos), 0)::int AS puntos
     FROM eventos_partido
     WHERE partido_id = $1 AND tipo IN ('PUNTO', 'TIRO_LIBRE', 'CORRECCION_MARCADOR') AND periodo IS NOT NULL AND puntos IS NOT NULL
     GROUP BY periodo, equipo
     ORDER BY periodo ASC`,
    [partidoId]
  );
  const porPeriodo = new Map();
  for (const fila of resultado.rows) {
    if (!porPeriodo.has(fila.periodo)) porPeriodo.set(fila.periodo, { periodo: fila.periodo, local: 0, visita: 0 });
    porPeriodo.get(fila.periodo)[fila.equipo] = fila.puntos;
  }
  return Array.from(porPeriodo.values());
}

export async function registrarFalta(partido, { equipo, jugadorId, tipoFalta = 'personal' }, { sumarFaltasPeriodo = true } = {}) {
  const campo = equipo === 'local' ? 'faltas_local' : 'faltas_visita';
  const campoPeriodo = equipo === 'local' ? 'faltas_periodo_local' : 'faltas_periodo_visita';
  return sumarYRegistrar(partido.id, `${campo} = ${campo} + 1, ${campoPeriodo} = ${campoPeriodo} + $1`, [sumarFaltasPeriodo ? 1 : 0], {
    partido_id: partido.id, tipo: 'FALTA', jugador_id: jugadorId || null, equipo, metadata: JSON.stringify({ tipoFalta, sumadoPeriodo: sumarFaltasPeriodo }),
    periodo: partido.periodo, reloj_segundos_evento: relojEvento(partido),
  });
}

async function registrarEventoSimple(partido, tipo, { equipo, jugadorId }, { puntos = null, metadata = null } = {}) {
  await pool.query(
    `INSERT INTO eventos_partido (partido_id, tipo, jugador_id, equipo, periodo, reloj_segundos_evento, puntos, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::jsonb, '{}'::jsonb))`,
    [partido.id, tipo, jugadorId || null, equipo, partido.periodo, relojEvento(partido), puntos, metadata && JSON.stringify(metadata)]
  );
  return partido;
}

const TIPOS_REBOTE = ['ofensivo', 'defensivo'];
export const registrarRebote = (partido, payload) => registrarEventoSimple(partido, 'REBOTE', payload, {
  metadata: TIPOS_REBOTE.includes(payload.tipoRebote) ? { tipoRebote: payload.tipoRebote } : null,
});
export const registrarTapon = (partido, payload) => registrarEventoSimple(partido, 'TAPON', payload);
// No suma al marcador: solo cuenta como intento para el porcentaje de tiro.
export const registrarTiroFallado = (partido, payload) => registrarEventoSimple(partido, 'TIRO_FALLADO', payload, {
  puntos: payload.puntos === 3 ? 3 : 2,
  metadata: payload.ubicacion ? { ubicacion: payload.ubicacion } : null,
});
export const registrarAsistencia = (partido, payload) => registrarEventoSimple(partido, 'ASISTENCIA', payload);
export const registrarRobo = (partido, payload) => registrarEventoSimple(partido, 'ROBO', payload);
export const registrarPerdida = (partido, payload) => registrarEventoSimple(partido, 'PERDIDA', payload);

export async function registrarSustitucion(partido, { equipo, jugadorSaleId, jugadorEntraId }) {
  const campo = equipo === 'local' ? 'quinteto_local_ids' : 'quinteto_visita_ids';
  const actual = equipo === 'local' ? partido.quinteto_local_ids : partido.quinteto_visita_ids;
  const nuevo = actual.map((id) => (id === jugadorSaleId ? jugadorEntraId : id));
  const resultado = await pool.query(`UPDATE partidos SET ${campo} = $1, actualizado_en = now() WHERE id = $2 RETURNING *`, [
    nuevo,
    partido.id,
  ]);
  await pool.query(
    `INSERT INTO eventos_partido (partido_id, tipo, equipo, metadata, periodo, reloj_segundos_evento) VALUES ($1, $2, $3, $4::jsonb, $5, $6)`,
    [partido.id, 'SUSTITUCION', equipo, JSON.stringify({ jugadorSaleId, jugadorEntraId }), partido.periodo, relojEvento(partido)]
  );
  return resultado.rows[0];
}

// ── Deshacer ──
// Jugadas que la Mesa puede revertir ("Deshacer" la última, o cualquiera desde
// "Últimas acciones"). Las correcciones manuales y los cambios de reloj no.
export const DESHACIBLES = ['PUNTO', 'TIRO_LIBRE', 'FALTA', 'REBOTE', 'ASISTENCIA', 'ROBO', 'PERDIDA', 'TIMEOUT', 'TAPON', 'TIRO_FALLADO'];

async function ultimaJugada(partidoId) {
  const r = await pool.query(
    `SELECT e.id, e.tipo, e.equipo, e.puntos, e.metadata, j.nombre AS jugador_nombre, j.dorsal AS jugador_dorsal
     FROM eventos_partido e LEFT JOIN jugadores j ON j.id = e.jugador_id
     WHERE e.partido_id = $1 AND e.tipo = ANY($2) ORDER BY e.id DESC LIMIT 1`,
    [partidoId, DESHACIBLES]
  );
  const e = r.rows[0];
  return e ? { id: e.id, tipo: e.tipo, equipo: e.equipo, puntos: e.puntos, tipoFalta: e.metadata?.tipoFalta || null, jugador: e.jugador_nombre || (e.jugador_dorsal != null ? `#${e.jugador_dorsal}` : null) } : null;
}

// Revierte UNA jugada puntual por id (borra el evento y descuenta lo que
// sumó) en una sentencia. Va por id, no "la última": así se puede deshacer
// cualquiera de la lista y nunca se borra otra por error.
export async function deshacerJugada(partido, eventoId) {
  const ev = (await pool.query(
    'SELECT * FROM eventos_partido WHERE partido_id = $1 AND id = $2 AND tipo = ANY($3)',
    [partido.id, Number(eventoId) || 0, DESHACIBLES]
  )).rows[0];
  if (!ev) throw new Error('Esa jugada ya no existe (¿se deshizo desde otra pantalla?)');
  const m = ev.metadata || {};
  const local = ev.equipo === 'local';
  const sets = [];
  if ((ev.tipo === 'PUNTO' || ev.tipo === 'TIRO_LIBRE') && m.sumado !== false && ev.puntos) {
    const c = local ? 'pts_local' : 'pts_visita';
    sets.push(`${c} = GREATEST(0, ${c} - ${Number(ev.puntos)})`);
  }
  if (ev.tipo === 'FALTA') {
    const c = local ? 'faltas_local' : 'faltas_visita';
    sets.push(`${c} = GREATEST(0, ${c} - 1)`);
    const cp = local ? 'faltas_periodo_local' : 'faltas_periodo_visita';
    if (m.sumadoPeriodo !== false && Number(ev.periodo) === Number(partido.periodo)) sets.push(`${cp} = GREATEST(0, ${cp} - 1)`);
  }
  if (ev.tipo === 'TIMEOUT') {
    const c = local ? 'timeouts_local' : 'timeouts_visita';
    sets.push(`${c} = ${c} + 1`);
  }
  const resultado = await pool.query(
    `WITH borrado AS (DELETE FROM eventos_partido WHERE id = $2)
     UPDATE partidos SET ${[...sets, 'actualizado_en = now()'].join(', ')} WHERE id = $1 RETURNING *`,
    [partido.id, ev.id]
  );
  return resultado.rows[0];
}

export async function usarTimeout(partido, equipo) {
  const disponibles = timeoutsDisponibles(partido, equipo);
  if (disponibles <= 0) return partido;
  const campo = equipo === 'local' ? 'timeouts_local' : 'timeouts_visita';
  const resultado = await pool.query(
    `UPDATE partidos SET ${campo} = $2, actualizado_en = now() WHERE id = $1 RETURNING *`,
    [partido.id, disponibles - 1]
  );
  await pool.query(
    'INSERT INTO eventos_partido (partido_id, tipo, equipo, detalle, periodo, reloj_segundos_evento) VALUES ($1, $2, $3, $4, $5, $6)',
    [partido.id, 'TIMEOUT', equipo, `Timeout ${equipo}`, partido.periodo, relojEvento(partido)]
  );
  return resultado.rows[0];
}

export async function alternarPosesion(partido) {
  const nueva = partido.posesion === 'local' ? 'visita' : 'local';
  const resultado = await pool.query(`UPDATE partidos SET posesion = $1, actualizado_en = now() WHERE id = $2 RETURNING *`, [
    nueva,
    partido.id,
  ]);
  return resultado.rows[0];
}

// `segundosExactos` (opcional): arrancar DESDE un valor puntual en la misma
// operación — lo usa el lector por cámara, que ya sabe cuánto marca el
// reloj físico en el instante en que lo vio arrancar (evita arrancar desde
// un valor viejo y quedar 1–2 s corrido).
export async function iniciarReloj(partido, segundosExactos = null) {
  const base = Number.isFinite(segundosExactos) ? Math.max(0, Math.min(5999, segundosExactos)) : Number(partido.reloj_segundos) || 0;
  // El reloj de posesión arranca junto con el de juego (si le queda tiempo).
  const posesion = relojPosesionActual(partido);
  const resultado = await pool.query(
    `UPDATE partidos SET reloj_corriendo = true, reloj_segundos = $2, reloj_referencia_en = $3,
       posesion_segundos = $4, posesion_corriendo = $5, posesion_referencia_en = $3, actualizado_en = now()
     WHERE id = $1 RETURNING *`,
    [partido.id, base, ahoraParaDb(), posesion, posesion > 0]
  );
  return resultado.rows[0];
}

// Reinicia (24 / 14) o fija el reloj de posesión. Si el juego está
// corriendo, sigue corriendo desde el valor nuevo.
export async function fijarPosesion(partido, segundos) {
  const valor = Math.max(0, Math.min(24, Number(segundos)));
  const resultado = await pool.query(
    `UPDATE partidos SET posesion_segundos = $2, posesion_corriendo = $3, posesion_referencia_en = $4, actualizado_en = now() WHERE id = $1 RETURNING *`,
    [partido.id, valor, Boolean(partido.reloj_corriendo) && valor > 0, partido.reloj_corriendo ? ahoraParaDb() : null]
  );
  return resultado.rows[0];
}

export async function detenerPosesionEnCero(partido) {
  const resultado = await pool.query(
    `UPDATE partidos SET posesion_segundos = 0, posesion_corriendo = false, posesion_referencia_en = NULL, actualizado_en = now() WHERE id = $1 RETURNING *`,
    [partido.id]
  );
  return resultado.rows[0];
}

export async function pausarReloj(partido, segundosExactos = null) {
  const restante = Number.isFinite(segundosExactos) ? Math.max(0, Math.min(5999, segundosExactos)) : relojActual(partido);
  const resultado = await pool.query(
    `UPDATE partidos SET reloj_corriendo = false, reloj_segundos = $1, reloj_referencia_en = NULL,
       posesion_segundos = $3, posesion_corriendo = false, posesion_referencia_en = NULL, actualizado_en = now()
     WHERE id = $2 RETURNING *`,
    [restante, partido.id, relojPosesionActual(partido)]
  );
  return resultado.rows[0];
}

// Escribe un valor de reloj YA CALCULADO (no un delta) — compartido entre
// ajustarReloj (actual + delta) y fijarReloj (un valor absoluto tipeado a
// mano en la Mesa). Si el reloj está corriendo, reloj_referencia_en se
// reinicia a "ahora" con el nuevo valor como base, para que la cuenta
// regresiva siga desde ahí sin saltos; si está pausado, solo se guarda el
// número — el mismo criterio que ya tenía ajustarReloj.
async function escribirReloj(partido, nuevoValor) {
  if (partido.reloj_corriendo) {
    const resultado = await pool.query(
      `UPDATE partidos SET reloj_segundos = $1, reloj_referencia_en = $3, actualizado_en = now() WHERE id = $2 RETURNING *`,
      [nuevoValor, partido.id, ahoraParaDb()]
    );
    return resultado.rows[0];
  }
  const resultado = await pool.query(
    `UPDATE partidos SET reloj_segundos = $1, actualizado_en = now() WHERE id = $2 RETURNING *`,
    [nuevoValor, partido.id]
  );
  return resultado.rows[0];
}

// A diferencia de escribirReloj/fijarReloj (que reciben un valor YA
// calculado), acá el cálculo del "actual" pasa a la propia sentencia SQL en
// vez de leerse del objeto `partido` en JS: dos RELOJ_AJUSTAR seguidos y
// rápidos (arrastrar la rueda, girar la rueda del mouse varias muescas
// seguidas) llegan como dos eventos de socket separados, cada uno con su
// propio `SELECT` de entrada — si el segundo arranca antes de que el
// primero termine de escribir, los dos leen el mismo valor de partida y el
// ajuste de uno se pierde. Con el delta aplicado en una sola sentencia
// UPDATE, Postgres serializa los dos con el lock de fila de siempre: el
// segundo espera a que el primero confirme y sigue desde ahí, así que
// ningún ajuste se pierde sea cual sea la velocidad a la que lleguen. La
// fórmula del "tiempo restante ya corrido" replica relojActual() de arriba,
// pero contra el valor que la fila tiene EN ESE MOMENTO en la base, no una
// copia vieja en memoria.
export async function ajustarReloj(partido, deltaSegundos) {
  const resultado = await pool.query(
    `UPDATE partidos
     SET reloj_segundos = GREATEST(0,
           (CASE WHEN reloj_corriendo AND reloj_referencia_en IS NOT NULL
             THEN reloj_segundos - EXTRACT(EPOCH FROM ($3::timestamptz - reloj_referencia_en))
             ELSE reloj_segundos
           END) + $1::int
         ),
         reloj_referencia_en = CASE WHEN reloj_corriendo THEN $3::timestamptz ELSE reloj_referencia_en END,
         actualizado_en = now()
     WHERE id = $2
     RETURNING *`,
    [Math.trunc(deltaSegundos), partido.id, ahoraParaDb()]
  );
  return resultado.rows[0];
}

// Fija el reloj a un tiempo EXACTO elegido a mano (minutos:segundos
// tipeados en la Mesa) — a diferencia de ajustarReloj (que suma/resta
// desde lo que ya había), acá no importa cuánto quedaba antes. El tope de
// 5999s (~99:59) es solo defensivo, para que un typo no deje el reloj en
// un valor absurdo.
export async function fijarReloj(partido, totalSegundos) {
  const nuevo = Math.max(0, Math.min(5999, Number(totalSegundos)));
  return escribirReloj(partido, nuevo);
}

// Elegir el cuarto/prórroga que se está jugando desde una lista — arranca
// el reloj del período con los minutos completos y aplica FIBA: tiempos
// muertos por mitad (2 / 3) o por prórroga (1), y las faltas de equipo se
// reinician cada cuarto, salvo en prórroga (cuentan como del 4º cuarto). Minutos por período/prórroga son una regla del
// partido, sembrada al crearlo desde el diseño elegido (ver POST /partidos).
export async function fijarPeriodo(partido, periodoElegido) {
  const nuevoPeriodo = Math.max(1, Math.min(20, Number(periodoElegido) || 1));
  const minutosPeriodo = Number(partido.minutos_periodo) || 10;
  const minutosProrroga = Number(partido.minutos_prorroga) || 5;
  const relojInicial = (nuevoPeriodo > 4 ? minutosProrroga : minutosPeriodo) * 60;
  const anterior = Number(partido.periodo) || 1;
  const mismaMitad = tramoDeTimeouts(anterior) === tramoDeTimeouts(nuevoPeriodo);
  const tlLocal = mismaMitad ? partido.timeouts_local : timeoutsIniciales(nuevoPeriodo);
  const tlVisita = mismaMitad ? partido.timeouts_visita : timeoutsIniciales(nuevoPeriodo);
  const sigueCuarto4 = nuevoPeriodo >= 5 && anterior >= 4;
  const flLocal = sigueCuarto4 ? partido.faltas_periodo_local : 0;
  const flVisita = sigueCuarto4 ? partido.faltas_periodo_visita : 0;
  const resultado = await pool.query(
    `UPDATE partidos SET periodo = $1, reloj_segundos = $2, reloj_corriendo = false, reloj_referencia_en = NULL,
       timeouts_local = $4, timeouts_visita = $5, faltas_periodo_local = $6, faltas_periodo_visita = $7,
       posesion_segundos = 24, posesion_corriendo = false, posesion_referencia_en = NULL, actualizado_en = now()
     WHERE id = $3 RETURNING *`,
    [nuevoPeriodo, relojInicial, partido.id, tlLocal, tlVisita, flLocal, flVisita]
  );
  await pool.query('INSERT INTO eventos_partido (partido_id, tipo, detalle, periodo) VALUES ($1, $2, $3, $4)', [
    partido.id,
    'PERIODO',
    `Pasa al período ${nuevoPeriodo}`,
    nuevoPeriodo,
  ]);
  return resultado.rows[0];
}

// Reinicia el reloj a los minutos completos del período ACTUAL (sin cambiar
// de período) — para corregir un reloj que se desajustó, distinto de
// RELOJ_AJUSTAR (que suma/resta de a un minuto). Queda pausado al reiniciar,
// para que el arranque real lo dispare el botón "Iniciar" a propósito.
export async function reiniciarReloj(partido) {
  const minutosPeriodo = Number(partido.minutos_periodo) || 10;
  const minutosProrroga = Number(partido.minutos_prorroga) || 5;
  const relojInicial = (partido.periodo > 4 ? minutosProrroga : minutosPeriodo) * 60;
  const resultado = await pool.query(
    `UPDATE partidos SET reloj_segundos = $1, reloj_corriendo = false, reloj_referencia_en = NULL,
       posesion_segundos = 24, posesion_corriendo = false, posesion_referencia_en = NULL, actualizado_en = now() WHERE id = $2 RETURNING *`,
    [relojInicial, partido.id]
  );
  return resultado.rows[0];
}

// A diferencia de SUSTITUCION (un jugador puntual sale, otro entra), esto
// cubre el "✎ Editar quinteto" de la Mesa (elegir/reelegir el cinco titular,
// o cambiar varios de una) — antes NO dejaba ningún rastro en
// eventos_partido, así que ese tiempo en cancha quedaba invisible para
// "minutos jugados". Se compara el quinteto NUEVO contra el que traía
// `partido` (el de antes de este cambio) para saber quién entró/salió, y se
// guarda con el reloj de juego de ese instante.
export async function actualizarQuintetos(partido, { quintetoLocalIds, quintetoVisitaIds }) {
  const resultado = await pool.query(
    `UPDATE partidos SET quinteto_local_ids = $1, quinteto_visita_ids = $2, actualizado_en = now() WHERE id = $3 RETURNING *`,
    [quintetoLocalIds, quintetoVisitaIds, partido.id]
  );

  const reloj = relojEvento(partido); // la columna es entera: con décimas fallaba el cambio de quinteto
  const registrarDiff = async (equipo, anteriores, nuevos) => {
    const salieron = anteriores.filter((id) => !nuevos.includes(id));
    const entraron = nuevos.filter((id) => !anteriores.includes(id));
    if (salieron.length === 0 && entraron.length === 0) return;
    await pool.query(
      `INSERT INTO eventos_partido (partido_id, tipo, equipo, periodo, reloj_segundos_evento, metadata) VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [partido.id, 'QUINTETO_ACTUALIZAR', equipo, partido.periodo, reloj, JSON.stringify({ entraron, salieron })]
    );
  };
  await registrarDiff('local', partido.quinteto_local_ids, quintetoLocalIds);
  await registrarDiff('visita', partido.quinteto_visita_ids, quintetoVisitaIds);

  return resultado.rows[0];
}

// Convocados: quiénes del plantel guardado del equipo juegan ESTE partido —
// no toca el plantel (jugadores.equipo_id sigue igual), solo filtra el
// roster que se usa para anotar jugadas/elegir quinteto (ver cargarRoster).
// Array vacío = sin convocatoria armada, juega el plantel completo (el
// comportamiento de siempre) — es la opción "dejar a todos" que pide el
// usuario, no un caso especial aparte.
export async function actualizarConvocados(partido, { equipo, ids }) {
  const columna = equipo === 'local' ? 'convocados_local_ids' : 'convocados_visita_ids';
  const resultado = await pool.query(
    `UPDATE partidos SET ${columna} = $1, actualizado_en = now() WHERE id = $2 RETURNING *`,
    [ids, partido.id]
  );
  return resultado.rows[0];
}

// Minutos jugados EN CANCHA por jugador — se arma leyendo cuándo entró y
// cuándo salió cada uno (SUSTITUCION + QUINTETO_ACTUALIZAR, las dos únicas
// fuentes de "cambios de quinteto") y sumando el tiempo de RELOJ DE JUEGO
// (no tiempo real: si el reloj está pausado, ese rato no suma) entre cada
// entrada y su salida correspondiente. Si un tramo cruza un cambio de
// período, se parte en el resto del período de entrada + los períodos
// completos de por medio + lo ya jugado del período de salida — así un
// jugador que sigue en cancha de un cuarto al otro sin sustituciones no
// pierde ese tiempo. Quien sigue en cancha sin una salida registrada
// todavía (está jugando ahora mismo) cierra su tramo con el reloj actual.
export async function minutosJugados(partido) {
  const resultado = await pool.query(
    `SELECT tipo, periodo, reloj_segundos_evento, metadata, creado_en, id
     FROM eventos_partido
     WHERE partido_id = $1 AND tipo IN ('SUSTITUCION', 'QUINTETO_ACTUALIZAR') AND reloj_segundos_evento IS NOT NULL
     ORDER BY creado_en ASC, id ASC`,
    [partido.id]
  );

  const duracionPeriodo = (periodo) =>
    (periodo > 4 ? Number(partido.minutos_prorroga) || 5 : Number(partido.minutos_periodo) || 10) * 60;

  const totales = new Map();
  const sumar = (jugadorId, desde, hasta) => {
    if (!jugadorId) return;
    let segundos;
    if (desde.periodo === hasta.periodo) {
      segundos = Math.max(0, desde.reloj - hasta.reloj);
    } else {
      segundos = Math.max(0, desde.reloj);
      for (let p = desde.periodo + 1; p < hasta.periodo; p++) segundos += duracionPeriodo(p);
      segundos += Math.max(0, duracionPeriodo(hasta.periodo) - hasta.reloj);
    }
    totales.set(jugadorId, (totales.get(jugadorId) || 0) + segundos);
  };

  const abiertos = new Map();
  const entra = (jugadorId, periodo, reloj) => { if (jugadorId) abiertos.set(jugadorId, { periodo, reloj }); };
  const sale = (jugadorId, periodo, reloj) => {
    if (!jugadorId) return;
    const desde = abiertos.get(jugadorId);
    abiertos.delete(jugadorId);
    if (desde) sumar(jugadorId, desde, { periodo, reloj });
  };

  for (const fila of resultado.rows) {
    const periodo = fila.periodo ?? 1;
    const reloj = fila.reloj_segundos_evento;
    if (fila.tipo === 'SUSTITUCION') {
      const { jugadorSaleId, jugadorEntraId } = fila.metadata || {};
      sale(jugadorSaleId, periodo, reloj);
      entra(jugadorEntraId, periodo, reloj);
    } else {
      const { entraron = [], salieron = [] } = fila.metadata || {};
      for (const id of salieron) sale(id, periodo, reloj);
      for (const id of entraron) entra(id, periodo, reloj);
    }
  }

  const ahora = { periodo: partido.periodo, reloj: relojActual(partido) };
  for (const [jugadorId, desde] of abiertos.entries()) sumar(jugadorId, desde, ahora);

  return totales;
}

// Vuelve el partido a su estado inicial de juego (marcador, faltas, reloj,
// período, quintetos, estadísticas por jugador) SIN tocar su id ni su
// public_token — es el mecanismo para "empezar de nuevo" sobre el mismo
// diseño con el mismo enlace ya cargado en OBS, en vez de crear un partido
// (y por lo tanto un enlace) distinto cada vez que se quiere jugar otro juego.
// Guarda una foto fija del partido (marcador final + estadísticas completas
// de cada jugador, mismo formato que arma construirEstado) antes de que se
// pierda de verdad — hoy el único momento en que eso pasa es reiniciarPartido
// (ver abajo), que borra eventos_partido para dejar el mismo enlace de OBS
// listo para el próximo partido. Sin esto, "Reiniciar Partido" tiraba
// las estadísticas completas del partido anterior sin ninguna forma de
// volver a verlas. Si no hubo ninguna jugada todavía (partido recién creado,
// nunca arrancó), no archiva nada — no tiene sentido guardar un 0-0 vacío.
export async function archivarPartido(partido) {
  const tieneEventos = await pool.query('SELECT 1 FROM eventos_partido WHERE partido_id = $1 LIMIT 1', [partido.id]);
  if (tieneEventos.rows.length === 0) return null;

  const estado = await construirEstado(partido);
  const resumen = { ...estado, puntosPorPeriodo: await puntosPorPeriodo(partido.id) };
  // Categoría/rama de cada equipo AL MOMENTO de archivar — consulta aparte
  // (no se mete en construirEstado, que corre en cada broadcast en vivo y
  // no necesita este dato) para poder agrupar partidos en "temporadas" por
  // categoría más adelante (ver routes/temporadas.js), sobreviviendo a que
  // el equipo se edite o se borre después.
  const categorias = await pool.query('SELECT id, categoria, rama FROM equipos WHERE id = ANY($1::int[])', [[partido.equipo_local_id, partido.equipo_visita_id]]);
  const categoriaDe = (equipoId) => categorias.rows.find((e) => e.id === equipoId) || {};
  const catLocal = categoriaDe(partido.equipo_local_id);
  const catVisita = categoriaDe(partido.equipo_visita_id);
  const valores = [
      partido.user_id, partido.id,
      estado.equipoLocal.nombre, estado.equipoVisita.nombre,
      estado.equipoLocal.color, estado.equipoVisita.color,
      estado.equipoLocal.logo_url, estado.equipoVisita.logo_url,
      estado.ptsLocal, estado.ptsVisita,
      JSON.stringify(resumen),
      catLocal.categoria || null, catLocal.rama || null,
      catVisita.categoria || null, catVisita.rama || null,
    ];
  // Guardarlo de nuevo (p. ej. después de corregir algo) pisa la misma foto en vez de duplicarla.
  if (partido.archivado_id) {
    const pisado = await pool.query(
      `UPDATE partidos_archivados SET equipo_local_nombre = $3, equipo_visita_nombre = $4, equipo_local_color = $5, equipo_visita_color = $6,
         equipo_local_logo_url = $7, equipo_visita_logo_url = $8, pts_local = $9, pts_visita = $10, resumen = $11::jsonb,
         equipo_local_categoria = $12, equipo_local_rama = $13, equipo_visita_categoria = $14, equipo_visita_rama = $15
       WHERE id = $16 AND user_id = $1 AND partido_id = $2 RETURNING *`,
      [...valores, partido.archivado_id]
    );
    if (pisado.rows[0]) return pisado.rows[0];
  }
  const resultado = await pool.query(
    `INSERT INTO partidos_archivados
       (user_id, partido_id, equipo_local_nombre, equipo_visita_nombre, equipo_local_color, equipo_visita_color, equipo_local_logo_url, equipo_visita_logo_url, pts_local, pts_visita, resumen,
        equipo_local_categoria, equipo_local_rama, equipo_visita_categoria, equipo_visita_rama)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14, $15) RETURNING *`,
    valores
  );
  await pool.query('UPDATE partidos SET archivado_id = $1 WHERE id = $2', [resultado.rows[0].id, partido.id]);
  return resultado.rows[0];
}

// `cambios` (opcional): además del reinicio de siempre (marcador/faltas/
// reloj/período/quintetos a cero), permite pisar equipos y quintetos — lo
// usa POST /partidos cuando "Juego en vivo" se reabre con un RIVAL
// distinto al que ya tenía el partido activo del diseño. Sin `cambios`
// (el botón "↺ Reiniciar Partido" de la Mesa) cada lado queda con un equipo
// vacío (ver equipoVacio), sin borrar el plantel de ningún equipo guardado.
export async function reiniciarPartido(partido, cambios = {}, io = null) {
  const cambiaEquipos = cambios.equipoLocalId || cambios.equipoVisitaId;
  // Sin `cambios` (botón "↺ Reiniciar Partido"): la nómina queda vacía apuntando
  // cada lado a un equipo vacío — antes se BORRABAN los jugadores del equipo
  // guardado que estaba jugando, y se perdía su plantel en "Equipos".
  const equipoLocalId = cambios.equipoLocalId ? Number(cambios.equipoLocalId)
    : cambiaEquipos ? partido.equipo_local_id : await equipoVacio(partido.user_id, 'local', partido.equipo_visita_id, partido.id);
  const equipoVisitaId = cambios.equipoVisitaId ? Number(cambios.equipoVisitaId)
    : cambiaEquipos ? partido.equipo_visita_id : await equipoVacio(partido.user_id, 'visita', equipoLocalId, partido.id);
  if (cambiaEquipos) {
    // Evita que un payload manipulado (viaja por socket, no por el REST ya
    // validado de POST /partidos) le pegue a este partido un equipo de OTRO
    // usuario — el token solo autoriza a controlar ESTE partido, no dice
    // nada sobre a quién pertenecen los equipos que se le quieran asignar.
    const propios = await pool.query('SELECT id FROM equipos WHERE id = ANY($1::int[]) AND user_id = $2', [[equipoLocalId, equipoVisitaId], partido.user_id]);
    if (propios.rows.length !== 2) throw new Error('Alguno de los equipos no existe');
  }
  // Ya no se archiva solo: el partido se guarda únicamente si el usuario lo pidió (Mesa → Finalizar/Reiniciar).
  const minutosPeriodo = Number(cambios.minutosPeriodo) || Number(partido.minutos_periodo) || 10;
  const minutosProrroga = Number(cambios.minutosProrroga) || Number(partido.minutos_prorroga) || 5;
  const quintetoLocalIds = cambios.quintetoLocalIds || [];
  const quintetoVisitaIds = cambios.quintetoVisitaIds || [];
  const relojInicial = minutosPeriodo * 60;
  // `convocados_local_ids`/`convocados_visita_ids` SIEMPRE vuelven a quedar
  // vacíos acá — antes quedaban con los ids viejos (de antes de reiniciar)
  // colgando: como esos jugadores ya no existen más en la nómina (recién
  // borrada más abajo) o pertenecen a un equipo que ya no es el mismo, el
  // badge "Convocados (N)" quedaba mostrando un número fantasma sin sentido.
  const resultado = await pool.query(
    `UPDATE partidos SET
       equipo_local_id = $1, equipo_visita_id = $2, quinteto_local_ids = $3, quinteto_visita_ids = $4,
       minutos_periodo = $5, minutos_prorroga = $6,
       estado = 'en_curso', periodo = 1, reloj_segundos = $7, reloj_corriendo = false, reloj_referencia_en = NULL,
       pts_local = 0, pts_visita = 0, faltas_local = 0, faltas_visita = 0,
       faltas_periodo_local = 0, faltas_periodo_visita = 0,
       timeouts_local = 2, timeouts_visita = 2, posesion = NULL,
       posesion_segundos = 24, posesion_corriendo = false, posesion_referencia_en = NULL,
       convocados_local_ids = '{}', convocados_visita_ids = '{}',
       faltas_ajuste = '{}'::jsonb, acta = NULL, archivado_id = NULL,
       actualizado_en = now()
     WHERE id = $8 RETURNING *`,
    [equipoLocalId, equipoVisitaId, quintetoLocalIds, quintetoVisitaIds, minutosPeriodo, minutosProrroga, relojInicial, partido.id]
  );
  await pool.query('DELETE FROM eventos_partido WHERE partido_id = $1', [partido.id]);
  // Los "solo este partido" eran del juego anterior: si no, reaparecen en la nómina rápida reusada.
  await pool.query('DELETE FROM jugadores WHERE partido_id = $1 AND temporal', [partido.id]);
  for (const viejo of [partido.equipo_local_id, partido.equipo_visita_id]) await borrarBorradorSuelto(viejo);

  return resultado.rows[0];
}

// Equipo "Local"/"Visita" en borrador y sin plantel guardado, para dejar un
// lado de la Mesa sin nómina sin borrar a nadie. Se reusa solo si ningún OTRO
// partido lo usa: si no, lo que se cargue a mano en uno aparecería en el otro.
export async function equipoVacio(userId, lado, excluirId, partidoId) {
  const nombre = lado === 'local' ? 'Local' : 'Visita';
  const existente = await pool.query(
    `SELECT e.id FROM equipos e
     WHERE e.user_id = $1 AND e.nombre = $2 AND e.borrador AND e.id IS DISTINCT FROM $3
       AND NOT EXISTS (SELECT 1 FROM jugadores j WHERE j.equipo_id = e.id AND j.temporal = false)
       AND NOT EXISTS (SELECT 1 FROM partidos p WHERE p.id IS DISTINCT FROM $4 AND (p.equipo_local_id = e.id OR p.equipo_visita_id = e.id))
     ORDER BY e.id LIMIT 1`,
    [userId, nombre, excluirId, partidoId]
  );
  if (existente.rows[0]) return existente.rows[0].id;
  const nuevo = await pool.query(
    'INSERT INTO equipos (user_id, nombre, color, borrador) VALUES ($1, $2, $3, true) RETURNING id',
    [userId, nombre, lado === 'local' ? '#ff3b30' : '#0a84ff']
  );
  return nuevo.rows[0].id;
}

// Mesa → "+ Nómina": el lado pasa a jugar con un equipo guardado (su nómina
// tal cual, sin copiar) o, con equipoId null, con uno vacío. Nunca borra ni
// modifica el plantel de ningún equipo guardado.
export async function elegirEquipoDeLado(partido, { equipo, equipoId }) {
  const local = equipo === 'local';
  const otroId = local ? partido.equipo_visita_id : partido.equipo_local_id;
  let nuevoId;
  let quinteto = [];
  if (equipoId) {
    const propio = await pool.query('SELECT id, quinteto_inicial_ids FROM equipos WHERE id = $1 AND user_id = $2', [equipoId, partido.user_id]);
    if (!propio.rows[0]) throw new Error('Ese equipo no existe');
    if (propio.rows[0].id === otroId) throw new Error('Ese equipo ya está jugando del otro lado');
    nuevoId = propio.rows[0].id;
    quinteto = await quintetoInicialValido(nuevoId, propio.rows[0].quinteto_inicial_ids);
  } else {
    nuevoId = await equipoVacio(partido.user_id, equipo, otroId, partido.id);
  }
  const lado = local ? 'local' : 'visita';
  const resultado = await pool.query(
    `UPDATE partidos SET equipo_${lado}_id = $1, quinteto_${lado}_ids = $3, convocados_${lado}_ids = '{}', actualizado_en = now()
     WHERE id = $2 RETURNING *`,
    [nuevoId, partido.id, quinteto]
  );
  await borrarBorradorSuelto(local ? partido.equipo_local_id : partido.equipo_visita_id);
  return resultado.rows[0];
}

// Una nómina rápida (borrador, nunca guardada) que ya no usa ningún partido se borra, para
// no juntar equipos fantasma. Se respeta si alguno de sus jugadores tiene jugadas anotadas.
export async function borrarBorradorSuelto(equipoId) {
  await pool.query(
    `DELETE FROM equipos e WHERE e.id = $1 AND e.borrador
       AND NOT EXISTS (SELECT 1 FROM partidos p WHERE p.equipo_local_id = e.id OR p.equipo_visita_id = e.id)
       AND NOT EXISTS (SELECT 1 FROM jugadores j JOIN eventos_partido ev ON ev.jugador_id = j.id WHERE j.equipo_id = e.id)`,
    [equipoId]
  );
}

// Solo los del quinteto guardado que siguen en el plantel (alguno pudo borrarse).
async function quintetoInicialValido(equipoId, ids = []) {
  if (!ids?.length) return [];
  const r = await pool.query('SELECT id FROM jugadores WHERE equipo_id = $1 AND temporal = false AND id = ANY($2::int[])', [equipoId, ids]);
  const vigentes = new Set(r.rows.map((j) => j.id));
  return ids.filter((id) => vigentes.has(id)).slice(0, 5);
}

// Mesa → "Editar quinteto": guardar el quinteto en cancha como inicial del
// equipo, o volver a ponerlo. Solo guarda jugadores del plantel (no los "solo
// este partido").
export async function quintetoInicial(partido, { equipo, accion }) {
  const local = equipo === 'local';
  const equipoId = local ? partido.equipo_local_id : partido.equipo_visita_id;
  const lado = local ? 'local' : 'visita';
  if (accion === 'guardar') {
    const ids = await quintetoInicialValido(equipoId, local ? partido.quinteto_local_ids : partido.quinteto_visita_ids);
    await pool.query('UPDATE equipos SET quinteto_inicial_ids = $1 WHERE id = $2 AND user_id = $3', [ids, equipoId, partido.user_id]);
    return partido;
  }
  const guardado = (await pool.query('SELECT quinteto_inicial_ids FROM equipos WHERE id = $1', [equipoId])).rows[0]?.quinteto_inicial_ids;
  const ids = await quintetoInicialValido(equipoId, guardado);
  if (!ids.length) throw new Error('Este equipo no tiene quinteto inicial guardado');
  const resultado = await pool.query(`UPDATE partidos SET quinteto_${lado}_ids = $1, actualizado_en = now() WHERE id = $2 RETURNING *`, [ids, partido.id]);
  return resultado.rows[0];
}

const CAMPOS_SINCRONIZACION = ['activo', 'reloj', 'puntos', 'periodo', 'faltas', 'preguntar'];
export async function actualizarSincronizacionCamara(partido, config = {}) {
  const limpio = {};
  for (const campo of CAMPOS_SINCRONIZACION) limpio[campo] = Boolean(config[campo]);
  const resultado = await pool.query(
    'UPDATE partidos SET sincronizacion_camara = $1::jsonb, actualizado_en = now() WHERE id = $2 RETURNING *',
    [JSON.stringify(limpio), partido.id]
  );
  return resultado.rows[0];
}

// "¿Qué jugadora anotó?": convierte un ajuste de marcador hecho por la
// cámara (CORRECCION_MARCADOR de +1/+2/+3) en la jugada de esa jugadora —
// los puntos NO se suman de nuevo (ya están en el marcador): el mismo evento
// pasa a ser un PUNTO (o un TIRO_LIBRE si fue +1), así cuenta una sola vez
// en el cuarto y queda en las estadísticas de la jugadora.
export async function asignarAnotacion(partido, { eventoId, jugadorId }) {
  const evento = await pool.query(
    `SELECT id, equipo, puntos FROM eventos_partido WHERE id = $1 AND partido_id = $2 AND tipo = 'CORRECCION_MARCADOR' AND jugador_id IS NULL`,
    [eventoId, partido.id]
  );
  const e = evento.rows[0];
  if (!e || !(e.puntos >= 1 && e.puntos <= 3)) throw new Error('Esa anotación ya no se puede asignar');
  const equipoId = e.equipo === 'local' ? partido.equipo_local_id : partido.equipo_visita_id;
  const jugador = await pool.query('SELECT id FROM jugadores WHERE id = $1 AND equipo_id = $2', [jugadorId, equipoId]);
  if (!jugador.rows.length) throw new Error('La jugadora no es de ese equipo');
  const esLibre = e.puntos === 1;
  await pool.query(
    `UPDATE eventos_partido SET tipo = $2, jugador_id = $3, metadata = $4::jsonb, detalle = NULL WHERE id = $1`,
    [e.id, esLibre ? 'TIRO_LIBRE' : 'PUNTO', jugadorId, JSON.stringify(esLibre ? { convertidos: 1, intentos: 1, origen: 'camara' } : { origen: 'camara' })]
  );
  return { equipo: e.equipo, puntos: e.puntos, esLibre };
}

// Acta oficial: firmas (nombre + imagen PNG en data URL) e informe arbitral.
// El árbitro es obligatorio; capitanes y planillero, opcionales.
export const FIRMANTES_ACTA = ['arbitro', 'capitanLocal', 'capitanVisita', 'planillero'];
const MAX_FIRMA = 150000;
export function validarActa({ firmas = {}, observaciones = '' } = {}) {
  const limpias = {};
  for (const clave of FIRMANTES_ACTA) {
    const f = firmas[clave];
    if (!f) continue;
    const nombre = String(f.nombre || '').trim().slice(0, 80);
    const firma = typeof f.firma === 'string' && f.firma.startsWith('data:image/png;base64,') && f.firma.length <= MAX_FIRMA ? f.firma : null;
    if (nombre || firma) limpias[clave] = { nombre, firma };
  }
  if (!limpias.arbitro?.nombre || !limpias.arbitro?.firma) throw new Error('Falta el nombre y la firma del árbitro');
  return { firmas: limpias, observaciones: String(observaciones || '').slice(0, 2000) };
}

export async function cerrarActa(partido, datos) {
  const { firmas, observaciones } = validarActa(datos);
  const acta = { cerrada: true, cerradaEn: new Date().toISOString(), firmas, observaciones };
  const r = await pool.query('UPDATE partidos SET acta = $1::jsonb, actualizado_en = now() WHERE id = $2 RETURNING *', [JSON.stringify(acta), partido.id]);
  await pool.query(
    'INSERT INTO eventos_partido (partido_id, tipo, detalle, periodo, reloj_segundos_evento) VALUES ($1, $2, $3, $4, $5)',
    [partido.id, 'ACTA_CIERRE', `Acta cerrada y firmada por ${firmas.arbitro.nombre}`, partido.periodo, relojEvento(partido)]
  );
  return r.rows[0];
}

// Reabre la planilla para corregir: las firmas se descartan (firmaron otra
// versión) y el desbloqueo queda registrado.
export async function desbloquearActa(partido) {
  if (!partido.acta?.cerrada) return partido;
  const r = await pool.query('UPDATE partidos SET acta = NULL, actualizado_en = now() WHERE id = $1 RETURNING *', [partido.id]);
  await pool.query(
    'INSERT INTO eventos_partido (partido_id, tipo, detalle, periodo, reloj_segundos_evento) VALUES ($1, $2, $3, $4, $5)',
    [partido.id, 'ACTA_DESBLOQUEO', `Planilla desbloqueada (acta firmada el ${partido.acta.cerradaEn})`, partido.periodo, relojEvento(partido)]
  );
  return r.rows[0];
}

export async function cambiarEstadoPartido(partido, estado) {
  const resultado = await pool.query(`UPDATE partidos SET estado = $1, actualizado_en = now() WHERE id = $2 RETURNING *`, [
    estado,
    partido.id,
  ]);
  return resultado.rows[0];
}

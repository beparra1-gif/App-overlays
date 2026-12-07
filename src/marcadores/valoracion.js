// Métricas avanzadas por jugador, calculadas sobre el roster que ya arma el
// backend (construirEstado). Se usan en la tabla de estadísticas, el resumen
// de la Mesa y el acta.

const n = (v) => Number(v) || 0;
const intentos = (m, a) => (a == null ? n(m) : n(a));

// Valoración FIBA (EFF): PTS + REB + AST + ROB + TAP − tiros de campo fallados
// − libres fallados − pérdidas.
export function valoracion(j) {
  const fgm = n(j.fg2m) + n(j.fg3m);
  const fga = intentos(j.fg2m, j.fg2a) + intentos(j.fg3m, j.fg3a);
  return n(j.pts) + n(j.reb) + n(j.ast) + n(j.stl) + n(j.blk) - (fga - fgm) - (n(j.fta) - n(j.ftm)) - n(j.to);
}

// Valoración por minuto jugado (null sin minutos registrados).
export function valoracionPorMinuto(j) {
  const min = n(j.segundosJugados) / 60;
  return min >= 1 ? valoracion(j) / min : null;
}

// Porcentaje de tiro real: PTS / (2 × (TC intentados + 0,44 × TL intentados)).
// null si no tiró nunca.
export function tiroReal(j) {
  const fga = intentos(j.fg2m, j.fg2a) + intentos(j.fg3m, j.fg3a);
  const base = 2 * (fga + 0.44 * n(j.fta));
  return base > 0 ? (n(j.pts) / base) * 100 : null;
}

// Quinteto ideal: los 5 de mayor valoración entre los dos equipos (desempata
// por puntos). Solo cuentan quienes hicieron algo; el primero es el MVP.
export function quintetoIdeal(partido, cantidad = 5) {
  const todos = [
    ...(partido?.equipoLocal?.roster || []).map((j) => ({ ...j, equipo: 'local', equipoNombre: partido.equipoLocal.nombre, color: partido.equipoLocal.color })),
    ...(partido?.equipoVisita?.roster || []).map((j) => ({ ...j, equipo: 'visita', equipoNombre: partido.equipoVisita.nombre, color: partido.equipoVisita.color })),
  ].map((j) => ({ ...j, val: valoracion(j) }));
  return todos
    .filter((j) => j.val > 0 || n(j.pts) > 0)
    .sort((a, b) => b.val - a.val || n(b.pts) - n(a.pts) || (a.dorsal ?? 999) - (b.dorsal ?? 999))
    .slice(0, cantidad);
}

export const formatoSigno = (v) => (v > 0 ? `+${v}` : String(v));

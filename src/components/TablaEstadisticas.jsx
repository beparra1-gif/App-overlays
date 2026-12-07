import { formatearReloj } from '../marcadores/utils';
import { valoracion, valoracionPorMinuto, tiroReal, formatoSigno } from '../marcadores/valoracion';

// Tabla de estadísticas completas por jugador de un equipo — mismo formato
// que arma el backend (construirEstado: equipo.roster), tanto para un partido
// en vivo como para uno guardado (archivarPartido guarda esta misma forma en
// `resumen`). Los partidos archivados antes de sumar tiros fallados, tapones
// y rebotes OF/DEF no traen esos campos: se muestran con "–".
const tiros = (m, a) => (a == null ? (m ?? '–') : `${m}/${a}`);
const dato = (v) => v ?? '–';

export const COLUMNAS_ESTADISTICAS = [
  ['#', (j) => j.dorsal ?? '-'],
  ['Jugador', (j) => j.nombre || ''],
  ['PTS', (j) => j.pts],
  ['2P', (j) => tiros(j.fg2m, j.fg2a)],
  ['3P', (j) => tiros(j.fg3m, j.fg3a)],
  ['TL', (j) => tiros(j.ftm, j.fta)],
  ['REB', (j) => j.reb],
  ['RO', (j) => dato(j.oreb)],
  ['RD', (j) => dato(j.dreb)],
  ['AST', (j) => j.ast],
  ['ROB', (j) => j.stl],
  ['TAP', (j) => dato(j.blk)],
  ['PÉR', (j) => j.to],
  ['FAL', (j) => j.faltas],
  ['MIN', (j) => formatearReloj(j.segundosJugados)],
  ['VAL', (j) => formatoSigno(valoracion(j))],
  ['VAL/M', (j) => { const v = valoracionPorMinuto(j); return v == null ? '–' : v.toFixed(2); }],
  ['TS%', (j) => { const v = tiroReal(j); return v == null ? '–' : `${Math.round(v)}%`; }],
];

// Grupos de columnas (fila de encabezado de arriba) y qué columnas marcan al líder.
const GRUPOS = [['', 3], ['Tiros (conv./intentos)', 3], ['Rebotes', 3], ['Juego', 5], ['Rendimiento', 4]];
const LIDER = { PTS: (j) => j.pts, REB: (j) => j.reb, AST: (j) => j.ast, ROB: (j) => j.stl, TAP: (j) => j.blk, VAL: valoracion };
const CAMPOS_TOTAL = ['pts', 'fg2m', 'fg2a', 'fg3m', 'fg3a', 'ftm', 'fta', 'reb', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'to', 'faltas'];
const SIN_TOTAL = new Set(['#', 'MIN', 'VAL/M']);
const esCero = (v) => v === 0 || v === '0' || v === '0/0' || v === '–' || v === '+0' || v === '00:00';

// Glosario: qué significa cada columna y cómo se calcula.
export const GLOSARIO = [
  ['PTS', 'Puntos', 'Total de puntos anotados (dobles × 2 + triples × 3 + tiros libres × 1).'],
  ['2P', 'Tiros de 2', 'Dobles convertidos / intentados. Ej.: 3/5 = metió 3 de 5.'],
  ['3P', 'Tiros de 3', 'Triples convertidos / intentados.'],
  ['TL', 'Tiros libres', 'Libres convertidos / intentados (cada uno vale 1 punto).'],
  ['REB', 'Rebotes', 'Total de rebotes = ofensivos + defensivos.'],
  ['RO', 'Rebote ofensivo', 'Rebote tomado en el aro rival: da una nueva posesión.'],
  ['RD', 'Rebote defensivo', 'Rebote tomado en el propio aro después de un tiro fallado del rival.'],
  ['AST', 'Asistencias', 'Pase que termina directamente en un doble o triple de un compañero.'],
  ['ROB', 'Robos', 'Balón recuperado al rival (intercepción o quite).'],
  ['TAP', 'Tapones', 'Tiro del rival bloqueado.'],
  ['PÉR', 'Pérdidas', 'Balón perdido sin tirar (pase malo, pasos, dobles, campo atrás, etc.).'],
  ['FAL', 'Faltas', 'Faltas cometidas por el jugador (personales, técnicas y antideportivas). Con 5 queda fuera del partido.'],
  ['MIN', 'Minutos', 'Tiempo en cancha con el reloj corriendo (mm:ss).'],
  ['VAL', 'Valoración', 'Resume el aporte en un número (fórmula FIBA): PTS + REB + AST + ROB + TAP − tiros de campo fallados − libres fallados − pérdidas. Ej.: 10 pts, 5 reb, 2 ast, 1 robo, 3 tiros fallados y 2 pérdidas → 10 + 5 + 2 + 1 − 3 − 2 = +13. Las faltas no restan.'],
  ['VAL/M', 'Valoración por minuto', 'VAL dividida por los minutos jugados: compara a quien jugó poco con quien jugó mucho. Solo con 1 minuto o más.'],
  ['TS%', 'Tiro real (True Shooting)', 'Eficiencia de tiro contando dobles, triples y libres: PTS ÷ (2 × (tiros de campo intentados + 0,44 × libres intentados)). Un triple vale más, por eso 1 de 1 en triples da 150%. Referencia: 50% normal, 60% o más muy bueno.'],
];
const AYUDA = Object.fromEntries(GLOSARIO.map(([sigla, nombre]) => [sigla, nombre]));

export function GlosarioEstadisticas() {
  return (
    <details className="te-glosario">
      <summary>📖 Glosario: qué significa cada columna</summary>
      <dl>
        {GLOSARIO.map(([sigla, nombre, texto]) => (
          <div key={sigla}><dt><b>{sigla}</b> · {nombre}</dt><dd>{texto}</dd></div>
        ))}
      </dl>
    </details>
  );
}

function TablaEquipo({ equipo }) {
  const roster = equipo.roster || [];
  const maximos = Object.fromEntries(Object.entries(LIDER).map(([t, f]) => [t, Math.max(0, ...roster.map((j) => Number(f(j)) || 0))]));
  const total = Object.fromEntries(CAMPOS_TOTAL.map((c) => [c, roster.some((j) => j[c] != null) ? roster.reduce((a, j) => a + (Number(j[c]) || 0), 0) : null]));
  total.nombre = 'Total jugadores';
  return (
    <section className="te-equipo" style={{ '--te-color': equipo.color || '#0a84ff' }}>
      <h4 className="te-titulo">
        {equipo.logo_url && <img src={equipo.logo_url} alt="" />}
        <span>{equipo.nombre}</span>
        <small title="Suma de los jugadores; las jugadas cargadas como Colectivo no entran acá">Jugadores: {total.pts ?? 0} pts · {total.reb ?? 0} reb · {total.ast ?? 0} ast</small>
      </h4>
      <div className="te-scroll">
        <table className="te-tabla">
          <thead>
            <tr className="te-grupos">{GRUPOS.map(([g, n], i) => <th key={i} colSpan={n}>{g}</th>)}</tr>
            <tr>{COLUMNAS_ESTADISTICAS.map(([t]) => <th key={t} title={AYUDA[t]} className={`te-c-${t === 'Jugador' ? 'jugador' : t === '#' ? 'dorsal' : 'n'}`}>{t}</th>)}</tr>
          </thead>
          <tbody>
            {roster.map((j) => {
              const jugo = (j.segundosJugados || 0) > 0 || valoracion(j) !== 0 || (j.faltas || 0) > 0;
              return (
                <tr key={j.id} className={jugo ? '' : 'te-sin-jugar'}>
                  {COLUMNAS_ESTADISTICAS.map(([t, valor]) => {
                    const v = valor(j);
                    const lider = LIDER[t] && maximos[t] > 0 && Number(LIDER[t](j)) === maximos[t];
                    const clase = t === 'Jugador' ? 'te-c-jugador' : t === '#' ? 'te-c-dorsal' : `te-c-n${t === 'PTS' ? ' te-pts' : ''}${lider ? ' te-lider' : ''}${esCero(v) ? ' te-cero' : ''}`;
                    return <td key={t} className={clase}>{v}</td>;
                  })}
                </tr>
              );
            })}
            {roster.length === 0 && (
              <tr><td colSpan={COLUMNAS_ESTADISTICAS.length} className="texto-tenue">Sin jugadores con minutos registrados.</td></tr>
            )}
          </tbody>
          {roster.length > 0 && (
            <tfoot>
              <tr>{COLUMNAS_ESTADISTICAS.map(([t, valor]) => <td key={t} className={t === 'Jugador' ? 'te-c-jugador' : t === '#' ? 'te-c-dorsal' : 'te-c-n'}>{SIN_TOTAL.has(t) ? '' : valor(total)}</td>)}</tr>
            </tfoot>
          )}
        </table>
      </div>
    </section>
  );
}

export default function TablaEstadisticas({ equipoLocal, equipoVisita }) {
  return (
    <div className="te-wrap">
      <p className="te-leyenda">Tocá o pasá el dedo sobre una sigla para ver qué es. <b className="te-lider-muestra">Verde</b> = mejor del equipo. Gris = sin jugar.</p>
      <TablaEquipo equipo={equipoLocal} />
      <TablaEquipo equipo={equipoVisita} />
      <GlosarioEstadisticas />
    </div>
  );
}

const nombreArchivo = (p) => `${p.equipoLocal.nombre} vs ${p.equipoVisita.nombre}`.replace(/[^\w\- áéíóúñÁÉÍÓÚÑ]/g, '').trim() || 'partido';

// Planilla (Excel/Sheets): separador ";" y BOM para que Excel en español la abra bien.
export function descargarCsv(partido) {
  const celda = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lineas = [[`${partido.equipoLocal.nombre} ${partido.ptsLocal} - ${partido.ptsVisita} ${partido.equipoVisita.nombre}`]];
  for (const equipo of [partido.equipoLocal, partido.equipoVisita]) {
    lineas.push([], [equipo.nombre], ['Equipo', ...COLUMNAS_ESTADISTICAS.map(([t]) => t)]);
    equipo.roster.forEach((j) => lineas.push([equipo.nombre, ...COLUMNAS_ESTADISTICAS.map(([, valor]) => valor(j))]));
  }
  const blob = new Blob([`﻿${lineas.map((l) => l.map(celda).join(';')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${nombreArchivo(partido)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const tablaHtml = (equipo) => `<h2>${esc(equipo.nombre)}</h2><table><thead><tr>${COLUMNAS_ESTADISTICAS.map(([t]) => `<th>${esc(t)}</th>`).join('')}</tr></thead><tbody>${
  equipo.roster.map((j) => `<tr>${COLUMNAS_ESTADISTICAS.map(([, valor]) => `<td>${esc(valor(j))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const CSS_IMPRESION = `body{font:13px system-ui,sans-serif;margin:24px;color:#111}h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:18px 0 6px}
  table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:4px 6px;text-align:center}td:nth-child(2),th:nth-child(2){text-align:left}th{background:#f2f2f2}`;

// Imprime un HTML en una hoja limpia, lista para "Guardar como PDF".
// Marco oculto en vez de ventana nueva: los navegadores bloquean ventanas emergentes.
export function imprimirHtml(titulo, cuerpo, cssExtra = '') {
  const marco = document.createElement('iframe');
  marco.setAttribute('aria-hidden', 'true');
  marco.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(marco);
  const doc = marco.contentDocument;
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>${CSS_IMPRESION}${cssExtra}</style></head><body>${cuerpo}</body></html>`);
  doc.close();
  marco.contentWindow.focus();
  marco.contentWindow.print();
  setTimeout(() => marco.remove(), 60000);
  return true;
}

export const tituloPartido = (partido) => nombreArchivo(partido);

export function imprimirResumen(partido) {
  return imprimirHtml(nombreArchivo(partido), `<h1>${esc(partido.equipoLocal.nombre)} ${partido.ptsLocal} - ${partido.ptsVisita} ${esc(partido.equipoVisita.nombre)}</h1>
  ${tablaHtml(partido.equipoLocal)}${tablaHtml(partido.equipoVisita)}`);
}

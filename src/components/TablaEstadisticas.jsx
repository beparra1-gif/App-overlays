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

function TablaEquipo({ equipo }) {
  return (
    <div style={{ marginBottom: 16, overflowX: 'auto' }}>
      <strong>{equipo.nombre}</strong>
      <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse', marginTop: 6 }}>
        <thead>
          <tr className="texto-tenue">
            {COLUMNAS_ESTADISTICAS.map(([t]) => <th key={t} style={t === 'Jugador' ? { textAlign: 'left' } : undefined}>{t}</th>)}
          </tr>
        </thead>
        <tbody>
          {equipo.roster.map((j) => (
            <tr key={j.id}>
              {COLUMNAS_ESTADISTICAS.map(([t, valor]) => <td key={t} style={t === 'Jugador' ? { textAlign: 'left', whiteSpace: 'nowrap' } : undefined}>{valor(j)}</td>)}
            </tr>
          ))}
          {equipo.roster.length === 0 && (
            <tr><td colSpan={COLUMNAS_ESTADISTICAS.length} className="texto-tenue">Sin jugadores con minutos registrados.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default function TablaEstadisticas({ equipoLocal, equipoVisita }) {
  return (
    <>
      <TablaEquipo equipo={equipoLocal} />
      <TablaEquipo equipo={equipoVisita} />
    </>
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

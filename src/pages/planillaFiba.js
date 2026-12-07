// Planilla de juego con el formato de la planilla oficial FIBA: jugadoras con
// faltas (P/T/U/D por cuarto), faltas de equipo por cuarto, tiempos muertos y el
// marcador acumulado (1…160) con el dorsal de quien anotó cada punto. Se arma
// con las jugadas guardadas (GET /partidos/:id/acta → eventos).
import { esc, imprimirHtml, tituloPartido } from '../components/TablaEstadisticas';

const LETRA_FALTA = { personal: 'P', tecnica: 'T', antideportiva: 'U', descalificante: 'D' };
const LADOS = ['local', 'visita'];
const etiquetaPeriodo = (p) => (p <= 4 ? `${p}` : `T${p - 4}`);
const relojTexto = (s) => (Number.isFinite(s) ? `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '');

const nuevoEstado = () => ({
  total: { local: 0, visita: 0 },
  marcas: { local: new Map(), visita: new Map() }, // número alcanzado → { dorsal, tipo: 'tl'|'2'|'3'|'aj', periodo }
  cierres: { local: new Map(), visita: new Map() }, // período → último total anotado en ese período
  faltas: new Map(), // jugadorId → [{ letra, periodo }]
  faltasBanco: { local: [], visita: [] },
  faltasEquipo: { local: {}, visita: {} }, // período → cantidad
  tiempos: { local: [], visita: [] },
  jugaron: new Set(),
});

// Recorre las jugadas en orden y deja todo lo que necesita la planilla.
export function datosPlanillaFiba(partido, eventos = []) {
  const dorsales = new Map();
  for (const lado of LADOS) {
    const equipo = lado === 'local' ? partido.equipoLocal : partido.equipoVisita;
    (equipo?.roster || []).forEach((j) => dorsales.set(j.id, j.dorsal ?? '–'));
  }
  let d = nuevoEstado();
  for (const e of eventos) {
    if (e.tipo === 'PARTIDO_REINICIAR') { d = nuevoEstado(); continue; }
    const md = e.metadata || {};
    if (e.jugador_id) d.jugaron.add(e.jugador_id);
    (md.entraron || []).forEach((id) => d.jugaron.add(id));
    const lado = e.equipo;
    if (!LADOS.includes(lado)) continue;

    let pasos = [];
    if (e.tipo === 'PUNTO' && md.sumado !== false && e.puntos > 0) pasos = [e.puntos];
    else if (e.tipo === 'TIRO_LIBRE' && md.sumado !== false) pasos = Array(Math.max(0, e.puntos || 0)).fill(1);
    else if (e.tipo === 'CORRECCION_MARCADOR' && e.puntos > 0) pasos = ['aj'];
    else if (e.tipo === 'CORRECCION_MARCADOR' && e.puntos < 0) {
      // Corrección hacia abajo: los números que quedaron por encima dejan de valer.
      d.total[lado] = Math.max(0, d.total[lado] + e.puntos);
      for (const n of [...d.marcas[lado].keys()]) if (n > d.total[lado]) d.marcas[lado].delete(n);
      if (e.periodo) d.cierres[lado].set(e.periodo, d.total[lado]);
    }
    for (const paso of pasos) {
      d.total[lado] += paso === 'aj' ? e.puntos : paso;
      d.marcas[lado].set(d.total[lado], {
        dorsal: paso === 'aj' ? '' : (e.jugador_id ? dorsales.get(e.jugador_id) ?? '' : ''),
        tipo: paso === 'aj' ? 'aj' : paso === 1 ? 'tl' : String(paso),
        periodo: e.periodo,
      });
      if (e.periodo) d.cierres[lado].set(e.periodo, d.total[lado]);
    }

    if (e.tipo === 'FALTA') {
      const tipoFalta = md.tipoFalta || 'personal';
      if (tipoFalta === 'tecnica_banco') d.faltasBanco[lado].push({ letra: 'B', periodo: e.periodo });
      else if (e.jugador_id) {
        if (!d.faltas.has(e.jugador_id)) d.faltas.set(e.jugador_id, []);
        d.faltas.get(e.jugador_id).push({ letra: LETRA_FALTA[tipoFalta] || 'P', periodo: e.periodo });
      }
      // Faltas de equipo: todas las de jugadoras (la del banco no cuenta).
      if (tipoFalta !== 'tecnica_banco' && md.sumadoPeriodo !== false && e.periodo) {
        d.faltasEquipo[lado][e.periodo] = (d.faltasEquipo[lado][e.periodo] || 0) + 1;
      }
    }
    if (e.tipo === 'TIMEOUT') d.tiempos[lado].push({ periodo: e.periodo, reloj: e.reloj_segundos_evento });
  }
  return d;
}

const CSS_FIBA = `
  @page{size:A4 landscape;margin:7mm}
  body{margin:10px;font:10px system-ui,sans-serif}
  h1{font-size:16px;margin:0}
  .cab{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #111;padding-bottom:4px;margin-bottom:6px;gap:12px}
  .cab small{color:#444}
  .hoja{display:grid;grid-template-columns:1.55fr 1fr;gap:10px;align-items:start}
  .equipo{border:1.5px solid #111;margin-bottom:8px;padding:4px 6px}
  .equipo h2{font-size:12px;margin:0 0 4px;display:flex;justify-content:space-between}
  .fila{display:flex;gap:10px;margin-bottom:4px;flex-wrap:wrap}
  .caja{border:1px solid #888;min-width:44px;height:15px;display:inline-flex;align-items:center;justify-content:center;padding:0 3px;font-size:9px}
  .etq{font-weight:700;margin-right:4px}
  table{border-collapse:collapse;width:100%}
  th,td{border:1px solid #999;padding:1px 3px;text-align:center;height:14px}
  td.nombre,th.nombre{text-align:left}
  .f{width:22px;font-weight:700}
  .f sub{font-weight:400;font-size:7px}
  .p1,.p3,.p5,.p7{color:#c00}.p2,.p4,.p6,.p8{color:#0a2a8a}
  .acum{display:grid;grid-template-columns:repeat(4,1fr);gap:4px}
  .acum table td{height:11.5px;padding:0;font-size:8.5px}
  .acum .n{width:24%;color:#555}.acum .dor{width:26%;font-weight:700}
  .acum .n.anotado{color:inherit;font-weight:700;text-decoration:line-through}
  .acum .dor.t3 span{border:1.3px solid currentColor;border-radius:50%;padding:0 2px}
  .acum .n.tl{text-decoration:none}
  .acum .cierre{border-bottom:2.5px solid currentColor}
  .res table{width:auto;margin-top:6px}
  .firmas{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:8px}
  .firma{text-align:center;font-size:9px}.firma b{display:block;border-top:1px solid #111;padding-top:2px}.firma img{height:36px;max-width:100%;display:block;margin:0 auto}
  .firma .hueco{height:36px}
  .ley{font-size:8.5px;color:#444;margin-top:4px}`;

function bloqueEquipo(letra, lado, equipo, d, firmaCapitan) {
  const tiempos = d.tiempos[lado];
  const enMitad = (desde, hasta) => tiempos.filter((t) => t.periodo >= desde && t.periodo <= hasta);
  const cajasTiempo = (lista, cantidad) => Array.from({ length: Math.max(cantidad, lista.length) }, (_, i) => {
    const t = lista[i];
    return `<span class="caja ${t ? `p${t.periodo}` : ''}">${t ? `C${etiquetaPeriodo(t.periodo)} ${relojTexto(t.reloj)}` : ''}</span>`;
  }).join('');
  const prorrogas = tiempos.filter((t) => t.periodo > 4);
  const faltasEq = [1, 2, 3, 4].map((p) => {
    const n = d.faltasEquipo[lado][p] || 0;
    return `<span class="caja p${p}" title="Cuarto ${p}">${p}°: ${'■'.repeat(Math.min(n, 4))}${n > 4 ? ` +${n - 4}` : ''}${n ? ` (${n})` : ''}</span>`;
  }).join('');
  const celdasFaltas = (lista) => Array.from({ length: 5 }, (_, i) => {
    const f = lista[i];
    return `<td class="f ${f ? `p${f.periodo}` : ''}">${f ? `${f.letra}<sub>${etiquetaPeriodo(f.periodo)}</sub>` : ''}</td>`;
  }).join('');
  const filas = (equipo.roster || []).map((j) => {
    const faltas = d.faltas.get(j.id) || [];
    return `<tr><td></td><td class="nombre">${esc(j.nombre)}</td><td><b>${esc(j.dorsal ?? '–')}</b></td><td>${d.jugaron.has(j.id) ? 'X' : ''}</td>${celdasFaltas(faltas)}<td>${j.pts || 0}</td></tr>`;
  }).join('');
  return `<section class="equipo">
    <h2><span>Equipo ${letra}: ${esc(equipo.nombre)}</span><span>${lado === 'local' ? 'Local' : 'Visita'}</span></h2>
    <div class="fila"><span class="etq">Tiempos muertos</span>${cajasTiempo(enMitad(1, 2), 2)}<span>|</span>${cajasTiempo(enMitad(3, 4), 3)}${prorrogas.length ? `<span>|</span>${cajasTiempo(prorrogas, 0)}` : ''}</div>
    <div class="fila"><span class="etq">Faltas de equipo</span>${faltasEq}</div>
    <table><thead><tr><th style="width:60px">Licencia</th><th class="nombre">Jugadoras</th><th>N°</th><th title="Jugó">Ent.</th><th colspan="5">Faltas</th><th>PTS</th></tr></thead>
    <tbody>${filas}
      <tr><td></td><td class="nombre"><b>Entrenador/a</b></td><td></td><td></td>${celdasFaltas(d.faltasBanco[lado])}<td></td></tr>
    </tbody></table>
    ${firmaCapitan ? `<p class="ley">Capitán/a: ${esc(firmaCapitan)}</p>` : ''}
  </section>`;
}

function marcadorAcumuladoHtml(d) {
  const maximo = Math.max(160, Math.ceil(Math.max(d.total.local, d.total.visita) / 40) * 40);
  const cierres = LADOS.map((lado) => new Set([...d.cierres[lado].values()]));
  const celdas = (lado, n, indice) => {
    const m = d.marcas[lado].get(n);
    const cierre = cierres[indice].has(n) ? ' cierre' : '';
    const num = `<td class="n ${m ? `anotado t${m.tipo} p${m.periodo}` : ''}${cierre}">${m?.tipo === 'tl' ? `●${n}` : n}</td>`;
    const dor = `<td class="dor ${m ? `t${m.tipo} p${m.periodo}` : ''}${cierre}">${m ? (m.tipo === '3' ? `<span>${esc(m.dorsal)}</span>` : esc(m.dorsal)) : ''}</td>`;
    return lado === 'local' ? dor + num : num + dor;
  };
  const grupos = [];
  for (let inicio = 1; inicio <= maximo; inicio += 40) {
    const filas = [];
    for (let n = inicio; n < inicio + 40; n++) filas.push(`<tr>${celdas('local', n, 0)}${celdas('visita', n, 1)}</tr>`);
    grupos.push(`<table><thead><tr><th colspan="2">A</th><th colspan="2">B</th></tr></thead><tbody>${filas.join('')}</tbody></table>`);
  }
  return `<section><h2 style="font-size:12px;margin:0 0 4px">Marcador acumulado</h2><div class="acum">${grupos.join('')}</div>
    <p class="ley">Número tachado = puntos alcanzados · al lado, el dorsal de quien anotó · ● tiro libre · dorsal en círculo = triple · línea gruesa = cierre del cuarto · rojo: 1° y 3° cuarto, azul: 2° y 4°. Sin dorsal: puntos sin jugadora asignada o marcador corregido a mano.</p></section>`;
}

export function imprimirPlanillaFiba(partido, acta, eventos) {
  const d = datosPlanillaFiba(partido, eventos);
  const periodos = Math.max(4, Number(partido.periodo) || 1);
  const porPeriodo = (lado) => Array.from({ length: periodos }, (_, i) => {
    const p = i + 1;
    const previo = Math.max(0, ...[...d.cierres[lado].entries()].filter(([k]) => k < p).map(([, v]) => v));
    return d.cierres[lado].has(p) ? d.cierres[lado].get(p) - previo : (p <= (Number(partido.periodo) || 1) ? 0 : '–');
  });
  const filaRes = (letra, lado, equipo, pts) => `<tr><td><b>${letra}</b> ${esc(equipo.nombre)}</td>${porPeriodo(lado).map((v) => `<td>${v}</td>`).join('')}<td><b>${pts}</b></td></tr>`;
  const ganador = partido.ptsLocal === partido.ptsVisita ? null : partido.ptsLocal > partido.ptsVisita ? partido.equipoLocal : partido.equipoVisita;
  const firmas = acta?.firmas || {};
  const firma = (clave, etiqueta) => {
    const f = firmas[clave];
    return `<div class="firma">${f?.firma ? `<img src="${esc(f.firma)}" alt="">` : '<div class="hueco"></div>'}<b>${esc(f?.nombre || '') || '&nbsp;'}</b>${esc(etiqueta)}</div>`;
  };
  const fecha = new Date(acta?.cerradaEn || Date.now()).toLocaleString('es-CL', { dateStyle: 'long', timeStyle: 'short' });
  const cuerpo = `
    <div class="cab">
      <div><h1>PLANILLA DE JUEGO</h1><small>Formato FIBA · Partido N° ${esc(partido.id)} · ${esc(fecha)}</small></div>
      <div><b>A</b> ${esc(partido.equipoLocal.nombre)} &nbsp;vs&nbsp; <b>B</b> ${esc(partido.equipoVisita.nombre)}</div>
      <div><small>Árbitro: ${esc(firmas.arbitro?.nombre || '________________')} · Anotador/a: ${esc(firmas.planillero?.nombre || '________________')}</small></div>
    </div>
    <div class="hoja">
      <div>
        ${bloqueEquipo('A', 'local', partido.equipoLocal, d, firmas.capitanLocal?.nombre)}
        ${bloqueEquipo('B', 'visita', partido.equipoVisita, d, firmas.capitanVisita?.nombre)}
        <p class="ley">Faltas: P personal · T técnica · U antideportiva · D descalificante · B técnica de banco/DT · el número chico es el cuarto (T1 = 1ª prórroga). Tiempos muertos: cuarto y reloj restante. Licencia: completar a mano.</p>
      </div>
      <div>
        ${marcadorAcumuladoHtml(d)}
        <div class="res"><table><thead><tr><th>Resultado</th>${Array.from({ length: periodos }, (_, i) => `<th>${i < 4 ? `${i + 1}°` : `T${i - 3}`}</th>`).join('')}<th>Final</th></tr></thead><tbody>
          ${filaRes('A', 'local', partido.equipoLocal, partido.ptsLocal)}${filaRes('B', 'visita', partido.equipoVisita, partido.ptsVisita)}
        </tbody></table>
        <p><b>Equipo ganador:</b> ${ganador ? esc(ganador.nombre) : '—'}</p></div>
      </div>
    </div>
    <div class="firmas">${firma('planillero', 'Anotador/a')}${firma('capitanLocal', 'Capitán/a A')}${firma('capitanVisita', 'Capitán/a B')}${firma('arbitro', 'Árbitro principal')}</div>`;
  return imprimirHtml(`Planilla FIBA ${tituloPartido(partido)}`, cuerpo, CSS_FIBA);
}

import { useRef, useState } from 'react';
import { esc, tablaHtml, imprimirHtml, tituloPartido } from '../components/TablaEstadisticas';
import { tablaPorPeriodo } from '../marcadores/intertanto';
import { quintetoIdeal, formatoSigno } from '../marcadores/valoracion';
import { svgMapaTiros } from './cancha2d';

// Acta oficial del partido: cierre de planilla con firmas e informe arbitral,
// y la versión imprimible (PDF).

const FIRMANTES = [
  ['arbitro', 'Árbitro principal', true],
  ['capitanLocal', 'Capitán local'],
  ['capitanVisita', 'Capitán visita'],
  ['planillero', 'Planillero / anotador'],
];

function FirmaPad({ onCambio }) {
  const ref = useRef(null);
  const dibujando = useRef(false);
  const [vacia, setVacia] = useState(true);
  const punto = (e) => {
    const c = ref.current;
    const r = c.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height];
  };
  const empezar = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dibujando.current = true;
    const ctx = ref.current.getContext('2d');
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0b1a4a';
    ctx.beginPath();
    ctx.moveTo(...punto(e));
  };
  const mover = (e) => {
    if (!dibujando.current) return;
    const ctx = ref.current.getContext('2d');
    ctx.lineTo(...punto(e));
    ctx.stroke();
  };
  const terminar = () => {
    if (!dibujando.current) return;
    dibujando.current = false;
    setVacia(false);
    onCambio(ref.current.toDataURL('image/png'));
  };
  const borrar = () => {
    ref.current.getContext('2d').clearRect(0, 0, ref.current.width, ref.current.height);
    setVacia(true);
    onCambio(null);
  };
  return (
    <div className="acta-firma-pad">
      <canvas ref={ref} width={600} height={180} onPointerDown={empezar} onPointerMove={mover} onPointerUp={terminar} onPointerCancel={terminar} aria-label="Firmar aquí" />
      {vacia ? <span className="acta-firma-guia">Firmá aquí con el dedo o el lápiz</span> : <button type="button" className="btn-link" onClick={borrar}>Borrar firma</button>}
    </div>
  );
}

export function ModalActa({ partido, onCerrarActa, onCerrar }) {
  const [firmas, setFirmas] = useState({});
  const [observaciones, setObservaciones] = useState('');
  const cambiar = (clave, campo, valor) => setFirmas((f) => ({ ...f, [clave]: { ...f[clave], [campo]: valor } }));
  const listo = firmas.arbitro?.nombre?.trim() && firmas.arbitro?.firma;
  return (
    <div className="modal-fondo" onClick={onCerrar}>
      <div className="modal-caja acta-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Cerrar y firmar acta">
        <h3 style={{ margin: 0 }}>✍ Cerrar y firmar acta</h3>
        <p className="texto-tenue" style={{ margin: '4px 0 12px' }}>
          {partido.equipoLocal.nombre} {partido.ptsLocal} – {partido.ptsVisita} {partido.equipoVisita.nombre}. Al cerrar, la planilla queda de solo lectura y el reloj se detiene.
        </p>
        <div className="acta-firmantes">
          {FIRMANTES.map(([clave, etiqueta, obligatorio]) => (
            <div key={clave} className="acta-firmante">
              <label>
                {etiqueta}{obligatorio ? ' *' : ''}
                <input type="text" maxLength={80} placeholder="Nombre completo" value={firmas[clave]?.nombre || ''} onChange={(e) => cambiar(clave, 'nombre', e.target.value)} />
              </label>
              <FirmaPad onCambio={(img) => cambiar(clave, 'firma', img)} />
            </div>
          ))}
        </div>
        <label className="acta-obs">
          Informe arbitral / observaciones
          <textarea rows={3} maxLength={2000} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} placeholder="Incidentes, reclamos, expulsiones… (opcional)" />
        </label>
        <div className="fila-form">
          <button type="button" className="btn-primario" disabled={!listo} onClick={() => onCerrarActa({ firmas, observaciones })}>🔒 Cerrar acta y bloquear planilla</button>
          <button type="button" className="btn-secundario" style={{ marginLeft: 'auto' }} onClick={onCerrar}>Cancelar</button>
        </div>
        {!listo && <p className="texto-tenue" style={{ fontSize: 12, margin: 0 }}>Falta el nombre y la firma del árbitro.</p>}
      </div>
    </div>
  );
}

const CSS_ACTA = `
  .acta-cab{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #111;padding-bottom:8px;margin-bottom:12px}
  .acta-cab small{display:block;color:#555}
  .sello{padding:4px 10px;border:2px solid;border-radius:6px;font-weight:800;font-size:12px;text-transform:uppercase}
  .sello.ok{color:#0a7d3e;border-color:#0a7d3e}.sello.borrador{color:#b45309;border-color:#b45309}
  .marcador{font-size:26px;font-weight:800;text-align:center;margin:8px 0}
  .parciales{width:auto;margin:0 auto 6px}
  .quinteto{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}.quinteto div{border:1px solid #ccc;border-radius:6px;padding:6px;font-size:11px}
  .mapas{display:grid;grid-template-columns:1fr 1fr;gap:12px}.mapas svg{width:100%;height:auto}
  .obs{border:1px solid #ccc;border-radius:6px;padding:8px;min-height:40px;white-space:pre-wrap}
  .firmas{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:8px}
  .firma{text-align:center;font-size:11px}.firma b{display:block;border-top:1px solid #111;padding-top:4px}.firma img{height:60px;max-width:100%;display:block;margin:0 auto 4px}
  .firma .hueco{height:60px}
  section{break-inside:avoid}
  @media print{body{margin:12mm}}`;

// Acta imprimible. `acta` trae las firmas (GET /partidos/:id/acta); null = planilla abierta (borrador).
export function imprimirActa(partido, acta) {
  const cerrada = Boolean(acta?.cerrada);
  const fecha = (iso) => new Date(iso).toLocaleString('es-CL', { dateStyle: 'long', timeStyle: 'short' });
  const columnas = tablaPorPeriodo(partido);
  const parciales = `<table class="parciales"><thead><tr><th></th>${columnas.map((c) => `<th>${esc(c.etiqueta)}</th>`).join('')}<th>Total</th><th>Faltas</th></tr></thead><tbody>
    ${[['local', partido.equipoLocal, partido.ptsLocal, partido.faltasLocal], ['visita', partido.equipoVisita, partido.ptsVisita, partido.faltasVisita]].map(([lado, eq, pts, f]) =>
      `<tr><td>${esc(eq.nombre)}</td>${columnas.map((c) => `<td>${c[lado] ?? '–'}</td>`).join('')}<td><b>${pts}</b></td><td>${f ?? 0}</td></tr>`).join('')}</tbody></table>`;
  const quinteto = quintetoIdeal(partido);
  const tiros = partido.tiros || [];
  const colores = { colorLocal: partido.equipoLocal.color, colorVisita: partido.equipoVisita.color };
  const firma = ([clave, etiqueta]) => {
    const f = acta?.firmas?.[clave];
    return `<div class="firma">${f?.firma ? `<img src="${esc(f.firma)}" alt="">` : '<div class="hueco"></div>'}<b>${esc(f?.nombre || '') || '&nbsp;'}</b>${esc(etiqueta)}</div>`;
  };
  const cuerpo = `
    <div class="acta-cab">
      <div><h1>ACTA OFICIAL DE PARTIDO</h1><small>${esc(partido.equipoLocal.nombre)} vs ${esc(partido.equipoVisita.nombre)} · Partido N° ${partido.id}</small></div>
      <span class="sello ${cerrada ? 'ok' : 'borrador'}">${cerrada ? `Cerrada y firmada<br>${esc(fecha(acta.cerradaEn))}` : 'Borrador · planilla abierta'}</span>
    </div>
    <p class="marcador">${esc(partido.equipoLocal.nombre)} ${partido.ptsLocal} – ${partido.ptsVisita} ${esc(partido.equipoVisita.nombre)}</p>
    <section>${parciales}</section>
    <section>${tablaHtml(partido.equipoLocal)}</section>
    <section>${tablaHtml(partido.equipoVisita)}</section>
    ${quinteto.length ? `<section><h2>Quinteto ideal (por valoración)</h2><div class="quinteto">${quinteto.map((j, i) =>
      `<div><b>${i === 0 ? '⭐ MVP' : `${i + 1}°`}</b><br>#${esc(j.dorsal ?? '–')} ${esc(j.nombre)}<br>${esc(j.equipoNombre)}<br>${j.pts || 0} PTS · VAL ${formatoSigno(j.val)}</div>`).join('')}</div></section>` : ''}
    ${tiros.length ? `<section><h2>Mapa de tiros (● convertido · ✕ fallado)</h2><div class="mapas">${['local', 'visita'].map((lado) =>
      `<div><b>${esc((lado === 'local' ? partido.equipoLocal : partido.equipoVisita).nombre)}</b>${svgMapaTiros(tiros.filter((t) => t.equipo === lado), colores)}</div>`).join('')}</div></section>` : ''}
    <section><h2>Informe arbitral / observaciones</h2><div class="obs">${esc(acta?.observaciones || (cerrada ? 'Sin observaciones.' : ''))}</div></section>
    <section><h2>Firmas</h2><div class="firmas">${FIRMANTES.map(firma).join('')}</div></section>
    <p style="font-size:10px;color:#777;margin-top:16px">Impreso el ${esc(fecha(new Date().toISOString()))}.</p>`;
  return imprimirHtml(`Acta ${tituloPartido(partido)}`, cuerpo, CSS_ACTA);
}

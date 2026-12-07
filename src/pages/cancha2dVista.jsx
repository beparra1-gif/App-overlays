// Piezas de la Cancha 2D para la Mesa (geometría y dibujo en cancha2d.js).
import { useState } from 'react';
import { ANCHO, ALTO, PISO, LINEAS, esZonaTriple, svgMapaTiros } from './cancha2d';

// Mapa de tiros dentro de la app. Los datos son números y colores validados.
export function MapaTiros({ partido, equipo = 'ambos' }) {
  const tiros = (partido.tiros || []).filter((t) => equipo === 'ambos' || t.equipo === equipo);
  const convertidos = tiros.filter((t) => t.convertido).length;
  return (
    <figure className="cancha2d-mapa">
      <div dangerouslySetInnerHTML={{ __html: svgMapaTiros(tiros, { colorLocal: partido.equipoLocal.color, colorVisita: partido.equipoVisita.color }) }} />
      <figcaption>{tiros.length ? `${convertidos}/${tiros.length} convertidos · ● adentro  ✕ afuera` : 'Sin tiros marcados en la cancha'}</figcaption>
    </figure>
  );
}

// Ventana para tocar desde dónde fue el tiro: el toque deja una marca (se puede
// mover tocando otra vez) y el botón grande a la derecha la registra. Si el
// lugar no coincide con el botón apretado (2/3), el mismo botón lo avisa:
// sin popup extra, se registra lo que se eligió.
export function SelectorCancha({ titulo, puntos, color, onElegir, onOmitir }) {
  const [marca, setMarca] = useState(null);
  const marcar = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    setMarca({ x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) });
  };
  const triple = marca && esZonaTriple(marca.x, marca.y);
  const noCoincide = marca && puntos && triple !== (puntos === 3);
  return (
    <div className="mv-panel-fondo" onClick={onOmitir}>
      <div className="cancha2d-caja" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Ubicación del tiro">
        <p className="cancha2d-titulo">📍 {titulo}<small>{marca ? `Marcado en zona de ${triple ? 3 : 2} · tocá otro lugar para moverlo` : 'Tocá desde dónde fue el tiro'}</small></p>
        <div className="cancha2d-cuerpo">
          <svg className="cancha2d-svg" viewBox={`0 0 ${ANCHO} ${ALTO}`} onClick={marcar} style={{ '--c2d-color': color }}>
            <g dangerouslySetInnerHTML={{ __html: PISO }} />
            <g className="cancha2d-lineas" dangerouslySetInnerHTML={{ __html: LINEAS }} />
            {marca && (
              <g className="cancha2d-marca" transform={`translate(${marca.x * ANCHO} ${marca.y * ALTO})`}>
                <circle r="70" className="cancha2d-marca-onda" />
                <circle r="34" fill="#e10600" stroke="#fff" strokeWidth="10" />
              </g>
            )}
          </svg>
          <div className="cancha2d-lado">
            <button type="button" className={`mv-pill cancha2d-confirmar ${noCoincide ? 'cancha2d-aviso' : ''}`} disabled={!marca} onClick={() => onElegir(marca)}>
              ✓<span>{noCoincide ? `Registrar igual como ${puntos === 3 ? 'triple' : 'doble'}` : 'Confirmar'}</span>
            </button>
            <button type="button" className="mv-pill" onClick={onOmitir}>Sin ubicación</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Piezas de la Cancha 2D para la Mesa (geometría y dibujo en cancha2d.js).
import { ANCHO, ALTO, LINEAS, esZonaTriple, svgMapaTiros } from './cancha2d';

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

// Ventana para tocar desde dónde fue el tiro. `puntos` avisa si el lugar no
// coincide con el botón apretado (se registra igual lo que se eligió).
export function SelectorCancha({ titulo, puntos, color, onElegir, onOmitir }) {
  const elegir = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    if (puntos && esZonaTriple(x, y) !== (puntos === 3)
      && !window.confirm(puntos === 3 ? 'Ese lugar está dentro de la línea de 3. ¿Registrar igual como triple?' : 'Ese lugar es zona de triple. ¿Registrar igual como doble?')) return;
    onElegir({ x, y });
  };
  return (
    <div className="mv-panel-fondo" onClick={onOmitir}>
      <div className="cancha2d-caja" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Ubicación del tiro">
        <p className="cancha2d-titulo">📍 {titulo}<small>Tocá desde dónde fue el tiro</small></p>
        <svg className="cancha2d-svg" viewBox={`0 0 ${ANCHO} ${ALTO}`} onClick={elegir} style={{ '--c2d-color': color }}>
          <rect width={ANCHO} height={ALTO} className="cancha2d-piso" />
          <g className="cancha2d-lineas" dangerouslySetInnerHTML={{ __html: LINEAS }} />
        </svg>
        <button type="button" className="mv-pill" onClick={onOmitir}>Registrar sin ubicación</button>
      </div>
    </div>
  );
}

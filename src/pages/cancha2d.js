// Cancha 2D: media cancha FIBA (15 × 14 m, en centímetros) para marcar desde
// dónde fue cada tiro y dibujar el mapa de tiros. La línea de fondo va arriba.
// La ubicación se guarda normalizada: x e y entre 0 y 1.
export const ANCHO = 1500;
export const ALTO = 1400;
const ARO = { x: 750, y: 157.5 };

// Mismo dibujo para la Mesa (React) y para el acta impresa (HTML suelto).
export const LINEAS = `
  <rect x="0" y="0" width="${ANCHO}" height="${ALTO}" />
  <rect x="505" y="0" width="490" height="580" />
  <circle cx="750" cy="580" r="180" />
  <path d="M90 0 L90 299 A675 675 0 1 0 1410 299 L1410 0" />
  <path d="M625 157.5 A125 125 0 0 0 875 157.5" />
  <path d="M570 1400 A180 180 0 0 1 930 1400" />
  <line x1="660" y1="120" x2="840" y2="120" />
  <circle cx="${ARO.x}" cy="${ARO.y}" r="22.5" />`;

// ¿Ese punto es zona de triple? (fuera del arco de 6,75 m o en las esquinas).
export function esZonaTriple(x, y) {
  const cx = x * ANCHO;
  const cy = y * ALTO;
  if (cy <= 299) return cx < 90 || cx > 1410;
  return Math.hypot(cx - ARO.x, cy - ARO.y) > 675;
}

function marcaTiro(t, color) {
  const x = t.x * ANCHO;
  const y = t.y * ALTO;
  return t.convertido
    ? `<circle cx="${x}" cy="${y}" r="30" fill="${color}" stroke="#fff" stroke-width="6" />`
    : `<path d="M${x - 24} ${y - 24} L${x + 24} ${y + 24} M${x + 24} ${y - 24} L${x - 24} ${y + 24}" stroke="${color}" stroke-width="12" stroke-linecap="round" />`;
}

const colorSeguro = (c, porDefecto) => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : porDefecto);

// SVG completo como texto: para el acta impresa (y el mapa de la Mesa).
export function svgMapaTiros(tiros = [], { colorLocal, colorVisita, fondo = '#f4ead7', linea = '#8a6d46' } = {}) {
  const cl = colorSeguro(colorLocal, '#d62828');
  const cv = colorSeguro(colorVisita, '#1d4ed8');
  return `<svg viewBox="0 0 ${ANCHO} ${ALTO}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Mapa de tiros">
    <rect width="${ANCHO}" height="${ALTO}" fill="${fondo}" />
    <g fill="none" stroke="${linea}" stroke-width="8">${LINEAS}</g>
    ${tiros.map((t) => marcaTiro(t, t.equipo === 'visita' ? cv : cl)).join('')}
  </svg>`;
}


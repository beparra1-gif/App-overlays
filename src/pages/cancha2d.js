// Cancha 2D: media cancha FIBA (15 × 14 m, en centímetros) para marcar desde
// dónde fue cada tiro y dibujar el mapa de tiros. La línea de fondo va arriba.
// La ubicación se guarda normalizada: x e y entre 0 y 1.
export const ANCHO = 1500;
export const ALTO = 1400;
const ARO = { x: 750, y: 157.5 };

// Piso de arce claro en tablones de 50 cm (juntas desfasadas), zona y círculo central pintados.
const TONOS = ['#e9c792', '#e3bd85', '#efd09e', '#e6c28b'];
const ZONA = '#c0392b';
function tablones() {
  let s = '';
  for (let x = 0, i = 0; x < ANCHO; x += 50, i++) {
    for (let y = -((i * 370) % 600); y < ALTO;) {
      const h = 500 + ((i * 7 + y) % 3) * 120;
      s += `<rect x="${x}" y="${y}" width="50" height="${h}" fill="${TONOS[(i + Math.abs(y)) % 4]}"/><path d="M${x} ${y}V${y + h}M${x} ${y}H${x + 50}" stroke="rgba(0,0,0,.12)" stroke-width="2"/>`;
      y += h;
    }
  }
  return s;
}
export const PISO = `${tablones()}<rect x="505" y="0" width="490" height="580" fill="${ZONA}"/><path d="M570 1400 A180 180 0 0 1 930 1400 Z" fill="${ZONA}"/>`;

// Líneas FIBA (blancas). Mismo dibujo para la Mesa (React) y para el acta impresa (HTML suelto).
const MARCAS_ZONA = [175, 260, 345, 430].map((y) => `<path d="M490 ${y}H505M995 ${y}H1010"/>`).join('');
export const LINEAS = `
  <rect x="4" y="4" width="${ANCHO - 8}" height="${ALTO - 8}" />
  <rect x="505" y="0" width="490" height="580" />
  <path d="M570 580 A180 180 0 0 0 930 580" />
  <path d="M570 580 A180 180 0 0 1 930 580" stroke-dasharray="30 24" />
  <path d="M90 0 L90 299 A675 675 0 0 0 1410 299 L1410 0" />
  <path d="M625 120 L625 157.5 A125 125 0 0 0 875 157.5 L875 120" />
  <path d="M570 1400 A180 180 0 0 1 930 1400" />
  ${MARCAS_ZONA}
  <path d="M0 580H100M1400 580H1500" />
  <line x1="660" y1="120" x2="840" y2="120" style="stroke-width:14" />
  <circle cx="${ARO.x}" cy="${ARO.y}" r="22.5" style="stroke:#e05a1e" />`;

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
export function svgMapaTiros(tiros = [], { colorLocal, colorVisita } = {}) {
  const cl = colorSeguro(colorLocal, '#d62828');
  const cv = colorSeguro(colorVisita, '#1d4ed8');
  return `<svg viewBox="0 0 ${ANCHO} ${ALTO}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Mapa de tiros">
    ${PISO}
    <g fill="none" stroke="#fff" stroke-width="9">${LINEAS}</g>
    ${tiros.map((t) => marcaTiro(t, t.equipo === 'visita' ? cv : cl)).join('')}
  </svg>`;
}


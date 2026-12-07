import { estiloTema, fuenteEfectiva, hexConAlpha, familiaDePlantilla, varsPaletaTablero } from './utils';
import { soporteDePlantilla } from './soporte';
import './titulo.css';

// Encabezado opcional del marcador — capa compuesta (mismo truco de apilado
// que LogoFlotante/PopSumaPuntos: hermano position:fixed, sin tocar ninguna
// de las 25 plantillas), pegada justo arriba de la caja. Apagada por
// defecto: solo aparece si el usuario activa "Mostrar título" y escribe un
// texto en Personalizar diseño.
//
// `caja` (si llega, ver useCajaMarcador) es la medida REAL de la caja ya
// renderizada — se usa en vez de estiloAnclaTitulo (una aproximación única
// para las 25 plantillas) para que el título quede pegado justo donde
// termina la caja de VERDAD, sin superponerse con el reloj en las
// plantillas más altas que el promedio. Mientras no haya medida todavía
// (primer render) no se dibuja nada — mejor no mostrarlo un instante que
// mostrarlo mal ubicado y que se "salte" a su lugar correcto después.
// `suprimir`: modo "reemplaza el título" de Anuncios (config.anunciosTituloModo)
// — mientras hay un aviso de jugada en pantalla, el título se apaga del
// todo y el aviso ocupa ese mismo lugar, en vez de mostrar los dos juntos.
export default function TituloMarcador({ config, plantillaId, caja, suprimir = false }) {
  const texto = (config?.tituloTexto || '').trim();
  if (!config?.mostrarTitulo || !texto || !caja || suprimir) return null;
  // Las barras de TV lo llevan en su propia franja (salvo en posición libre).
  if (soporteDePlantilla(plantillaId).tituloAdentro && (config.tituloPosicion || 'arriba') !== 'libre') return null;
  const estilo = {
    position: 'fixed',
    inset: 0,
    display: 'flex',
    pointerEvents: 'none',
    ...varsPaletaTablero(caja, plantillaId),
    ...estiloTema(config),
    '--pm-fuente': fuenteEfectiva(config, plantillaId),
    justifyContent: 'flex-start',
    alignItems: 'flex-start',
  };
  // Arriba (pegado al borde superior), abajo (al inferior) o libre (punto elegido).
  const posicion = config?.tituloPosicion || 'arriba';
  if (posicion === 'libre') {
    estilo.inset = 'auto';
    estilo.left = `${Number.isFinite(config?.tituloX) ? config.tituloX : 50}%`;
    estilo.top = `${Number.isFinite(config?.tituloY) ? config.tituloY : 70}%`;
  } else {
    estilo.paddingLeft = `${caja.left + caja.width / 2}%`;
    estilo.paddingTop = `${posicion === 'abajo' ? caja.top + caja.height : caja.top}%`;
  }
  // Tamaño de la pestaña (config.tituloTamano, 100% = el tamaño original de
  // siempre) y color propio (config.colorTitulo/colorTituloTexto) — sin
  // elegir color queda con los mismos --pm-banner/--pm-tablero de siempre
  // (el CSS ya trae ese fallback), así que acá solo se agrega la propiedad
  // cuando el usuario eligió una a mano.
  const escala = (Number.isFinite(config?.tituloTamano) ? config.tituloTamano : 100) / 100;
  const estiloTexto = {
    fontSize: `${20 * escala}px`,
    padding: `${8 * escala}px ${24 * escala}px`,
    ...(config?.colorTitulo ? { background: hexConAlpha(config.colorTitulo, config.colorTituloAlpha) } : {}),
    ...(config?.colorTituloTexto ? { color: hexConAlpha(config.colorTituloTexto, config.colorTituloTextoAlpha) } : {}),
  };

  return (
    <div style={estilo} className={`fam-${familiaDePlantilla(plantillaId)}`}>
      <div className={`pm-titulo-ancla pm-titulo-${posicion}`}>
        <div className="pm-titulo-texto" style={estiloTexto}>{texto}</div>
      </div>
    </div>
  );
}

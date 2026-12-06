import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { useRelojVivo, useRelojPosesion, formatearPosesion, contrasteTexto, formatearReloj as formatearRelojVivo } from '../marcadores/utils';
import EquipoRoster from '../components/EquipoRoster';
import SelectorNomina from '../components/SelectorNomina';
import TablaEstadisticas, { descargarCsv, imprimirResumen } from '../components/TablaEstadisticas';
import { hayNominas, lideresPartido, tablaPorPeriodo, tituloIntertanto } from '../marcadores/intertanto';
import { sonarBocina } from './mesaAyudas';

// Piezas de la Mesa de control (ventanas, botones, reloj): viven aparte de
// Mesa.jsx para que la página principal quede solo con el estado y el armado.
// Los 4 tipos de falta del reglamento FIBA vigente (personal/técnica/
// antideportiva/descalificante) + "Técnica banco/DT": no es un tipo FIBA
// nuevo, es la MISMA falta técnica pero cargada al banco/cuerpo técnico en
// vez de a un jugador en cancha — no cuenta para las 5 personales de nadie,
// así que conviene poder cargarla sin tener que "elegir" a algún jugador
// solo para poder anotarla. `sinJugador` hace que, al dispararla, se mande
// siempre jugadorId null sin importar qué jugador esté seleccionado en ese
// momento (ver disparar() en PanelAcciones).
// Tipos de mesa: mismas piezas y funciones, distinto orden y aspecto.
// Paletas de color de la mesa (solo se ven en la Mesa, no salen al aire).
export const TEMAS_MESA = [
  { id: 'original', etiqueta: 'Original' },
  { id: 'medianoche', etiqueta: 'Medianoche' },
  { id: 'duela', etiqueta: 'Duela (madera)' },
  { id: 'neon', etiqueta: 'Neón' },
  { id: 'esmeralda', etiqueta: 'Esmeralda' },
  { id: 'carbon', etiqueta: 'Carbón y rojo' },
  // Estilos con materiales propios: además del color cambian botones, reloj y letra.
  { id: 'oldschool', etiqueta: 'Old school' },
  { id: 'metalico', etiqueta: 'Metálico' },
  { id: 'vintage', etiqueta: 'Vintage' },
  { id: 'pizarra', etiqueta: 'Pizarra' },
];
export const TIPOS_MESA = [
  { id: 'clasica', etiqueta: 'Clásica' },
  { id: 'consola', etiqueta: 'Consola' },
  { id: 'tablet', etiqueta: 'Tablet' },
  { id: 'jugadora', etiqueta: 'Por jugadora' },
  { id: 'pro', etiqueta: 'Pro (filas)' },
];

export const MODOS_TABLET = [
  { id: 'completo', etiqueta: 'Todo', ayuda: 'Una sola persona maneja todo' },
  { id: 'reloj', etiqueta: 'Solo reloj', ayuda: 'Reloj, período, posesión y tiempos muertos — sin jugadores' },
  { id: 'estadisticas', etiqueta: 'Solo jugadas', ayuda: 'Jugadores y estadísticas — el reloj se ve pero no se toca' },
];

export const TIPOS_FALTA = [
  { id: 'personal', etiqueta: 'Personal' },
  { id: 'tecnica', etiqueta: 'Técnica' },
  { id: 'tecnica_banco', etiqueta: 'Técnica banco/DT', sinJugador: true },
  { id: 'antideportiva', etiqueta: 'Antideportiva' },
  { id: 'descalificante', etiqueta: 'Descalificante' },
];
// Por cantidad de tiros (1, 2 o 3) todas las combinaciones convertidos/intentos,
// para que el porcentaje de libres sea real. El "todos adentro" va primero.
export const FILAS_TIRO_LIBRE = [1, 2, 3].map((intentos) => Array.from({ length: intentos + 1 }, (_, i) => ({ convertidos: intentos - i, intentos })));

export const formatearReloj = (totalSegundos = 0) => {
  const segurosTotal = Math.max(0, Number(totalSegundos) || 0);
  const minutos = Math.floor(segurosTotal / 60);
  const segundos = segurosTotal % 60;
  return `${String(minutos).padStart(2, '0')}:${String(segundos).padStart(2, '0')}`;
};

export const etiquetaPeriodo = (periodo = 1) => (periodo <= 4 ? `Q${periodo}` : `OT${periodo - 4}`);
export const PERIODOS_DISPONIBLES = [1, 2, 3, 4, 5, 6, 7];

// Se prende brevemente cuando `valor` cambia (p. ej. los timeouts restantes
// de un equipo bajan en 1 al pedir uno) — sirve para destacar un instante
// quién acaba de pedir el tiempo muerto, sin depender de quién lo tocó (así
// funciona igual si la acción vino de otra pantalla conectada al mismo
// partido).
export function useDestaque(valor, duracionMs = 1800) {
  const anteriorRef = useRef(valor);
  const [activo, setActivo] = useState(false);
  useEffect(() => {
    if (anteriorRef.current !== valor) {
      anteriorRef.current = valor;
      setActivo(true);
      const t = setTimeout(() => setActivo(false), duracionMs);
      return () => clearTimeout(t);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valor]);
  return activo;
}

export function ModalTiroLibre({ onElegir, onCerrar }) {
  return (
    <div className="modal-fondo" onClick={onCerrar}>
      <div className="modal-caja" onClick={(e) => e.stopPropagation()}>
        <h3>Tiros libres (convertidos / tirados)</h3>
        {FILAS_TIRO_LIBRE.map((fila) => (
          <div key={fila[0].intentos} className="modal-opciones-grid mv-tl-fila">
            {fila.map((c) => (
              <button key={c.convertidos} className={`modal-opcion-btn modal-opcion-tl ${c.convertidos === 0 ? 'mv-tl-cero' : ''}`} onClick={() => onElegir(c)}>
                {c.convertidos}/{c.intentos}
              </button>
            ))}
          </div>
        ))}
        <button className="btn-link" onClick={onCerrar}>Cancelar</button>
      </div>
    </div>
  );
}

// `forzado` (5 faltas / descalificación): no se puede cerrar clickeando
// afuera ni hay "Cancelar" — hay que elegir quién entra. La única salida es
// si la banca está vacía (no hay a quién meter), ahí sí se puede seguir sin
// cambiar para no dejar la Mesa trabada sin salida.
// Mismo grid de botones grandes que "Editar quinteto"/"Convocados" (ver
// .selector-dorsal-grid en EquipoRoster.jsx) en vez de la lista angosta de
// filas de antes — un solo toque entra directo (acá no hace falta un paso
// de "confirmar", a diferencia de quinteto/convocados que sí son multi-
// selección). `modal-caja-cambio` le da el acento ROJO propio de un cambio
// (en vez del azul de siempre de selector-dorsal-btn), para que se lea de
// un vistazo que es un flujo distinto — mismo rojo que ya usan las
// acciones de falta, a propósito: "cambio" también corta el juego.
export function ModalCambio({ banca, onElegir, onCerrar, forzado }) {
  const sinBanca = banca.length === 0;
  const sePuedeCerrar = !forzado || sinBanca;
  return (
    <div className="modal-fondo" onClick={sePuedeCerrar ? onCerrar : undefined}>
      <div className="modal-caja modal-caja-cambio" onClick={(e) => e.stopPropagation()}>
        <h3>{forzado ? '⚠ Sustitución obligatoria' : '¿Quién entra?'}</h3>
        {forzado && <p className="mensaje-error">Llegó al límite de faltas y tiene que salir de la cancha — elegí quién entra.</p>}
        <div className="selector-dorsal-grid">
          {banca.map((j) => (
            <button key={j.id} type="button" className="selector-dorsal-btn" onClick={() => onElegir(j.id)}>
              <span className="dorsal-chip">{j.dorsal ?? '-'}</span>
              {j.nombre && <span className="selector-dorsal-nombre">{j.nombre}</span>}
            </button>
          ))}
          {sinBanca && <p className="texto-tenue">No hay jugadores en la banca.</p>}
        </div>
        {sePuedeCerrar && (
          <button className="btn-link" onClick={onCerrar}>{forzado ? 'Seguir sin cambiar (no hay banca)' : 'Cancelar'}</button>
        )}
      </div>
    </div>
  );
}

// Resumen para quien maneja la Mesa — la misma información que el
// Intertanto de la transmisión (puntos por cuarto + líderes, si hay
// nóminas) más la tabla completa por jugador.
// Marcador por cámara + "Preguntar quién anotó": cada +1/+2/+3 que llega de
// la cámara se ofrece acá con las jugadoras en cancha de ese equipo. Si no
// se elige a nadie en 15 s, se omite (los puntos ya sumaron al marcador).
export const SEGUNDOS_PARA_ASIGNAR = 15;
export function AvisoAnotacion({ pendiente, equipo, jugadoras, restantes, onAsignar, onOmitir }) {
  return (
    <div className="mv-anotacion" role="dialog" aria-label="¿Quién anotó?" style={{ '--color-equipo': equipo.color }}>
      <div className="mv-anotacion-cabeza">
        <strong>+{pendiente.puntos} {equipo.nombre}</strong>
        <span>¿Quién anotó? · se omite en {restantes}s</span>
      </div>
      <div className="mv-anotacion-jugadoras">
        {jugadoras.length === 0 && <span className="texto-tenue">No hay quinteto cargado para este equipo.</span>}
        {jugadoras.map((j) => (
          <button key={j.id} type="button" className="mv-anotacion-btn" onClick={() => onAsignar(j.id)}>
            <b>{j.dorsal ?? '–'}</b>{j.nombre && <span>{j.nombre}</span>}
          </button>
        ))}
      </div>
      <button type="button" className="btn-link" onClick={onOmitir}>Omitir (solo suma al marcador)</button>
    </div>
  );
}

export function ModalResumen({ partido, intertantoActivo, sinIntertanto, onAlternarIntertanto, onCerrar }) {
  const columnas = tablaPorPeriodo(partido);
  const lideres = lideresPartido(partido, ['pts', 'reb', 'ast', 'stl']);
  const { titulo, subtitulo } = tituloIntertanto(partido);
  const filaEquipo = (lado, equipo, total) => (
    <tr key={lado}>
      <th scope="row"><span className="resumen-punto" style={{ background: equipo.color }} />{equipo.nombre}</th>
      {columnas.map((c) => <td key={c.periodo} className={c[lado] == null ? 'texto-tenue' : ''}>{c[lado] ?? '–'}</td>)}
      <td className="resumen-total">{total}</td>
    </tr>
  );
  const nombreLider = (dato) => (dato?.sinNomina ? 'Sin nómina' : dato ? `#${dato.jugador.dorsal ?? '–'} ${dato.jugador.nombre || ''} · ${dato.valor}` : '—');
  return (
    <div className="modal-fondo" onClick={onCerrar}>
      <div className="modal-caja modal-resumen" onClick={(e) => e.stopPropagation()}>
        <div className="modal-resumen-cabecera">
          <div>
            <h3 style={{ margin: 0 }}>{titulo}</h3>
            <span className="texto-tenue">{subtitulo}</span>
          </div>
          <button type="button" className={intertantoActivo ? 'btn-peligro-suave' : 'btn-primario'} disabled={sinIntertanto && !intertantoActivo} title={sinIntertanto ? 'El intertanto está apagado en el diseño del marcador' : undefined} onClick={onAlternarIntertanto}>
            {intertantoActivo ? '■ Quitar de la transmisión' : '▶ Mostrar Intertanto en vivo'}
          </button>
        </div>
        <div className="resumen-tabla-scroll">
          <table className="resumen-cuartos">
            <thead>
              <tr><th />{columnas.map((c) => <th key={c.periodo}>{c.etiqueta}</th>)}<th>T</th></tr>
            </thead>
            <tbody>
              {filaEquipo('local', partido.equipoLocal, partido.ptsLocal)}
              {filaEquipo('visita', partido.equipoVisita, partido.ptsVisita)}
            </tbody>
          </table>
        </div>
        {hayNominas(partido) ? (
          <div className="resumen-lideres">
            {lideres.map((cat) => (
              <div key={cat.clave} className="resumen-lider">
                <span className="resumen-lider-cat">{cat.etiqueta}</span>
                <span>{nombreLider(cat.local)}</span>
                <span>{nombreLider(cat.visita)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="texto-tenue">Cargá las nóminas para ver líderes y estadísticas por jugador — sin nómina, el Intertanto muestra solo el marcador y los puntos por cuarto.</p>
        )}
        {hayNominas(partido) && <TablaEstadisticas equipoLocal={partido.equipoLocal} equipoVisita={partido.equipoVisita} />}
        <div className="fila-form" style={{ flexWrap: 'wrap' }}>
          <button className="btn-secundario" onClick={() => descargarCsv(partido)} title="Planilla para Excel o Google Sheets">⬇ Planilla (CSV)</button>
          <button className="btn-secundario" onClick={() => imprimirResumen(partido)} title="Se abre lista para imprimir o Guardar como PDF">🖨 PDF / imprimir</button>
          <button className="btn-secundario" style={{ marginLeft: 'auto' }} onClick={onCerrar}>Cerrar</button>
        </div>
      </div>
    </div>
  );
}

// Ventana flotante compartida para nómina y quinteto — el contenido real
// (EquipoRoster, en uno u otro modo) ya trae su propia tarjeta con título,
// así que acá solo se pone el fondo/tamaño del modal y el botón de cerrar.
export function ModalRoster({ onCerrar, children }) {
  return (
    <div className="modal-fondo" onClick={onCerrar}>
      <div className="modal-caja" onClick={(e) => e.stopPropagation()}>
        {children}
        <button className="btn-secundario" style={{ width: '100%', marginTop: 10 }} onClick={onCerrar}>Cerrar</button>
      </div>
    </div>
  );
}


// Buscador de equipo guardado para copiar su nómina — antes era un <select>
// plano con TODOS los equipos del usuario mezclados; un club con muchas
// categorías/ramas ("Cultura Sub-13 Femenino", "Cultura Sub-15 Masculino",
// etc.) se volvía imposible de navegar ahí. Acá se busca por nombre/
// categoría de texto libre, y se puede acotar más por rama/categoría en
// desplegables aparte. Si ninguno de los guardados es el que hace falta,
// "+ Crear equipo nuevo" arma uno (nombre + categoría + rama, igual que en
// "Equipos") y deja cargarle la nómina ahí mismo (dorsal solo o dorsal +
// nombre, misma lógica de siempre) antes de usarlo para el partido — ese
// equipo queda guardado de verdad, reusable después desde cualquier lado,
// no es algo temporal solo para hoy.
export function ModalElegirEquipo({ equipos, excluirIds, onUsar, onCerrar }) {
  const [creando, setCreando] = useState(false);
  const [nombreNuevo, setNombreNuevo] = useState('');
  const [categoriaNueva, setCategoriaNueva] = useState('');
  const [ramaNueva, setRamaNueva] = useState('');
  const [guardandoNuevo, setGuardandoNuevo] = useState(false);
  const [equipoNuevo, setEquipoNuevo] = useState(null);
  const [rosterNuevo, setRosterNuevo] = useState([]);
  const [error, setError] = useState('');

  const disponibles = equipos.filter((e) => !excluirIds.includes(e.id) && e.jugadores_count > 0);

  const crearEquipoNuevo = async (e) => {
    e.preventDefault();
    if (!nombreNuevo.trim()) return setError('Poné al menos el nombre del equipo');
    setError('');
    setGuardandoNuevo(true);
    try {
      const { equipo } = await api.crearEquipo({
        nombre: nombreNuevo.trim(),
        color: '#0a84ff',
        categoria: categoriaNueva.trim() || null,
        rama: ramaNueva || null,
      });
      setEquipoNuevo(equipo);
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardandoNuevo(false);
    }
  };

  return (
    <div className="modal-fondo" onClick={onCerrar}>
      <div className={`modal-caja mv-modal-elegir-equipo ${creando ? '' : 'sn-modal'}`} onClick={(e) => e.stopPropagation()}>
        {error && <p className="mensaje-error">{error}</p>}

        {!creando ? (
          <>
            <div className="sn-modal-cabeza">
              <h3>Elegir nómina guardada</h3>
              <button type="button" className="sn-cerrar" onClick={onCerrar} title="Cerrar">✕</button>
            </div>
            <SelectorNomina equipos={disponibles} onElegir={(e) => onUsar(e.id)} />

            <button type="button" className="btn-secundario" style={{ width: '100%', marginTop: 12 }} onClick={() => setCreando(true)}>
              + Crear equipo nuevo
            </button>
          </>
        ) : !equipoNuevo ? (
          <>
            <h3>Crear equipo nuevo</h3>
            <form className="fila-form" style={{ flexWrap: 'wrap' }} onSubmit={crearEquipoNuevo}>
              <input placeholder="Nombre del equipo" value={nombreNuevo} onChange={(ev) => setNombreNuevo(ev.target.value)} style={{ flex: 1, minWidth: 160 }} autoFocus />
              <input placeholder="Categoría (ej. Sub-15)" value={categoriaNueva} onChange={(ev) => setCategoriaNueva(ev.target.value)} style={{ maxWidth: 150 }} />
              <select value={ramaNueva} onChange={(ev) => setRamaNueva(ev.target.value)} style={{ maxWidth: 150 }}>
                <option value="">Rama (opcional)</option>
                <option value="femenino">Femenino</option>
                <option value="masculino">Masculino</option>
              </select>
              <button className="btn-secundario" type="submit" disabled={guardandoNuevo}>{guardandoNuevo ? 'Creando…' : 'Crear'}</button>
            </form>
            <button type="button" className="btn-link" onClick={() => setCreando(false)}>← Volver a buscar</button>
          </>
        ) : (
          <>
            {/* EquipoRoster ya trae su propio <h3>{equipo.nombre}</h3> —
                acá no hace falta otro título repitiendo lo mismo arriba. */}
            <EquipoRoster
              equipo={equipoNuevo}
              roster={rosterNuevo}
              seleccionable={false}
              onJugadorAgregado={(j) => setRosterNuevo((r) => [...r, j])}
              permitirEliminar
              onJugadorEliminado={(id) => setRosterNuevo((r) => r.filter((x) => x.id !== id))}
              permitirEditar
              onJugadorEditado={(actualizado) => setRosterNuevo((r) => r.map((x) => (x.id === actualizado.id ? actualizado : x)))}
            />
            <button
              type="button"
              className="btn-primario"
              style={{ width: '100%', marginTop: 12 }}
              disabled={rosterNuevo.length === 0}
              onClick={() => onUsar(equipoNuevo.id)}
            >
              Usar esta nómina para el partido
            </button>
          </>
        )}

        <button className="btn-link" style={{ marginTop: 10 }} onClick={onCerrar}>Cerrar</button>
      </div>
    </div>
  );
}


export function claseFaltas(faltas) {
  if (faltas >= 5) return 'critica';
  if (faltas >= 4) return 'alta';
  return '';
}

export function BotonDorsal({ jugador, color, variante = 'cancha', seleccionado, interactivo, onClick }) {
  const estilo = { background: color, borderColor: color, color: contrasteTexto(color) };
  return (
    <button
      type="button"
      className={`${variante === 'cancha' ? 'mv-oncourt-btn' : 'mv-banco-btn'} ${seleccionado ? 'seleccionado' : ''} ${jugador.descalificado ? 'bloqueado' : ''}`}
      style={estilo}
      onClick={interactivo ? () => onClick(jugador.id) : undefined}
      title={`#${jugador.dorsal ?? '-'} ${jugador.nombre}`}
    >
      <span className={variante === 'cancha' ? 'mv-oncourt-dorsal' : 'mv-banco-dorsal'}>#{jugador.dorsal ?? '-'}</span>
      {jugador.faltas > 0 && <span className={`mv-badge-faltas ${claseFaltas(jugador.faltas)}`}>{jugador.faltas}</span>}
    </button>
  );
}

export function VacanteDorsal() {
  return (
    <div className="mv-oncourt-btn vacante">
      <span className="mv-oncourt-dorsal">--</span>
    </div>
  );
}

// Pedido de tiempo muerto, en el borde externo de la caja de CADA equipo
// (antes vivía como un botón "TM Local/Visita" aparte, lejos del nombre del
// equipo) — muestra cuántos quedan (3 puntos) y a la vez es el botón para
// pedir uno. `destacado` lo resalta un rato justo después de pedirse.
export function BotonTimeout({ restantes, onClick, destacado }) {
  return (
    <button
      type="button"
      className={`mv-to-btn ${destacado ? 'destacado' : ''}`}
      disabled={restantes <= 0}
      onClick={onClick}
      title="Pedir tiempo muerto — descuenta uno y muestra MINUTO SOLICITADO en la transmisión un rato"
    >
      <span className="mv-to-btn-dots">
        {[0, 1, 2].map((i) => <span key={i} className={`mv-to-dot ${i < restantes ? 'lleno' : ''}`} />)}
      </span>
      <span className="mv-to-btn-etq">TM</span>
    </button>
  );
}

// Acciones que vibran en la tablet al tocarlas (confirmación sin mirar).
export const TIPOS_VIBRAR = new Set(['PUNTO', 'TIRO_LIBRE', 'FALTA', 'REBOTE', 'ASISTENCIA', 'ROBO', 'PERDIDA', 'TAPON', 'TIRO_FALLADO', 'TIMEOUT', 'SUSTITUCION', 'RELOJ_INICIAR', 'RELOJ_PAUSAR', 'DESHACER']);

export const PASO_RUEDA_SEGUNDOS = 5;
// Cuánto deltaY (px) de la rueda del mouse/trackpad hace falta acumular
// para que dispare un paso — un mouse con rueda "de a clicks" manda ±100
// por click (dispara enseguida), un trackpad manda de a poco y seguido (se
// va acumulando hasta juntar lo mismo).
export const ALTO_MUESCA_RUEDA_MOUSE = 40;

// Mantener apretado ▲/▼ repite el ajuste solo (arranca a los 380ms, después
// cada 110ms) — con un simple toque no alcanza para corregir varios
// segundos rápido en medio de un partido en vivo. Se probó antes una rueda
// para arrastrar con el dedo (mango que sube/baja y vuelve solo al
// centro) — resultó poco práctica al usarla de verdad (hay que calibrar la
// distancia del arrastre cada vez, en vez de un toque directo y previsible),
// así que quedan botones simples, con una animación de "pulso" más marcada
// al soltar para que se sienta más satisfactorio tocarlos.
export function useMantenerPulsado(callback) {
  const timeoutRef = useRef(null);
  const intervalRef = useRef(null);
  const detener = () => {
    clearTimeout(timeoutRef.current);
    clearInterval(intervalRef.current);
  };
  const empezar = (e) => {
    e.preventDefault();
    callback();
    timeoutRef.current = setTimeout(() => {
      intervalRef.current = setInterval(callback, 110);
    }, 380);
  };
  useEffect(() => detener, []);
  return { onPointerDown: empezar, onPointerUp: detener, onPointerLeave: detener, onPointerCancel: detener };
}

// Rueda de pulgar horizontal (como una ruedita de volumen vista de canto):
// arrastrar a la derecha suma y a la izquierda resta, 1 s cada PX_POR_SEGUNDO.
// − y + en los extremos ajustan de a 1 s (mantener apretado = repetir). Las
// barras de arriba muestran cuántos segundos se llevan movidos en este gesto.
export const PX_POR_SEGUNDO = 14;
export const BARRAS_RUEDA = 10;
export function PerillaReloj({ onAjustar }) {
  const arrastre = useRef(null);
  const limpiarRef = useRef(null);
  const [desplazamiento, setDesplazamiento] = useState(0);
  const [neto, setNeto] = useState(0);
  const ajustar = (paso) => {
    onAjustar(paso);
    setNeto((n) => n + paso);
    clearTimeout(limpiarRef.current);
    limpiarRef.current = setTimeout(() => setNeto(0), 1500);
  };
  useEffect(() => () => clearTimeout(limpiarRef.current), []);
  const menos = useMantenerPulsado(() => { ajustar(-1); setDesplazamiento((d) => d - PX_POR_SEGUNDO); });
  const mas = useMantenerPulsado(() => { ajustar(1); setDesplazamiento((d) => d + PX_POR_SEGUNDO); });
  const empezar = (e) => {
    arrastre.current = { x: e.clientX, acumulado: 0 };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const mover = (e) => {
    const a = arrastre.current;
    if (!a) return;
    const dx = e.clientX - a.x;
    a.x = e.clientX;
    a.acumulado += dx;
    setDesplazamiento((d) => d + dx);
    while (a.acumulado >= PX_POR_SEGUNDO) { ajustar(1); a.acumulado -= PX_POR_SEGUNDO; }
    while (a.acumulado <= -PX_POR_SEGUNDO) { ajustar(-1); a.acumulado += PX_POR_SEGUNDO; }
  };
  const soltar = () => { arrastre.current = null; };
  const teclado = (e) => {
    const paso = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
    if (!paso) return;
    e.preventDefault();
    ajustar(paso);
    setDesplazamiento((d) => d + paso * PX_POR_SEGUNDO);
  };
  return (
    <div className="mv-ruedita">
      <div className="mv-ruedita-medidor" aria-hidden="true">
        <div className="mv-ruedita-barras">
          {Array.from({ length: BARRAS_RUEDA }, (_, i) => (
            <span key={i} className={i < Math.abs(neto) ? 'on' : ''} style={{ height: `${30 + i * 7}%` }} />
          ))}
        </div>
        <span className="mv-ruedita-neto">{neto ? `${neto > 0 ? '+' : ''}${neto} s` : ''}</span>
      </div>
      <div className="mv-ruedita-caja">
        <button type="button" className="mv-ruedita-paso" aria-label="Restar un segundo" {...menos}>−</button>
        <div
          className="mv-ruedita-rodillo"
          tabIndex={0}
          aria-label="Rueda del reloj: deslizar a la derecha suma segundos, a la izquierda resta"
          title="Deslizá con el pulgar: a la derecha suma, a la izquierda resta"
          style={{ backgroundPositionX: `${desplazamiento}px` }}
          onPointerDown={empezar}
          onPointerMove={mover}
          onPointerUp={soltar}
          onPointerCancel={soltar}
          onKeyDown={teclado}
        />
        <button type="button" className="mv-ruedita-paso" aria-label="Sumar un segundo" {...mas}>+</button>
      </div>
    </div>
  );
}

export function RuedaReloj({ partido, corriendo, editando, minutosEdit, segundosEdit, onCambiarMinutos, onCambiarSegundos, onEmpezarEdicion, onConfirmarEdicion, onCancelarEdicion, onAjustar, onReiniciar }) {
  const segundos = Math.floor(useRelojVivo(partido) || 0);
  const [pulsoBoton, setPulsoBoton] = useState(null);
  const acumuladoRuedaRef = useRef(0);
  const pulsoTimeoutRef = useRef(null);
  const controlRef = useRef(null);
  const onAjustarRef = useRef(onAjustar);
  onAjustarRef.current = onAjustar;
  const editandoRef = useRef(editando);
  editandoRef.current = editando;

  const destellar = (lado) => {
    setPulsoBoton(lado);
    clearTimeout(pulsoTimeoutRef.current);
    pulsoTimeoutRef.current = setTimeout(() => setPulsoBoton(null), 220);
  };

  const subir = useMantenerPulsado(() => { onAjustar(PASO_RUEDA_SEGUNDOS); destellar('arriba'); });
  const bajar = useMantenerPulsado(() => { onAjustar(-PASO_RUEDA_SEGUNDOS); destellar('abajo'); });

  // Rueda de mouse/trackpad de verdad: girarla arriba de los botones ajusta
  // el reloj sin tener que tocar nada — cómodo en escritorio, además del
  // toque en celular/tablet. Va con addEventListener nativo (no onWheel de
  // React) para poder llamar preventDefault de verdad y que no se
  // scrollee la página al girarla arriba de la Mesa.
  useEffect(() => {
    const el = controlRef.current;
    if (!el) return undefined;
    const manejarRueda = (e) => {
      if (editandoRef.current) return;
      e.preventDefault();
      acumuladoRuedaRef.current += e.deltaY;
      while (acumuladoRuedaRef.current <= -ALTO_MUESCA_RUEDA_MOUSE) {
        onAjustarRef.current(PASO_RUEDA_SEGUNDOS);
        acumuladoRuedaRef.current += ALTO_MUESCA_RUEDA_MOUSE;
        destellar('arriba');
      }
      while (acumuladoRuedaRef.current >= ALTO_MUESCA_RUEDA_MOUSE) {
        onAjustarRef.current(-PASO_RUEDA_SEGUNDOS);
        acumuladoRuedaRef.current -= ALTO_MUESCA_RUEDA_MOUSE;
        destellar('abajo');
      }
    };
    el.addEventListener('wheel', manejarRueda, { passive: false });
    return () => el.removeEventListener('wheel', manejarRueda);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => clearTimeout(pulsoTimeoutRef.current), []);

  return (
    <div className="mv-rueda-reloj">
      {editando ? (
        <span className="mv-rueda-edit">
          <input
            type="number" inputMode="numeric" min="0" max="99" autoFocus
            value={minutosEdit}
            onChange={(e) => onCambiarMinutos(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))}
            onKeyDown={(e) => { if (e.key === 'Enter') onConfirmarEdicion(); if (e.key === 'Escape') onCancelarEdicion(); }}
            title="Minutos"
          />
          :
          <input
            type="number" inputMode="numeric" min="0" max="59"
            value={segundosEdit}
            onChange={(e) => onCambiarSegundos(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))}
            onKeyDown={(e) => { if (e.key === 'Enter') onConfirmarEdicion(); if (e.key === 'Escape') onCancelarEdicion(); }}
            title="Segundos"
          />
          <button type="button" className="mv-pts-edit-btn ok" title="Guardar" onClick={onConfirmarEdicion}>✓</button>
          <button type="button" className="mv-pts-edit-btn cancelar" title="Cancelar" onClick={onCancelarEdicion}>✕</button>
        </span>
      ) : (
        <button type="button" className={`mv-rueda-valor ${corriendo ? 'corriendo' : ''}`} onClick={onEmpezarEdicion} title="Tocar para escribir el minuto:segundo exacto">
          {formatearReloj(segundos)}
        </button>
      )}

      <div className="mv-rueda-fila" ref={controlRef} title="Mantener apretado para subir/bajar rápido — también funciona con la rueda del mouse">
        <button type="button" className="mv-pill mv-pill-reloj" onClick={() => onAjustar(-60)}>-1:00</button>
        <div className="mv-rueda-botones">
          <button type="button" className={`mv-rueda-btn ${pulsoBoton === 'arriba' ? 'pulso' : ''}`} title="Mantener para subir rápido — un toque suma 5s" {...subir}>▲</button>
          <button type="button" className={`mv-rueda-btn ${pulsoBoton === 'abajo' ? 'pulso' : ''}`} title="Mantener para bajar rápido — un toque resta 5s" {...bajar}>▼</button>
        </div>
        <PerillaReloj onAjustar={onAjustar} />
        <button type="button" className="mv-pill mv-pill-reloj" onClick={() => onAjustar(60)}>+1:00</button>
      </div>

      <button type="button" className="mv-pill" style={{ width: '100%' }} onClick={onReiniciar}>↺ Reiniciar</button>
    </div>
  );
}

// Piezas que leen el reloj interpolado: viven aparte para que el tic del reloj
// (hasta 10 por segundo en el último minuto) no vuelva a dibujar toda la Mesa.
export function RelojLectura({ partido, bocinaActiva }) {
  const relojVivo = useRelojVivo(partido);
  // Bocina al llegar a 0:00 el reloj de juego (fin de cuarto).
  const previoRef = useRef(null);
  useEffect(() => {
    const previo = previoRef.current;
    previoRef.current = relojVivo;
    if (bocinaActiva && previo > 0 && relojVivo <= 0) sonarBocina(1.2);
  }, [relojVivo, bocinaActiva]);
  return <span className={`mv-reloj-lectura ${partido.relojCorriendo ? 'corriendo' : ''}`}>{formatearRelojVivo(relojVivo)}</span>;
}

// Reloj de posesión (FIBA): 24 al cambiar la posesión, 14 tras falta/patada
// en campo de ataque. Corre con el reloj de juego.
export function Posesion24({ partido, onFijar }) {
  const posesionViva = useRelojPosesion(partido);
  return (
    <div className="mv-posesion24" aria-label="Reloj de posesión">
      <span className="mv-posesion24-etq">Posesión</span>
      <span className={`mv-posesion24-valor ${posesionViva < 5 ? 'alerta' : ''} ${partido.posesionCorriendo ? 'corriendo' : ''}`}>{formatearPosesion(posesionViva)}</span>
      <button type="button" className="mv-pill" onClick={() => onFijar(24)}>24</button>
      <button type="button" className="mv-pill" onClick={() => onFijar(14)}>14</button>
      <button type="button" className="mv-pill mv-pill-chico" title="Restar un segundo" onClick={() => onFijar(Math.max(0, Math.floor(posesionViva) - 1))}>−1</button>
      <button type="button" className="mv-pill mv-pill-chico" title="Sumar un segundo" onClick={() => onFijar(Math.min(24, Math.floor(posesionViva) + 1))}>+1</button>
    </div>
  );
}

// Corrección manual del marcador — para arreglar un error de carga sin
// tener que deshacer jugada por jugada. Solo acepta dígitos: se limpia todo
// lo que no sea número apenas se escribe, así nunca se puede mandar texto.
export function PuntosCorregibles({ valor, destacado, editando, valorEdit, onEmpezar, onCambiarValor, onConfirmar, onCancelar }) {
  if (editando) {
    return (
      <span className="mv-pts-edit">
        <input
          type="number"
          inputMode="numeric"
          min="0"
          max="999"
          autoFocus
          value={valorEdit}
          onChange={(e) => onCambiarValor(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onConfirmar();
            if (e.key === 'Escape') onCancelar();
          }}
        />
        <button type="button" className="mv-pts-edit-btn ok" title="Guardar" onClick={onConfirmar}>✓</button>
        <button type="button" className="mv-pts-edit-btn cancelar" title="Cancelar" onClick={onCancelar}>✕</button>
      </span>
    );
  }
  return (
    <span className="mv-pts-wrap">
      <h1 className={`mv-equipo-pts ${destacado ? 'mv-pts-pulso' : ''}`}>{valor}</h1>
      <button type="button" className="mv-pts-corregir" title="Corregir marcador" onClick={onEmpezar}>✎</button>
    </span>
  );
}

// Corrección manual de las faltas PERSONALES de un jugador — mismo patrón
// que PuntosCorregibles (lápiz → número → ✓/✕), para arreglar un error de
// carga (falta cargada al jugador equivocado, un toque de más) sin tener
// que deshacer jugada por jugada. Solo tiene sentido con un jugador puntual
// elegido — en juego rápido sin plantel no hay a quién corregirle nada acá.
export function FaltasCorregibles({ valor, editando, valorEdit, onEmpezar, onCambiarValor, onConfirmar, onCancelar }) {
  if (editando) {
    return (
      <span className="mv-faltas-edit">
        Faltas personales:
        <input
          type="number"
          inputMode="numeric"
          min="0"
          max="20"
          autoFocus
          value={valorEdit}
          onChange={(e) => onCambiarValor(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onConfirmar();
            if (e.key === 'Escape') onCancelar();
          }}
        />
        <button type="button" className="mv-pts-edit-btn ok" title="Guardar" onClick={onConfirmar}>✓</button>
        <button type="button" className="mv-pts-edit-btn cancelar" title="Cancelar" onClick={onCancelar}>✕</button>
      </span>
    );
  }
  return (
    <span className="mv-faltas-edit">
      Faltas personales: <strong>{valor}</strong>
      <button type="button" className="mv-pts-corregir" title="Corregir faltas personales" onClick={onEmpezar}>✎</button>
    </span>
  );
}

// Corrección manual de las faltas de EQUIPO del período (las que disparan
// el bonus, `partido.faltasPeriodoLocal/Visita` — ver el comentario junto a
// mv-scorebar más abajo) — mismo lápiz → número → ✓/✕ que las dos de
// arriba, pero compacto para convivir en la línea chica "F: N" del pie de
// cada caja de equipo en vez de ocupar una línea propia. `enBonus` agrega
// una clase CSS que resalta la caja (borde/texto de alerta) en cuanto llega
// a 4 (FIBA: penalización desde la 4ª falta de equipo del cuarto) — usa
// directamente `bonusLocal/bonusVisita` del backend.
export function FaltasEquipoCorregibles({ valor, enBonus, editando, valorEdit, onEmpezar, onCambiarValor, onConfirmar, onCancelar }) {
  if (editando) {
    return (
      <span className="mv-faltas-equipo-edit">
        F:
        <input
          type="number"
          inputMode="numeric"
          min="0"
          max="20"
          autoFocus
          value={valorEdit}
          onChange={(e) => onCambiarValor(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onConfirmar();
            if (e.key === 'Escape') onCancelar();
          }}
        />
        <button type="button" className="mv-pts-edit-btn ok" title="Guardar" onClick={onConfirmar}>✓</button>
        <button type="button" className="mv-pts-edit-btn cancelar" title="Cancelar" onClick={onCancelar}>✕</button>
      </span>
    );
  }
  return (
    <span className={`mv-faltas ${enBonus ? 'mv-faltas-bonus' : ''}`}>
      F: {valor}{enBonus ? ' · BONUS' : ''}
      <button type="button" className="mv-faltas-equipo-corregir" title="Corregir faltas de equipo" onClick={onEmpezar}>✎</button>
    </span>
  );
}

// Panel flotante de acciones — antes este bloque (prompt + grilla FIBA +
// Cambio) vivía fijo en la columna central de la Mesa todo el tiempo, aunque
// no hubiera nada elegido. Ahora aparece recién al elegir un jugador (o, en
// juego rápido sin plantel, al tocar "Acciones Local/Visita"), así la
// columna central queda con más lugar para el control de reloj/período.
// Centrado con fondo con blur (mv-panel-fondo), mismo lenguaje que el resto
// de los modales — antes quedaba anclado abajo de todo con position:fixed,
// y en pantallas donde la Mesa no llenaba el viewport entero (p. ej.
// pantalla completa con poco contenido) terminaba flotando lejos, ya
// desconectado visualmente de la Mesa. Se cierra solo apenas se registra
// una acción, con la ✕, o tocando afuera (mismo criterio que el resto de
// los modales).
//
// Las acciones quedan agrupadas en 3 secciones SIEMPRE visibles (tiro/
// juego/falta) — antes "FALTA" era un botón que había que tocar primero
// para recién ahí ver los tipos, así que cargar una falta pedía dos toques
// para decir lo mismo una sola vez. Ahora los 4 tipos están a la vista
// desde que se abre el panel, un solo toque alcanza.
export function PanelAcciones({ equipoNombre, equipoLogoUrl, jugadorSeleccionado, equipoActivoTieneRoster, onAccion, onCerrar, faltasProps }) {
  const deshabilitado = equipoActivoTieneRoster && !jugadorSeleccionado;

  const disparar = (tipo, extra) => {
    onAccion(tipo, extra);
    onCerrar();
  };

  return (
    <div className="mv-panel-fondo" onClick={onCerrar}>
      <div className="mv-panel-acciones" onClick={(e) => e.stopPropagation()}>
        <div className="mv-panel-acciones-header">
          <button type="button" className="mv-panel-cerrar" onClick={onCerrar} title="Cerrar">✕</button>
          <div className="mv-panel-titulo-wrap">
            {equipoLogoUrl && <img className="mv-panel-logo" src={equipoLogoUrl} alt="" />}
            <p className="mv-panel-titulo">Acciones {equipoNombre}</p>
            {jugadorSeleccionado ? (
              <p className="mv-prompt valido">#{jugadorSeleccionado.dorsal ?? '-'} {jugadorSeleccionado.nombre}</p>
            ) : equipoActivoTieneRoster ? (
              <p className="mv-prompt invalido">Seleccioná un jugador en cancha</p>
            ) : null}
          </div>
        </div>

        {jugadorSeleccionado && <FaltasCorregibles {...faltasProps} />}

        <p className="mv-seccion-titulo">Acciones de tiro</p>
        <div className="fiba-botones-grid">
          <button className="btn-fiba tiro" disabled={deshabilitado} onClick={() => disparar('TIRO_LIBRE')}>Tiro Libre</button>
          <button className="btn-fiba tiro" disabled={deshabilitado} onClick={() => disparar('PUNTO', { puntos: 2 })}>+2 PTS</button>
          <button className="btn-fiba tiro" disabled={deshabilitado} onClick={() => disparar('PUNTO', { puntos: 3 })}>+3 PTS</button>
          <button className="btn-fiba fallado" disabled={deshabilitado} onClick={() => disparar('TIRO_FALLADO', { puntos: 2 })}>2P fallado</button>
          <button className="btn-fiba fallado" disabled={deshabilitado} onClick={() => disparar('TIRO_FALLADO', { puntos: 3 })}>3P fallado</button>
        </div>

        <p className="mv-seccion-titulo">Acciones de juego</p>
        <div className="fiba-botones-grid">
          <button className="btn-fiba juego" disabled={deshabilitado} onClick={() => disparar('REBOTE', { tipoRebote: 'ofensivo' })}>REB OF</button>
          <button className="btn-fiba juego" disabled={deshabilitado} onClick={() => disparar('REBOTE', { tipoRebote: 'defensivo' })}>REB DEF</button>
          <button className="btn-fiba juego" disabled={deshabilitado} onClick={() => disparar('ASISTENCIA')}>AST</button>
          <button className="btn-fiba juego" disabled={deshabilitado} onClick={() => disparar('ROBO')}>ROBO</button>
          <button className="btn-fiba juego" disabled={deshabilitado} onClick={() => disparar('PERDIDA')}>PÉRDIDA</button>
          <button className="btn-fiba juego" disabled={deshabilitado} onClick={() => disparar('TAPON')}>TAPÓN</button>
        </div>

        <p className="mv-seccion-titulo">Acciones de falta</p>
        <div className="fiba-botones-grid">
          {TIPOS_FALTA.map((t) => (
            <button
              key={t.id}
              className="btn-fiba falta"
              disabled={t.sinJugador ? false : deshabilitado}
              onClick={() => disparar('FALTA', { tipoFalta: t.id, sinJugador: t.sinJugador })}
            >
              {t.etiqueta}
            </button>
          ))}
        </div>

        <button className="mv-btn-cambio" disabled={!jugadorSeleccionado} onClick={() => disparar('CAMBIO')}>⇄ Cambio</button>

        {/* Aviso de "hay más para abajo" — con los botones más cuadrados
            (ver .btn-fiba) el contenido no siempre entra sin scrollear, y el
            vidrio esmerilado del panel se confunde con el fondo detrás
            cuando el corte queda justo en el borde. position:sticky hace
            que solo se vea mientras falte contenido por scrollear — al
            llegar al final se funde sola, sin JS. */}
        <div className="mv-panel-fade" aria-hidden="true" />
      </div>
    </div>
  );
}

// Gestión avanzada: solo cambiar qué diseño usa el marcador — disparar
// nómina/estadísticas y copiar el enlace viven en la pantalla principal de
// la Mesa (ver más abajo), no hace falta abrir este panel para eso.
export function PanelEscenas({ escenas, disenos, onCambio }) {
  const cambiarDiseno = async (escena, disenoId) => {
    await api.actualizarEscena(escena.id, { diseno_id: disenoId });
    onCambio();
  };

  const escenaMarcador = escenas.find((e) => e.tipo === 'marcador');
  if (!escenaMarcador) return null;

  return (
    <div className="panel-jugadores">
      <h2>Gestión de escenas</h2>
      <div className="fila-form" style={{ background: 'rgba(10,132,255,.08)', borderRadius: 10, padding: '10px 12px' }}>
        <strong>🔗 Diseño del marcador</strong>
        <select
          value={escenaMarcador.diseno_id || ''}
          onChange={(ev) => cambiarDiseno(escenaMarcador, ev.target.value ? Number(ev.target.value) : null)}
          title="Diseño (colores/tipografía/opciones) que usa este marcador"
        >
          <option value="">Clásico (sin personalizar)</option>
          {disenos.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
        </select>
      </div>
    </div>
  );
}

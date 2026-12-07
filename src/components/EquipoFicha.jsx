import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { api, urlLogo } from '../api/client';
import SelectorLogo from './SelectorLogo';
import EquipoRoster from './EquipoRoster';
import SelectorNomina from './SelectorNomina';

// Resuelve un nombre de equipo escrito a mano contra la biblioteca ya
// guardada: si coincide EXACTO (sin importar mayúsculas) con un equipo que
// ya existe, lo reusa entero (mismo id/color/logo) — así no se duplica un
// equipo por un tipeo de mayúsculas. Si no hay coincidencia, recién ahí se
// crea en la base — no en cada tecla, solo cuando hace falta un id real.
export async function resolverOCrearEquipo({ nombre, color, logoUrl, categoria, rama, equipos }) {
  const limpio = (nombre || '').trim();
  if (!limpio) return null;
  const existente = equipos.find((e) => e.nombre.trim().toLowerCase() === limpio.toLowerCase());
  if (existente) return existente;
  const { equipo } = await api.crearEquipo({ nombre: limpio, color: color || '#0a84ff', logo_url: logoUrl || null, categoria: categoria || null, rama: rama || null });
  return equipo;
}

// Lista fija de categorías (las que usa el club siempre) + cualquier otra
// que el usuario ya haya tipeado antes en algún equipo guardado — así una
// categoría "nueva" que se agregó una vez queda disponible para elegir de
// nuevo después, sin necesidad de una tabla aparte en el backend (categoria
// es una columna de texto libre, ver routes/equipos.js). El escape hatch
// "+ Agregar categoría nueva" sigue estando siempre, para la primera vez.
const CATEGORIAS_FIJAS = ['Sub-9', 'Sub-11', 'Sub-15', 'Sub-17-18'];
function categoriasDisponibles(equipos) {
  const extra = Array.from(new Set((equipos || []).map((e) => e.categoria).filter(Boolean)))
    .filter((c) => !CATEGORIAS_FIJAS.includes(c))
    .sort((a, b) => a.localeCompare(b));
  return [...CATEGORIAS_FIJAS, ...extra];
}

const RAMA_OPCIONES_EQUIPO = [
  { value: '', label: 'Sin especificar' },
  { value: 'femenino', label: 'Femenino' },
  { value: 'masculino', label: 'Masculino' },
];

// Paleta acotada de tonos para el color del equipo — mostrar el código hex
// no le sirve a nadie acá, alcanza con poder tocar un tono y verlo asignado.
// "Otro tono" queda como una rueda de color nativa, pero sin exponer el
// código en ningún lado: es solo para el caso de necesitar algo fuera de
// la paleta (el color de la camiseta de un club puntual, por ejemplo).
const PALETA_COLORES_EQUIPO = [
  '#0a84ff', '#ff3b30', '#34c759', '#ff9500', '#ffd60a', '#af52de',
  '#ff2d55', '#5ac8fa', '#30d158', '#a2845e', '#8e8e93', '#1c1c1e',
];

function SelectorColorEquipo({ color, onChange }) {
  return (
    <div className="selector-color-equipo">
      <span className="selector-color-equipo-actual" style={{ background: color }} title="Color actual del equipo" />
      <div className="selector-color-equipo-paleta">
        {PALETA_COLORES_EQUIPO.map((c) => (
          <button
            key={c}
            type="button"
            className={`selector-color-equipo-swatch ${c.toLowerCase() === (color || '').toLowerCase() ? 'activo' : ''}`}
            style={{ background: c }}
            onClick={() => onChange(c)}
            title="Elegir este color"
          />
        ))}
        <label className="selector-color-equipo-mas" title="Elegir otro tono">
          🎨
          <input type="color" value={color} onChange={(e) => onChange(e.target.value)} />
        </label>
      </div>
    </div>
  );
}

// Categoría/rama en la etiqueta de un equipo guardado ("Sub-15 · Femenino —
// Halcones") — sin esto, dos planteles del mismo club en categorías
// distintas se ven idénticos en el desplegable y la única forma de saber
// cuál es cuál es probarlos uno por uno (ver copiarNominaDesde más abajo:
// antes esto hacía que la nómina fuera acumulando planteles mezclados).
function etiquetaEquipoGuardado(e) {
  const detalle = [e.categoria, e.rama === 'femenino' ? 'Femenino' : e.rama === 'masculino' ? 'Masculino' : null]
    .filter(Boolean)
    .join(' · ');
  return `${detalle ? `${detalle} — ` : ''}${e.nombre}`;
}

// Sugiere un logo de la biblioteca cuyo nombre contiene (o está contenido
// en) el nombre tipeado — best-effort, siempre se puede cambiar a mano.
export function sugerirLogoUrl(nombre, logos) {
  const limpio = (nombre || '').trim().toLowerCase();
  if (!limpio) return '';
  const encontrado = logos.find((l) => {
    const n = (l.nombre || '').trim().toLowerCase();
    return n && (n.includes(limpio) || limpio.includes(n));
  });
  return encontrado ? urlLogo(encontrado.filename) : '';
}

// Ficha de equipo para "Personalizar diseño → Equipos": un solo campo de
// nombre con autocompletado nativo (datalist) contra los equipos ya
// guardados, en vez de elegir "existente" o "nuevo" por separado — no hace
// falta que el equipo ya exista de antes. El equipo se resuelve (matchea o
// crea) solo, sin un botón de "confirmar": alcanza con activar el toggle de
// nómina, o con pasar a "Juego en vivo" sin haber tocado nada. Expone
// `obtener()` por ref para que la pantalla que lo contiene pueda resolverlo
// recién al armar el partido si el usuario no lo hizo antes a mano. El
// quinteto inicial NO se elige acá — eso pasó a la Mesa de control, donde
// se puede volver a ajustar en cualquier momento (p. ej. al empezar cada
// cuarto).
//
// `equipoActivo` (opcional) siembra el estado inicial con el equipo REAL que
// ya está jugando el partido activo de este diseño (si lo hay) — así, al
// reabrir el diseño, esta ficha no vuelve a mostrar "Local"/"Visita" en
// blanco sino el nombre/color/logo que el usuario ya había cargado.
// `onCambio` avisa en cada tecla (nombre/color/logo) para que la vista
// previa combinada se actualice al toque, con los datos reales.
const EquipoFicha = forwardRef(function EquipoFicha({ titulo, valorDefecto, equipoActivo, equipos, logos, onLogoSubido, onEquipoCreado, onCambio, permitirCambiarEquipo = false }, ref) {
  const [nombre, setNombre] = useState(equipoActivo?.nombre || valorDefecto);
  const [color, setColor] = useState(equipoActivo?.color || '#0a84ff');
  const [logoUrl, setLogoUrl] = useState(equipoActivo?.logo_url || '');
  // Código corto (CHI, USA — se carga en "Equipos", ver CampoCodigo en
  // Equipos.jsx) — acá solo se PROPAGA el del equipo elegido/activo hacia
  // la vista previa (onCambio); esta ficha no tiene un input propio para
  // editarlo, eso vive en la página Equipos.
  const [codigo, setCodigo] = useState(equipoActivo?.codigo || '');
  const [logoTocado, setLogoTocado] = useState(Boolean(equipoActivo?.logo_url));
  const [categoria, setCategoria] = useState(equipoActivo?.categoria || '');
  const [rama, setRama] = useState(equipoActivo?.rama || '');
  // Si el equipo activo ya trae una categoría que NO está en la lista fija
  // ni en la de otros equipos guardados (poco probable, pero posible si se
  // cargó por API o en otro momento), el selector de abajo arranca en modo
  // "categoría personalizada" con ese valor ya escrito, en vez de perderlo.
  const [categoriaPersonalizada, setCategoriaPersonalizada] = useState(
    () => Boolean(equipoActivo?.categoria) && !categoriasDisponibles(equipos).includes(equipoActivo.categoria)
  );
  const [equipoId, setEquipoId] = useState(equipoActivo?.id || null);
  const [roster, setRoster] = useState([]);
  const [error, setError] = useState('');
  const [resolviendo, setResolviendo] = useState(false);
  // 'sin' | 'nueva' | 'existente' — apagado ('sin') por defecto (juego
  // rápido sin plantel); pasa solo a 'nueva' si el equipo elegido ya tenía
  // jugadores cargados de antes, o a mano con los radios de abajo.
  const [modoNomina, setModoNomina] = useState('sin');
  // Equipo elegido como origen para "Elegir de los equipos guardados" — se
  // copia su plantel (dorsal+nombre) al equipo de ESTA ficha, ver
  // copiarNominaDesde. Útil cuando ya existe un plantel cargado en otro
  // equipo guardado (otra categoría/rama del mismo club, por ejemplo) y no
  // tiene sentido volver a tipearlo.
  const [equipoOrigenId, setEquipoOrigenId] = useState('');
  // Ventana grande para elegir: 'equipo' (equipo guardado) o 'nomina' (copiar su nómina).
  const [selectorAbierto, setSelectorAbierto] = useState(null);
  const [copiandoNomina, setCopiandoNomina] = useState(false);
  // "Solo para este partido": los jugadores que se agreguen MIENTRAS este
  // toggle esté prendido no se guardan en el plantel reusable del equipo —
  // quedan atados nada más a este partido puntual (invitados, suplentes de
  // una fecha, etc.), ver flushTemporales.
  const [nominaTemporal, setNominaTemporal] = useState(false);

  // Si ya arrancamos con un equipo activo (partido en curso), traemos su
  // nómina de una — así "Agregar nómina" ya aparece prendido si corresponde.
  // Estos jugadores ya están guardados de verdad (vienen de la base), a
  // diferencia de los que se agreguen acá abajo mientras se arma el diseño.
  useEffect(() => {
    if (!equipoActivo?.id) return;
    let activo = true;
    api.listarJugadores(equipoActivo.id).then(({ jugadores }) => {
      if (!activo) return;
      setRoster(jugadores);
      if (jugadores.length > 0) setModoNomina('nueva');
    }).catch(() => {});
    return () => { activo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [equipoActivo?.id]);

  // Mientras se arma el diseño, un jugador nuevo NO se guarda en la base al
  // tipearlo — antes cualquier nombre tipeado acá quedaba enseguida como
  // parte permanente del equipo reusable, aunque solo fuera la nómina de un
  // partido suelto de hoy. Ahora queda solo en memoria (marcado "pendiente")
  // hasta que el usuario lo guarda a propósito (guardarNominaPendiente) o
  // hasta que hace falta de verdad para jugar (obtener(), al entrar a
  // "Juego en vivo" — recién ahí la Mesa de control necesita ids reales).
  // `nominaTemporal` (ver el toggle de abajo) marca cada jugador agregado
  // MIENTRAS está prendido como "solo para este partido" — ver
  // flushTemporales más abajo, la diferencia real está en CUÁNDO y CÓMO se
  // guardan, no acá. Solo arma y devuelve el objeto pendiente — NO toca
  // `roster` acá: quien agrega de verdad a la lista es `onJugadorAgregado`
  // (EquipoRoster ya lo llama con lo que le devuelva esta función). Antes
  // acá también se hacía un setRoster propio, así que cada jugador quedaba
  // agregado DOS veces.
  const agregarJugadorLocal = async (datos) => ({
    id: `pendiente-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    ...datos,
    pendiente: true,
    temporal: nominaTemporal,
  });

  // Recibe el equipo YA resuelto (en vez de leer equipoId del estado) para
  // no pisarse con React: si a este mismo llamado le tocó resolver() recién
  // ahora, el estado todavía no terminó de actualizarse en este render.
  // Los pendientes TEMPORALES ("solo para este partido") NO se guardan acá
  // — todavía no existe el partido (esto corre ANTES de crearlo, ver
  // prepararPartido en Disenos.jsx) y guardarlos como jugador normal del
  // equipo sería justo lo que se quiere evitar. Quedan pendientes hasta
  // flushTemporales, ya con el partido creado.
  const flushNominaPendiente = async (equipo, rosterActual) => {
    const pendientes = rosterActual.filter((j) => j.pendiente && !j.temporal);
    for (const p of pendientes) {
      const { jugador } = await api.crearJugador(equipo.id, { nombre: p.nombre, dorsal: p.dorsal });
      setRoster((r) => r.map((x) => (x.id === p.id ? jugador : x)));
    }
  };

  // Guarda los pendientes TEMPORALES una vez que el partido ya existe —
  // quedan en la base (mismas jugadas/estadísticas que cualquier jugador)
  // pero marcados `temporal` + atados a ESE partido_id, así que nunca
  // aparecen en el plantel reusable del equipo ni en partidos futuros (ver
  // GET /equipos/:id/jugadores y cargarRoster en el backend).
  const flushTemporales = async (partidoId) => {
    const equipo = equipoId ? { id: equipoId } : null;
    if (!equipo) return;
    const pendientes = roster.filter((j) => j.pendiente && j.temporal);
    for (const p of pendientes) {
      const { jugador } = await api.crearJugador(equipo.id, { nombre: p.nombre, dorsal: p.dorsal, temporal: true, partido_id: partidoId });
      setRoster((r) => r.map((x) => (x.id === p.id ? jugador : x)));
    }
  };

  const [guardandoNomina, setGuardandoNomina] = useState(false);
  const guardarNominaPendiente = async () => {
    if (!roster.some((j) => j.pendiente && !j.temporal)) return;
    setGuardandoNomina(true);
    setError('');
    try {
      const equipo = equipoId ? { id: equipoId } : await resolver();
      if (!equipo) return;
      await flushNominaPendiente(equipo, roster);
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardandoNomina(false);
    }
  };

  // Una vez que `equipoId` queda enganchado a un equipo real (por
  // `equipoActivo`, o porque `resolver()` lo creó/matcheó la primera vez),
  // NUNCA se vuelve a soltar solo — cualquier cosa que se tipee después es
  // una EDICIÓN de ese mismo equipo (ver el guardado más abajo), nunca un
  // cambio de cuál equipo es. Antes, si el texto tipeado llegaba a coincidir
  // por casualidad con el nombre de OTRO equipo ya guardado (algo viejo de
  // hace semanas, sin ninguna relación con el partido actual), esto
  // desenganchaba en silencio el equipo REAL en juego y lo reemplazaba por
  // ese otro — perdiendo el vínculo con la Mesa/transmisión que ya estaban
  // mirando ese equipo. Elegir un equipo DISTINTO ya guardado es una acción
  // que ahora solo puede pasar antes de que haya un equipoId (ver
  // resolver()), nunca como efecto secundario de escribir.

  const cambiarNombre = (valor) => {
    setNombre(valor);
    if (!logoTocado) setLogoUrl(sugerirLogoUrl(valor, logos));
  };

  // Deja este equipo YA resuelto como el vinculado a la ficha (nombre,
  // color, logo, y su nómina guardada) — compartido entre resolver() (match
  // por nombre tipeado, o crea uno nuevo) y elegirEquipoGuardado (el
  // desplegable de abajo, elegido a propósito de una lista en vez de
  // adivinado por el texto).
  const aplicarEquipo = async (equipo) => {
    onEquipoCreado(equipo);
    setNombre(equipo.nombre);
    setColor(equipo.color || color);
    setLogoUrl(equipo.logo_url || '');
    setCodigo(equipo.codigo || '');
    setCategoria(equipo.categoria || '');
    setRama(equipo.rama || '');
    setCategoriaPersonalizada(Boolean(equipo.categoria) && !categoriasDisponibles(equipos).includes(equipo.categoria));
    setEquipoId(equipo.id);
    const { jugadores } = await api.listarJugadores(equipo.id);
    setRoster(jugadores);
    if (jugadores.length > 0) setModoNomina('nueva');
    return equipo;
  };

  const resolver = async () => {
    setError('');
    setResolviendo(true);
    try {
      // La prop `equipos` se cargó una sola vez al abrir esta pantalla y
      // puede haber quedado vieja (otra pestaña, u otro diseño resuelto
      // antes en esta misma sesión) — sin pedirla de nuevo acá, un "Local"/
      // "Visita" que YA existía no se encontraba y se creaba un duplicado
      // cada vez, así que la lista de equipos sueltos crecía sin parar.
      const equiposFrescos = await api.listarEquipos().then((d) => d.equipos).catch(() => equipos);
      const equipo = await resolverOCrearEquipo({ nombre: nombre || valorDefecto, color, logoUrl, categoria, rama, equipos: equiposFrescos });
      if (!equipo) return null;
      return await aplicarEquipo(equipo);
    } catch (err) {
      setError(err.message);
      throw err;
    } finally {
      setResolviendo(false);
    }
  };

  // Desplegable "Elegir equipo guardado": mismo resultado que tipear un
  // nombre que matchea exacto (trae nombre/color/logo/nómina reales), pero
  // explícito — sin depender de acertarle a mayúsculas/tildes, y visible de
  // entrada como una lista en vez de un match silencioso. Solo tiene efecto
  // ANTES de que haya un equipoId enganchado (mismo criterio que
  // resolverOCrearEquipo): una vez en juego, cambiar de equipo desde acá se
  // desactiva para no desenganchar sin querer el que ya está en la Mesa.
  const elegirEquipoGuardado = async (idTexto) => {
    const id = Number(idTexto);
    if (!id) return;
    const equipo = equipos.find((e) => e.id === id);
    if (!equipo) return;
    setError('');
    setResolviendo(true);
    try {
      await aplicarEquipo(equipo);
    } catch (err) {
      setError(err.message);
    } finally {
      setResolviendo(false);
    }
  };

  // Desengancha esta ficha del equipo que tenía vinculado, volviendo al
  // estado "en blanco" de antes de resolver() — recién ahí vuelve a
  // aparecer el desplegable "Elegir equipo guardado" de arriba y se puede
  // tipear un nombre nuevo sin que termine editando el equipo anterior.
  // Gateado por `permitirCambiarEquipo` (ver el botón más abajo): fuera del
  // flujo de "Empezar partido nuevo" no tiene sentido mostrarlo — el
  // equipo de un partido en curso no debería poder soltarse por accidente.
  const desvincularEquipo = () => {
    setEquipoId(null);
    setNombre(valorDefecto);
    setColor('#0a84ff');
    setLogoUrl('');
    setLogoTocado(false);
    setCodigo('');
    setCategoria('');
    setRama('');
    setCategoriaPersonalizada(false);
    setRoster([]);
    setModoNomina('sin');
    setEquipoOrigenId('');
    setNominaTemporal(false);
    setError('');
  };

  // Mientras haya un equipo vinculado, cualquier edición (nombre, color,
  // logo) se guarda en ESE MISMO equipo — antes, si el nombre tipeado ya
  // coincidía con uno existente, `resolver()` devolvía el equipo viejo tal
  // cual y cambiar el color o el logo no se guardaba NUNCA. Si el partido ya
  // está en curso, el cambio llega a la transmisión al instante (el backend
  // empuja un 'estado' nuevo al guardar, ver PUT /equipos/:id).
  const guardarEquipo = async () => {
    if (!equipoId) return;
    const limpio = nombre.trim();
    if (!limpio) return;
    try {
      const { equipo } = await api.actualizarEquipo(equipoId, { nombre: limpio, color, logo_url: logoUrl || null, categoria: categoria || null, rama: rama || null });
      onEquipoCreado(equipo);
    } catch (err) {
      setError(err.message);
    }
  };
  const temporizadorGuardadoRef = useRef(null);
  const primerGuardoRef = useRef(true);
  useEffect(() => {
    if (primerGuardoRef.current) { primerGuardoRef.current = false; return; }
    if (!equipoId) return;
    temporizadorGuardadoRef.current = setTimeout(guardarEquipo, 500);
    return () => clearTimeout(temporizadorGuardadoRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [equipoId, nombre, color, logoUrl, categoria, rama]);

  // La vista previa combinada refleja al instante lo que se está tipeando o
  // eligiendo acá (nombre, color, logo), sin esperar a que se guarde nada.
  useEffect(() => {
    onCambio?.({ nombre: nombre || valorDefecto, color, logo_url: logoUrl || null, codigo: codigo || null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nombre, color, logoUrl, codigo]);

  // Elegir "Nómina nueva" o "Elegir de los equipos guardados" es lo único
  // que hace falta para que el equipo quede resuelto — si todavía no había
  // match ni se había creado, se resuelve acá mismo, sin un botón de
  // "confirmar" aparte. "Sin nómina" no necesita ningún equipo resuelto
  // (podés dejarlo así hasta último momento).
  const elegirModoNomina = async (modo) => {
    setError('');
    setModoNomina(modo);
    if (modo === 'sin' || equipoId) return;
    try {
      await resolver();
    } catch {
      // el error ya quedó mostrado por resolver()
    }
  };

  // "Elegir de los equipos guardados": copia el plantel completo (dorsal +
  // nombre) del equipo elegido AL equipo de esta ficha — queda como nómina
  // propia, editable independiente de ahí en más (ver POST /equipos/:id/
  // copiar-nomina). Útil cuando el plantel ya está cargado en otro equipo
  // guardado (otra categoría/rama del mismo club, por ejemplo) y no tiene
  // sentido volver a tipearlo a mano. El backend REEMPLAZA la nómina actual
  // por la del origen elegido (protegiendo jugadores con jugadas ya
  // registradas) y devuelve la lista completa y final — por eso acá se
  // reemplaza el estado entero (`setRoster(jugadores)`), no se le suma. Antes
  // sumaba sin más, así que elegir varios equipos de origen (por ejemplo
  // probando cuál era la categoría/rama correcta) iba acumulando planteles
  // mezclados sin ningún tope.
  const copiarNominaDesde = async (idTexto) => {
    const id = Number(idTexto);
    if (!id || !equipoId) return;
    setEquipoOrigenId(idTexto);
    setError('');
    setCopiandoNomina(true);
    try {
      const { jugadores } = await api.copiarNomina(equipoId, id);
      setRoster(jugadores);
    } catch (err) {
      setError(err.message);
    } finally {
      setCopiandoNomina(false);
    }
  };

  useImperativeHandle(ref, () => ({
    // Carga un equipo guardado por id (cruces guardados de "Juego en vivo").
    async elegir(id) { await elegirEquipoGuardado(String(id)); },
    // Arrancar "Juego en vivo" es justo el momento en que la Mesa de
    // control necesita jugadores con id real — acá (y solo acá, si el
    // usuario no guardó la nómina a mano antes) es cuando lo pendiente pasa
    // a guardado de verdad.
    async obtener() {
      const equipo = equipoId ? { id: equipoId } : await resolver();
      if (!equipo) return null;
      await flushNominaPendiente(equipo, roster);
      return { id: equipo.id };
    },
    // Fuerza a guardar YA lo que esté tipeado/elegido, sin esperar los
    // 500ms de quietud — se llama justo antes de crear/retomar el partido
    // en "Juego en vivo", para cerrar cualquier ventana donde Mesa o el
    // marcador real pudieran quedar mostrando un nombre/color/logo viejo
    // por una carrera contra el guardado en segundo plano.
    async guardarAhora() {
      if (temporizadorGuardadoRef.current) clearTimeout(temporizadorGuardadoRef.current);
      await guardarEquipo();
    },
    // Recién con el partido ya creado (ver prepararPartido en Disenos.jsx)
    // se pueden guardar los pendientes "solo para este partido" — hasta acá
    // se quedaban en memoria porque no había todavía un partido_id real al
    // que atarlos.
    flushTemporales,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [equipoId, nombre, color, logoUrl, categoria, rama, roster]);

  return (
    <div className="tarjeta">
      <h3 className="fila-form" style={{ margin: 0, justifyContent: 'space-between' }}>
        {titulo}
        {equipoId && permitirCambiarEquipo && (
          <button type="button" className="btn-link" style={{ fontSize: 13 }} onClick={desvincularEquipo}>
            ↺ Elegir otro equipo
          </button>
        )}
      </h3>
      {error && <p className="mensaje-error">{error}</p>}

      {selectorAbierto && (
        <div className="modal-fondo" onClick={() => setSelectorAbierto(null)}>
          <div className="modal-caja sn-modal" onClick={(ev) => ev.stopPropagation()}>
            <div className="sn-modal-cabeza">
              <h3>{selectorAbierto === 'equipo' ? `${titulo}: elegir equipo guardado` : `${titulo}: copiar nómina`}</h3>
              <button type="button" className="sn-cerrar" onClick={() => setSelectorAbierto(null)} title="Cerrar">✕</button>
            </div>
            <SelectorNomina
              equipos={selectorAbierto === 'equipo' ? equipos : equipos.filter((e) => e.id !== equipoId && e.jugadores_count > 0)}
              elegidoId={selectorAbierto === 'nomina' ? Number(equipoOrigenId) || null : null}
              onElegir={(e) => {
                const modo = selectorAbierto;
                setSelectorAbierto(null);
                if (modo === 'equipo') elegirEquipoGuardado(String(e.id));
                else copiarNominaDesde(String(e.id));
              }}
            />
          </div>
        </div>
      )}

      {!equipoId && equipos.length > 0 && (
        <div className="sn-abrir-fila">
          <button type="button" className="btn-secundario" disabled={resolviendo} onClick={() => setSelectorAbierto('equipo')}>📋 Elegir equipo guardado ({equipos.length})</button>
          <span className="texto-tenue" style={{ fontSize: 12 }}>o escribí un nombre nuevo abajo</span>
        </div>
      )}

      <div className="fila-form" style={{ flexWrap: 'wrap' }}>
        <input
          value={nombre}
          onChange={(e) => cambiarNombre(e.target.value)}
          placeholder={valorDefecto}
          style={{ flex: 1, minWidth: 160 }}
        />
        <SelectorLogo categoria="normal" logos={logos} value={logoUrl} onChange={(v) => { setLogoUrl(v); setLogoTocado(true); }} onLogoSubido={onLogoSubido} />
      </div>

      <SelectorColorEquipo color={color} onChange={setColor} />

      <div className="fila-form" style={{ flexWrap: 'wrap' }}>
        {categoriaPersonalizada ? (
          <label style={{ flex: 1, minWidth: 160 }}>
            Categoría nueva
            <span className="fila-form" style={{ margin: 0 }}>
              <input
                value={categoria}
                onChange={(e) => setCategoria(e.target.value)}
                placeholder="p. ej. Sub-13"
                style={{ flex: 1 }}
                autoFocus
              />
              <button type="button" className="btn-link" onClick={() => setCategoriaPersonalizada(false)}>Elegir de la lista</button>
            </span>
          </label>
        ) : (
          <label style={{ flex: 1, minWidth: 160 }}>
            Categoría
            <select
              value={categoria}
              onChange={(e) => {
                if (e.target.value === '__nueva__') { setCategoriaPersonalizada(true); setCategoria(''); return; }
                setCategoria(e.target.value);
              }}
            >
              <option value="">Sin especificar</option>
              {categoriasDisponibles(equipos).map((c) => <option key={c} value={c}>{c}</option>)}
              <option value="__nueva__">+ Agregar categoría nueva…</option>
            </select>
          </label>
        )}
        <label style={{ flex: 1, minWidth: 140 }}>
          Rama
          <select value={rama} onChange={(e) => setRama(e.target.value)}>
            {RAMA_OPCIONES_EQUIPO.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      </div>

      <div className="modo-nomina-selector">
        <label>
          <input type="radio" name={`nomina-${titulo}`} checked={modoNomina === 'sin'} disabled={resolviendo} onChange={() => elegirModoNomina('sin')} />
          Sin nómina
        </label>
        <label>
          <input type="radio" name={`nomina-${titulo}`} checked={modoNomina === 'nueva'} disabled={resolviendo} onChange={() => elegirModoNomina('nueva')} />
          {resolviendo && modoNomina === 'nueva' ? 'Preparando…' : 'Nómina nueva'}
        </label>
        <label>
          <input type="radio" name={`nomina-${titulo}`} checked={modoNomina === 'existente'} disabled={resolviendo} onChange={() => elegirModoNomina('existente')} />
          Elegir de los equipos guardados
        </label>
      </div>

      {modoNomina === 'existente' && equipoId && (
        <div className="sn-abrir-fila">
          <button type="button" className="btn-secundario" disabled={copiandoNomina} onClick={() => setSelectorAbierto('nomina')}>
            📋 {equipoOrigenId ? `Nómina de: ${etiquetaEquipoGuardado(equipos.find((e) => e.id === Number(equipoOrigenId)) || { nombre: '…' })}` : 'Ver nóminas disponibles'}
          </button>
          <span className="texto-tenue" style={{ fontSize: 12 }}>
            Elegir un equipo acá reemplaza la nómina de abajo por la suya — no se van sumando.
          </span>
        </div>
      )}

      {modoNomina !== 'sin' && equipoId && (
        <>
          <label className="toggle-switch" title="Los jugadores que agregues mientras esto está prendido no quedan en el plantel del equipo — se usan una sola vez, solo para este partido.">
            <input type="checkbox" checked={nominaTemporal} onChange={(e) => setNominaTemporal(e.target.checked)} />
            Nueva nómina solo para este partido (no se guarda en el equipo)
          </label>
          <EquipoRoster
            equipo={{ id: equipoId, nombre }}
            roster={roster}
            seleccionable={false}
            onJugadorAgregado={(j) => setRoster((r) => [...r, j])}
            onAgregarJugador={agregarJugadorLocal}
            permitirEliminar
            onJugadorEliminado={(id) => setRoster((r) => r.filter((x) => x.id !== id))}
            permitirEditar
            onJugadorEditado={(actualizado) => setRoster((r) => r.map((x) => (x.id === actualizado.id ? actualizado : x)))}
          />
          {roster.some((j) => j.pendiente && !j.temporal) && (
            <div className="fila-form" style={{ marginTop: -12 }}>
              <span className="texto-tenue">
                Sin guardar todavía — se guarda sola al empezar "Juego en vivo", o guardala ahora si querés reusar este plantel más adelante.
              </span>
              <button type="button" className="btn-secundario btn-chico" disabled={guardandoNomina} onClick={guardarNominaPendiente}>
                {guardandoNomina ? 'Guardando…' : '💾 Guardar nómina ahora'}
              </button>
            </div>
          )}
          {roster.some((j) => j.pendiente && j.temporal) && (
            <p className="texto-tenue" style={{ margin: '-8px 0 0', fontSize: 12 }}>
              Los jugadores marcados "solo por hoy" se usan nada más en este partido — nunca quedan en el plantel del equipo.
            </p>
          )}
        </>
      )}
    </div>
  );
});

export default EquipoFicha;

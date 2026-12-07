import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, getToken } from '../api/client';
import { crearSocket } from '../socket';
import EquipoRoster from '../components/EquipoRoster';
import PanelMarcadorCamara from '../components/PanelMarcadorCamara';
import { sonarBocina } from './mesaAyudas';
import { useTecladoMesa, leerTeclado, ConfigTeclado } from './mesaTeclado';
import {
  TEMAS_MESA,
  TIPOS_MESA,
  MODOS_TABLET,
  etiquetaPeriodo,
  PERIODOS_DISPONIBLES,
  useDestaque,
  ModalTiroLibre,
  ModalCambio,
  SEGUNDOS_PARA_ASIGNAR,
  AvisoAnotacion,
  ModalResumen,
  ModalRoster,
  ModalElegirEquipo,
  BotonDorsal,
  VacanteDorsal,
  BotonTimeout,
  TIPOS_VIBRAR,
  RuedaReloj,
  RelojLectura,
  Posesion24,
  PuntosCorregibles,
  FaltasEquipoCorregibles,
  PanelAcciones,
  PanelEscenas,
  SECCIONES_MESA,
  BotonesPosesion,
  SECCIONES_POR_DEFECTO,
} from './mesaPiezas';
import { SelectorCancha } from './cancha2dVista';
import './mesa.css';
import './mesaTipos.css';
import MesaPro from './MesaPro';
import { ModalActa, imprimirActa } from './acta';
import { imprimirPlanillaFiba } from './planillaFiba';
import FichaEquipoMesa from './fichaEquipoMesa';

// `partidoId`/`embebido` existen para poder mostrar la Mesa embebida dentro
// de "Personalizar diseño → Juego en vivo" (mismo componente, sin navegar a
// otra página) además de la ruta propia /mesa/:id — si viene `partidoId` por
// prop, gana sobre el parámetro de la URL. `onPartidoCambio` (opcional) le
// avisa a quien la embebe cada vez que cambia el estado en vivo del
// partido — lo usa "Personalizar tablero" para que su vista previa muestre
// el marcador REAL en curso en vez de datos de muestra, sin abrir una
// segunda conexión de socket aparte.
export default function Mesa({ partidoId, embebido = false, onPartidoCambio }) {
  const { id: idDeRuta } = useParams();
  const id = partidoId || idDeRuta;
  const [partido, setPartido] = useState(null);
  const [rosterLocalCompleto, setRosterLocalCompleto] = useState([]);
  const [rosterVisitaCompleto, setRosterVisitaCompleto] = useState([]);
  const [error, setError] = useState('');
  const [accionPendiente, setAccionPendiente] = useState(null);
  const [jugadas, setJugadas] = useState([]);
  // Conexión con el servidor: si se corta, se avisa (Socket.IO guarda las
  // jugadas y las manda solas al volver).
  const [conectado, setConectado] = useState(true);
  const [bocinaActiva, setBocinaActiva] = useState(() => { try { return localStorage.getItem('mesa_bocina') !== 'no'; } catch { return true; } });
  const [verAtajos, setVerAtajos] = useState(false);
  // Tipo de mesa elegido por quien opera (se recuerda en este equipo).
  const [tipoMesa, setTipoMesa] = useState(() => { try { return localStorage.getItem('mesa_tipo') || 'clasica'; } catch { return 'clasica'; } });
  const elegirTipoMesa = (t) => { setTipoMesa(t); try { localStorage.setItem('mesa_tipo', t); } catch { /* opcional */ } };
  // Reloj, período, acciones y últimas jugadas en una columna a la derecha (una sola mano).
  // Columna de control (reloj, período, botonera): al centro, a la derecha o a la izquierda.
  const [ladoControl, setLadoControl] = useState(() => { try { const v = localStorage.getItem('mesa_lado'); return v === 'derecho' ? 'derecha' : v === 'izquierda' ? 'izquierda' : 'centro'; } catch { return 'centro'; } });
  const alternarLadoControl = () => setLadoControl((v) => {
    const siguiente = { centro: 'derecha', derecha: 'izquierda', izquierda: 'centro' }[v];
    try { localStorage.setItem('mesa_lado', siguiente === 'derecha' ? 'derecho' : siguiente); } catch { /* opcional */ }
    return siguiente;
  });
  const etiquetaLadoControl = { centro: 'al centro', derecha: 'a la derecha', izquierda: 'a la izquierda' }[ladoControl];
  // Un estilo que ya no existe (se quitaron varios) vuelve a Original.
  const [temaMesa, setTemaMesa] = useState(() => { try { const t = localStorage.getItem('mesa_tema'); return TEMAS_MESA.some((x) => x.id === t) ? t : 'original'; } catch { return 'original'; } });
  const elegirTemaMesa = (t) => { setTemaMesa(t); try { localStorage.setItem('mesa_tema', t); } catch { /* opcional */ } };
  const clasica = tipoMesa === 'clasica';
  const pro = tipoMesa === 'pro';
  // Cajón de gráficos (Tablet y Por jugadora lo pliegan; Consola lo deja fijo al costado).
  const [aireAbierto, setAireAbierto] = useState(false);
  const [mostrarResumen, setMostrarResumen] = useState(false);
  const [mostrarActa, setMostrarActa] = useState(false);
  const [enPantallaCompleta, setEnPantallaCompleta] = useState(false);
  // Mesa propia (no embebida): ocupa siempre la pantalla visible exacta, sin
  // scroll de página; "Pantalla completa" solo suma esconder la barra del navegador.
  const modoApp = !embebido || enPantallaCompleta;
  const [verConfig, setVerConfig] = useState(false);
  // Teclado / deck (de cada tablet): tecla física → acción.
  const [mapaTeclado, setMapaTeclado] = useState(leerTeclado);
  const cambiarMapaTeclado = useCallback((m) => { setMapaTeclado(m); try { localStorage.setItem('mesa_teclado', JSON.stringify(m)); } catch { /* opcional */ } }, []);
  const [avisoTecla, setAvisoTecla] = useState(null);
  const [dorsalTecla, setDorsalTecla] = useState(null);
  // Interruptor manual, independiente de Nómina/Estadísticas — decide si el
  // marcador se ve o no en la transmisión AHORA MISMO, a criterio de quien
  // maneja la Mesa (por ejemplo, apagarlo en un corte publicitario). No se
  // guarda en la base (como nomina_pulso/stats_pulso, es un estado en vivo,
  // no una regla del partido) — se emite por socket a quien esté mirando.
  const [marcadorOculto, setMarcadorOculto] = useState(false);
  // "Entretiempo": null o { texto, equipo: null }. Mismo criterio que
  // marcadorOculto (control en vivo, no se guarda en la base) — mientras
  // esté activo, la escena pública tapa el marcador y muestra un cartel de
  // su mismo tamaño (ver AlertaMarcador.jsx). Solo rastrea Entretiempo acá
  // (para el estado "activo" de su propio botón) — "Minuto solicitado" es
  // un disparo de una sola vez, se apaga solo, no necesita este estado (ver
  // solicitarTimeout más abajo).
  const [alertaMarcador, setAlertaMarcador] = useState(null);
  // Intertanto (resumen grande entre cuartos) en la transmisión — el estado
  // real lo lleva el servidor (se apaga solo al arrancar el reloj), acá se
  // refleja lo que llega por socket.
  const [intertantoActivo, setIntertantoActivo] = useState(false);
  // Aviso flotante de fin de cuarto: queda hasta responderlo, o se va solo al
  // arrancar el reloj o cambiar de cuarto (igual que el Intertanto al aire).
  const [finCuarto, setFinCuarto] = useState(null);
  // Marcador por cámara: estado del celular lector (latido + lecturas) y
  // el panel para activarlo / conectar con QR.
  const [lectorEstado, setLectorEstado] = useState(null);
  const [mostrarCamara, setMostrarCamara] = useState(false);
  // Cola de anotaciones de la cámara esperando "¿quién anotó?".
  const [anotacionesPendientes, setAnotacionesPendientes] = useState([]);
  const [segundosAviso, setSegundosAviso] = useState(SEGUNDOS_PARA_ASIGNAR);
  const [mostrarGestionEscenas, setMostrarGestionEscenas] = useState(false);
  const [escenas, setEscenas] = useState([]);
  const [disenos, setDisenos] = useState([]);
  const [equipoActivo, setEquipoActivo] = useState('local');
  const [jugadorSeleccionadoId, setJugadorSeleccionadoId] = useState(null);
  // El panel de acciones (Tiro Libre/+2/+3/REB/AST/ROBO/PÉRDIDA/FALTA/Cambio)
  // ya no vive fijo en el centro — aparece flotante recién al elegir un
  // jugador en cancha (ver jugadorSeleccionadoId) o, en juego rápido sin
  // plantel, al tocar "Acciones Local/Visita" (ver elegirEquipoActivo). Este
  // estado solo hace falta para ESE segundo caso — con plantel, alcanza con
  // `jugadorSeleccionadoId` (ver `mostrarPanelAcciones` más abajo).
  const [panelAccionesAbierto, setPanelAccionesAbierto] = useState(false);
  const [copiadoFooter, setCopiadoFooter] = useState(null);
  const [verTodasJugadas, setVerTodasJugadas] = useState(false);
  // Uso de esta tablet cuando hay dos operadores: 'completo' | 'reloj' | 'estadisticas'.
  const [modoTablet, setModoTablet] = useState(() => { try { return localStorage.getItem('mesa_modo') || 'completo'; } catch { return 'completo'; } });
  // Qué bloques de botones se ven (mismo set para todas las mesas).
  const [verSecciones, setVerSecciones] = useState(() => { try { return { ...SECCIONES_POR_DEFECTO, ...JSON.parse(localStorage.getItem('mesa_secciones') || '{}') }; } catch { return SECCIONES_POR_DEFECTO; } });
  const alternarSeccion = (idSec) => setVerSecciones((v) => { const n = { ...v, [idSec]: !v[idSec] }; try { localStorage.setItem('mesa_secciones', JSON.stringify(n)); } catch { /* opcional */ } return n; });
  // Cancha 2D (todas las mesas): al anotar o fallar un tiro de campo se pide desde dónde fue.
  const [cancha2d, setCancha2d] = useState(() => { try { return localStorage.getItem('mesa_cancha2d') === 'si'; } catch { return false; } });
  const alternarCancha2d = () => setCancha2d((v) => { try { localStorage.setItem('mesa_cancha2d', v ? 'no' : 'si'); } catch { /* opcional */ } return !v; });
  const [tiroPendiente, setTiroPendiente] = useState(null);
  const elegirModoTablet = (m) => { setModoTablet(m); try { localStorage.setItem('mesa_modo', m); } catch { /* opcional */ } };
  // Jugadas hechas sin conexión: quedan guardadas en este equipo (sobreviven a
  // recargar la página) y se mandan en orden apenas vuelve la conexión.
  const [pendientes, setPendientes] = useState(0);
  const [editandoPuntos, setEditandoPuntos] = useState(null);
  const [valorPuntosEdit, setValorPuntosEdit] = useState('');
  const [editandoFaltas, setEditandoFaltas] = useState(false);
  const [valorFaltasEdit, setValorFaltasEdit] = useState('');
  // null | 'local' | 'visita' — corrección manual de las faltas de EQUIPO
  // del período (distintas de las personales de arriba; son las que
  // disparan el bonus). Mismo patrón lápiz → número → ✓/✕.
  const [editandoFaltasEquipo, setEditandoFaltasEquipo] = useState(null);
  const [valorFaltasEquipoEdit, setValorFaltasEquipoEdit] = useState('');
  // Edición manual del reloj (minutos:segundos) — antes solo se podía
  // sumar/restar de a 1:00 completo con los botones +1:00/-1:00, sin forma
  // de dejarlo en un valor exacto (p. ej. "quedaban 3:27" al reanudar tras
  // una revisión de jugada).
  const [editandoReloj, setEditandoReloj] = useState(false);
  const [minutosRelojEdit, setMinutosRelojEdit] = useState('');
  const [segundosRelojEdit, setSegundosRelojEdit] = useState('');
  // null | 'local' | 'visita' — cuál equipo tiene abierta la ventana
  // flotante de nómina/quinteto (una por vez, se puede volver a abrir
  // cuando haga falta, p. ej. al empezar cada cuarto).
  const [modalNomina, setModalNomina] = useState(null);
  const [modalQuinteto, setModalQuinteto] = useState(null);
  const [modalConvocados, setModalConvocados] = useState(null);
  const [avisoQuinteto, setAvisoQuinteto] = useState('');
  // Lista de equipos guardados, para "Copiar la nómina de" dentro del popup
  // de "+ Nómina" (ver más abajo) — se pide recién al abrir ese popup, no
  // hace falta antes.
  const [equiposGuardados, setEquiposGuardados] = useState([]);
  // Ventana de "Elegir/crear equipo guardado" (buscador por nombre/rama/
  // categoría) dentro de "+ Nómina" — boolean nomás, ya sabemos para qué
  // lado es por `modalNomina` (esta ventana solo se puede abrir con la de
  // nómina ya abierta).
  const [modalElegirEquipo, setModalElegirEquipo] = useState(false);
  // Al disparar Nómina/Estadísticas: si se tapa el marcador base mientras
  // esa capa está en pantalla, o se lo deja visible debajo (por defecto).
  const [ocultarMarcador, setOcultarMarcador] = useState(false);
  // Presentación automática: al dar Play se presenta a cada jugador/a de a
  // uno, del dorsal más bajo al más alto (`paso` de `total`).
  const [mostrarPresentacion, setMostrarPresentacion] = useState(false);
  const [equipoPresentar, setEquipoPresentar] = useState('local');
  // null = usar el tiempo elegido en el diseño (Personalizar → Nómina → Presentación).
  const [segundosPresentacion, setSegundosPresentacion] = useState(null);
  const [presentacionAuto, setPresentacionAuto] = useState(null);
  const presentacionTimerRef = useRef(null);
  useEffect(() => () => clearTimeout(presentacionTimerRef.current), []);
  // null = todavía no se sabe; 0+ = cuántas fuentes (OBS u otro navegador)
  // están mirando el enlace del marcador ahora mismo.
  const [viewersMarcador, setViewersMarcador] = useState(null);
  const socketRef = useRef(null);
  const mesaEnVivoRef = useRef(null);
  // Pantalla completa nativa sobre TODA la Mesa (no solo el tablero): así las
  // ventanas (tiro libre, cambio, nómina, quinteto, resumen…) siguen a la vista.
  const mesaRaizRef = useRef(null);
  const escenaMarcadorTokenRef = useRef(null);
  // A qué equipo apunta CADA lado ahora mismo — hace falta como ref (no
  // alcanza con leer `partido` en el closure de los listeners de abajo,
  // armados una sola vez al montar) para dos cosas: 1) saber cuándo
  // "Reiniciar Partido" cambió de equipo (ver el 'estado' de abajo) y
  // recién ahí volver a pedir la nómina completa del equipo NUEVO —  antes
  // el roster mostrado quedaba con el plantel del equipo VIEJO mezclado con
  // lo que se agregara después; 2) que 'roster_actualizado' (ver
  // avisarRosterActualizado en el backend) siga comparando contra el
  // equipo correcto después de ese cambio, no contra el que había al abrir
  // la Mesa.
  const equipoLocalIdRef = useRef(null);
  // Sustitución obligatoria cerrada con "Seguir sin cambiar (no hay banca)":
  // no se vuelve a abrir sola con cada 'estado' que llega.
  const cambiosOmitidosRef = useRef(new Set());
  const equipoVisitaIdRef = useRef(null);

  const colaKey = `mesa_cola_${id}`;
  const leerCola = () => { try { return JSON.parse(localStorage.getItem(colaKey)) || []; } catch { return []; } };
  const guardarCola = (cola) => {
    try { if (cola.length) localStorage.setItem(colaKey, JSON.stringify(cola)); else localStorage.removeItem(colaKey); } catch { /* sin almacenamiento: se pierde al recargar */ }
    setPendientes(cola.length);
  };
  const encolar = (accion) => guardarCola([...leerCola(), accion]);
  const enviarCola = (socket) => {
    const cola = leerCola();
    cola.forEach((accion) => socket.emit('accion', { ...accion, token: getToken() }));
    guardarCola([]);
  };
  useEffect(() => { setPendientes(leerCola().length); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);

  // Partido en curso: pantalla siempre encendida (la tablet no se apaga sola)
  // y aviso del navegador antes de cerrar o recargar la pestaña.
  const enCurso = partido?.estado === 'en_curso';
  useEffect(() => {
    if (!enCurso) return undefined;
    let lock = null;
    let vivo = true;
    const pedirPantalla = () => navigator.wakeLock?.request('screen').then((l) => { if (vivo) lock = l; else l.release(); }).catch(() => {});
    const alVolver = () => { if (document.visibilityState === 'visible') pedirPantalla(); };
    const antesDeSalir = (e) => { e.preventDefault(); e.returnValue = ''; };
    pedirPantalla();
    document.addEventListener('visibilitychange', alVolver);
    window.addEventListener('beforeunload', antesDeSalir);
    return () => {
      vivo = false;
      lock?.release().catch(() => {});
      document.removeEventListener('visibilitychange', alVolver);
      window.removeEventListener('beforeunload', antesDeSalir);
    };
  }, [enCurso]);

  const cargarEscenas = () => {
    api.listarEscenas(id).then((d) => setEscenas(d.escenas)).catch(() => {});
  };
  // Los diseños (pesados) solo hacen falta para "Escenas" y la presentación:
  // se piden al abrir una de las dos, no al entrar a la Mesa.
  const disenosPedidosRef = useRef(false);
  const pedirDisenos = () => {
    if (disenosPedidosRef.current) return;
    disenosPedidosRef.current = true;
    api.listarDisenos().then((d) => setDisenos(d.disenos)).catch(() => { disenosPedidosRef.current = false; });
  };
  useEffect(() => {
    if (mostrarGestionEscenas) pedirDisenos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mostrarGestionEscenas]);

  // "Pantalla completa" agranda la Mesa de control (el tablero de acciones)
  // — el marcador con animaciones para OBS vive únicamente en su propio
  // enlace de escena, nunca acá. La fuente de verdad es ESTE estado propio,
  // no la Fullscreen API nativa del navegador: en tablets (sobre todo iOS
  // Safari) esa API suele fallar, no existir, o simplemente no cubrir toda
  // la pantalla — así que el CSS (.mv-pantalla-completa, ver mesa.css) hace
  // el trabajo de verdad con position:fixed, y la API nativa se intenta
  // solo como beneficio extra donde esté disponible.
  useEffect(() => {
    const alCambiar = () => {
      // Si se sale de la pantalla completa NATIVA desde afuera (Esc,
      // gesto del sistema), se apaga también el modo propio — pero si la
      // nativa nunca llegó a activarse (no soportada), este evento no
      // dispara nunca, así que no interfiere con el estado propio.
      if (!document.fullscreenElement) setEnPantallaCompleta(false);
    };
    document.addEventListener('fullscreenchange', alCambiar);
    return () => document.removeEventListener('fullscreenchange', alCambiar);
  }, []);

  const alternarPantallaCompleta = () => {
    const activar = !enPantallaCompleta;
    setEnPantallaCompleta(activar);
    try {
      if (activar) (mesaRaizRef.current || mesaEnVivoRef.current)?.requestFullscreen?.().catch(() => {});
      else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    } catch {
      // Fullscreen API no disponible — no importa, el modo propio (CSS) ya
      // se activó arriba y es el que de verdad hace que "quede solo la
      // mesa" en pantalla.
    }
  };

  const alternarVisibilidadMarcador = () => {
    const nuevoOculto = !marcadorOculto;
    setMarcadorOculto(nuevoOculto);
    emitirAccion('MARCADOR_VISIBILIDAD', { oculto: nuevoOculto });
  };

  // "Entretiempo": estado del PARTIDO (no de un equipo puntual), sin
  // duración propia — queda prendido hasta que se vuelva a tocar el botón
  // (toggle). Si ya está mostrando ESTE mismo cartel, lo apaga.
  const dispararAlertaMarcador = (texto) => {
    const mismaAlerta = alertaMarcador?.texto === texto && !alertaMarcador?.equipo;
    const nueva = mismaAlerta ? null : { texto, equipo: null };
    setAlertaMarcador(nueva);
    emitirAccion('MARCADOR_ALERTA', { texto: nueva?.texto || null, equipo: null });
  };

  // "Minuto solicitado" ES el tiempo muerto que cada equipo pide desde la
  // banca — no un cartel aparte: tocar el botón de tiempo muerto (BotonTimeout,
  // que ya venía descontando de timeoutsLocal/Visita) ahora TAMBIÉN dispara
  // el cartel en la transmisión, con la MISMA duración que un aviso de
  // Anuncios (autoOcultar) — se apaga solo, no hace falta volver a tocar nada.
  const alternarIntertanto = () => {
    const activo = !intertantoActivo;
    setIntertantoActivo(activo);
    setPantallaEspecial(null);
    emitirAccion('INTERTANTO', { activo, ocultarMarcador: true });
  };
  // Previa / Final / Jugadora del partido: el mismo panel grande con otro
  // contenido. Tocar el que ya está en pantalla lo saca.
  const [pantallaEspecial, setPantallaEspecial] = useState(null);
  const mostrarPantalla = (modo) => {
    const activo = pantallaEspecial !== modo;
    setPantallaEspecial(activo ? modo : null);
    setIntertantoActivo(false);
    emitirAccion('INTERTANTO', { activo, modo, ocultarMarcador: true });
  };

  const solicitarTimeout = (equipo) => {
    emitirAccion('TIMEOUT', { equipo });
    emitirAccion('MARCADOR_ALERTA', { texto: 'MINUTO SOLICITADO', equipo, autoOcultar: true });
  };

  // Un partido se guarda en "Partidos → Guardados" solo si el usuario lo pide.
  const guardarPartido = async () => {
    try {
      await api.guardarPartido(partido.id);
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    }
  };
  const tieneJugadas = () => Boolean(partido?.ultimaJugada || partido?.ptsLocal || partido?.ptsVisita);

  const finalizarPartido = () => {
    if (!window.confirm('¿Finalizar el partido? Podés reiniciarlo después si hace falta jugar otro con el mismo enlace.')) return;
    emitirAccion('ESTADO_PARTIDO', { estado: 'finalizado' });
    if (tieneJugadas() && !partido.guardado && window.confirm('¿Guardar este partido en "Partidos"? Si no, sus estadísticas se pierden al reiniciar la mesa.')) guardarPartido();
  };

  useEffect(() => {
    let activo = true;
    api.obtenerPartido(id).then((d) => {
      if (!activo) return;
      setPartido(d.partido);
      equipoLocalIdRef.current = d.partido.equipoLocal.id;
      equipoVisitaIdRef.current = d.partido.equipoVisita.id;
      // Nóminas, escenas y socket a la vez (antes el socket esperaba a las nóminas).
      api.listarJugadores(d.partido.equipoLocal.id, d.partido.id).then((r) => activo && equipoLocalIdRef.current === d.partido.equipoLocal.id && setRosterLocalCompleto(r.jugadores)).catch(() => {});
      api.listarJugadores(d.partido.equipoVisita.id, d.partido.id).then((r) => activo && equipoVisitaIdRef.current === d.partido.equipoVisita.id && setRosterVisitaCompleto(r.jugadores)).catch(() => {});
      cargarEscenas();

      const socket = crearSocket();
      socketRef.current = socket;
      socket.on('connect', () => { setConectado(true); socket.emit('unirse_mesa', { publicToken: d.partido.publicToken }); enviarCola(socket); });
      socket.on('disconnect', () => setConectado(false));
      socket.io.on('reconnect_attempt', () => setConectado(false));
      socket.on('estado', (estado) => {
        setPartido(estado);
        // Reabrir "Juego en vivo" con un rival distinto (ver POST /partidos)
        // pudo haber cambiado a QUÉ equipo apunta este lado — el roster ya
        // cargado es del equipo VIEJO, así que hay que pedir de nuevo,
        // entero, el del equipo NUEVO. El botón "↺ Reiniciar Partido" de
        // acá mismo NUNCA cambia de equipo, así que no dispara esto.
        if (estado.equipoLocal.id !== equipoLocalIdRef.current) {
          equipoLocalIdRef.current = estado.equipoLocal.id;
          api.listarJugadores(estado.equipoLocal.id, estado.id).then((r) => activo && equipoLocalIdRef.current === estado.equipoLocal.id && setRosterLocalCompleto(r.jugadores)).catch(() => {});
        }
        if (estado.equipoVisita.id !== equipoVisitaIdRef.current) {
          equipoVisitaIdRef.current = estado.equipoVisita.id;
          api.listarJugadores(estado.equipoVisita.id, estado.id).then((r) => activo && equipoVisitaIdRef.current === estado.equipoVisita.id && setRosterVisitaCompleto(r.jugadores)).catch(() => {});
        }
      });
      // El plantel de un equipo se puede tocar desde OTRO lado (la página
      // "Equipos", en otra pestaña) mientras esta Mesa sigue abierta — sin
      // esto, un jugador agregado/editado/borrado ahí no aparecía acá hasta
      // recargar la página entera (rosterLocalCompleto/Visita solo se
      // pedían una vez, al entrar). Compara contra los refs (no contra
      // `d.partido`, que quedó fijo en el momento de montar) para seguir
      // funcionando bien después de un cambio de equipo por reinicio.
      socket.on('roster_actualizado', ({ equipoId, jugadores }) => {
        // El aviso trae solo el plantel guardado: se conservan los "solo este partido".
        const conTemporales = (prev) => [...jugadores, ...prev.filter((j) => j.temporal)];
        if (equipoId === equipoLocalIdRef.current) setRosterLocalCompleto(conTemporales);
        else if (equipoId === equipoVisitaIdRef.current) setRosterVisitaCompleto(conTemporales);
      });
      socket.on('jugada', (jugada) => setJugadas((prev) => [jugada, ...prev].slice(0, 30)));
      socket.on('jugada_deshecha', ({ eventoId } = {}) => setJugadas((prev) => {
        const i = eventoId ? prev.findIndex((j) => j.eventoId === eventoId) : 0;
        return i < 0 ? prev : prev.filter((_, k) => k !== i);
      }));
      // Estado en vivo de la transmisión: el servidor lo recuerda y lo
      // reenvía al conectarse — así dos Mesas abiertas (o una recargada)
      // muestran siempre el botón en el estado real.
      // Mismo panel para Intertanto y las pantallas grandes (Previa/Final/Jugadora):
      // cada botón refleja solo lo suyo.
      socket.on('intertanto', (d) => {
        const modoAire = d?.activo ? (d.modo || 'intertanto') : null;
        setIntertantoActivo(modoAire === 'intertanto');
        setPantallaEspecial(modoAire && modoAire !== 'intertanto' ? modoAire : null);
      });
      // Fin de cuarto (reloj en 0:00): la Mesa pregunta si se muestra el Intertanto.
      socket.on('fin_periodo', (d) => setFinCuarto({ periodo: Number(d?.periodo) || null, ts: d?.ts || Date.now() }));
      socket.on('lector_estado', (d) => setLectorEstado(d));
      socket.on('anotacion_pendiente', (d) => setAnotacionesPendientes((prev) => [...prev, d].slice(-6)));
      socket.on('marcador_visibilidad', ({ oculto }) => setMarcadorOculto(Boolean(oculto)));
      socket.on('marcador_alerta', (a) => {
        if (a?.autoOcultar) return;
        setAlertaMarcador(a?.texto ? { texto: a.texto, equipo: a.equipo || null } : null);
      });
      socket.on('error_marcador', (payload) => setError(payload.error));
      // Cuántas fuentes (OBS u otro navegador) están mirando el enlace del
      // marcador AHORA — el servidor avisa solo cada vez que alguien entra o
      // sale de esa escena puntual (ver escenaMarcadorTokenRef más abajo,
      // que se pide apenas se sabe cuál es el token de esa escena).
      socket.on('escena_viewers', ({ escenaToken, cantidad }) => {
        if (escenaToken === escenaMarcadorTokenRef.current) setViewersMarcador(cantidad);
      });
    }).catch((err) => {
      // Sin esto, un partido inexistente/sin permiso dejaba "Cargando
      // partido…" para siempre, sin decir qué pasó.
      if (activo) setError(err.message || 'No se pudo cargar el partido');
    });

    return () => {
      activo = false;
      socketRef.current?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Apenas se sabe cuál es la escena de marcador (recién cargan las
  // escenas, o cambian), se pide el conteo actual — así no hay que esperar
  // a que alguien entre/salga para enterarse de que ya había gente mirando.
  useEffect(() => {
    const escenaMarcador = escenas.find((e) => e.tipo === 'marcador');
    escenaMarcadorTokenRef.current = escenaMarcador?.public_token || null;
    if (escenaMarcador && socketRef.current) {
      socketRef.current.emit('consultar_viewers', { escenaToken: escenaMarcador.public_token });
    }
  }, [escenas]);

  const emitirAccion = (tipo, payload = {}) => {
    if (!socketRef.current || !partido) return;
    if (TIPOS_VIBRAR.has(tipo)) navigator.vibrate?.(15);
    const accion = { publicToken: partido.publicToken, tipo, payload };
    if (socketRef.current.connected) socketRef.current.emit('accion', { ...accion, token: getToken() });
    else encolar(accion);
  };

  const alternarBocina = () => setBocinaActiva((v) => {
    try { localStorage.setItem('mesa_bocina', v ? 'no' : 'si'); } catch { /* opcional */ }
    if (!v) sonarBocina(0.25, 520); // muestra cómo suena
    return !v;
  });
  const deshacerUltima = () => partido?.ultimaJugada && emitirAccion('DESHACER', { eventoId: partido.ultimaJugada.id });
  const describirUltima = (u) => {
    if (!u) return '';
    const equipo = u.equipo === 'visita' ? partido.equipoVisita.nombre : partido.equipoLocal.nombre;
    const que = { PUNTO: `+${u.puntos}`, TIRO_LIBRE: `TL ${u.puntos}`, FALTA: 'Falta', REBOTE: 'Rebote', ASISTENCIA: 'Asistencia', ROBO: 'Robo', PERDIDA: 'Pérdida', TIMEOUT: 'Tiempo muerto', TAPON: 'Tapón', TIRO_FALLADO: `${u.puntos}P fallado` }[u.tipo] || u.tipo;
    return `${que} ${equipo}${u.jugador ? ` (${u.jugador})` : ''}`;
  };
  // Teclado: solo con la Mesa en vivo a la vista (también embebida en "Juego en vivo").
  // getClientRects (no offsetParent): en pantalla completa el tablero es position:fixed y offsetParent da null.
  // Cada acción del deck devuelve el texto del aviso que se muestra en pantalla.
  const ejecutarTecla = (id, dato) => {
    const eq = equipoActivo;
    const equipoObj = eq === 'local' ? partido.equipoLocal : partido.equipoVisita;
    const jugador = rosterJuego[eq].find((j) => j.id === jugadorSeleccionadoId);
    const quien = jugador ? `#${jugador.dorsal ?? '–'} ${jugador.nombre}` : equipoObj.nombre;
    const jugada = (tipo, extra, texto) => { emitirConCancha(tipo, { equipo: eq, jugadorId: jugador?.id ?? null, ...extra }); return `${texto} · ${quien}`; };
    const activar = (lado) => { setEquipoActivo(lado); setJugadorSeleccionadoId(null); return `Equipo activo: ${(lado === 'local' ? partido.equipoLocal : partido.equipoVisita).nombre}`; };
    const acciones = {
      local: () => activar('local'),
      visita: () => activar('visita'),
      elegirDorsal: () => {
        const j = rosterJuego[eq].find((x) => String(x.dorsal) === String(Number(dato)));
        if (!j) return `No hay #${dato} en ${equipoObj.nombre}`;
        if (!enCanchaDelEquipo(eq).some((x) => x.id === j.id)) return `#${j.dorsal} ${j.nombre} está en la banca`;
        setJugadorSeleccionadoId(j.id);
        return `Jugador: #${j.dorsal} ${j.nombre}`;
      },
      p1: () => jugada('PUNTO', { puntos: 1 }, '+1'),
      p2: () => jugada('PUNTO', { puntos: 2 }, '+2'),
      p3: () => jugada('PUNTO', { puntos: 3 }, '+3'),
      f2: () => jugada('TIRO_FALLADO', { puntos: 2 }, '2P fallado'),
      f3: () => jugada('TIRO_FALLADO', { puntos: 3 }, '3P fallado'),
      falta: () => jugada('FALTA', { tipoFalta: 'personal' }, 'Falta personal'),
      tecnica: () => jugada('FALTA', { tipoFalta: 'tecnica' }, 'Falta técnica'),
      antideportiva: () => jugada('FALTA', { tipoFalta: 'antideportiva' }, 'Falta antideportiva'),
      descalificante: () => jugada('FALTA', { tipoFalta: 'descalificante' }, 'Falta descalificante'),
      banca: () => { emitirAccion('FALTA', { equipo: eq, jugadorId: null, tipoFalta: 'tecnica_banco' }); return `Falta DT / Banca · ${equipoObj.nombre}`; },
      rebOf: () => jugada('REBOTE', { tipoRebote: 'ofensivo' }, 'Rebote ofensivo'),
      rebDef: () => jugada('REBOTE', { tipoRebote: 'defensivo' }, 'Rebote defensivo'),
      asistencia: () => jugada('ASISTENCIA', {}, 'Asistencia'),
      robo: () => jugada('ROBO', {}, 'Robo'),
      tapon: () => jugada('TAPON', {}, 'Tapón'),
      perdida: () => jugada('PERDIDA', {}, 'Pérdida'),
      reloj: () => { emitirAccion(partido.relojCorriendo ? 'RELOJ_PAUSAR' : 'RELOJ_INICIAR'); return partido.relojCorriendo ? 'Reloj en pausa' : 'Reloj en marcha'; },
      masSeg: () => { emitirAccion('RELOJ_AJUSTAR', { segundos: 1 }); return 'Reloj +1 s'; },
      menosSeg: () => { emitirAccion('RELOJ_AJUSTAR', { segundos: -1 }); return 'Reloj −1 s'; },
      pos24: () => { emitirAccion('POSESION_FIJAR', { segundos: 24 }); return 'Posesión 24'; },
      pos14: () => { emitirAccion('POSESION_FIJAR', { segundos: 14 }); return 'Posesión 14'; },
      timeout: () => { emitirAccion('TIMEOUT', { equipo: eq }); return `Tiempo muerto · ${equipoObj.nombre}`; },
      deshacer: () => { deshacerUltima(); return 'Deshacer'; },
    };
    const texto = acciones[id]?.();
    if (texto) setAvisoTecla({ texto, n: Date.now() });
  };
  useTecladoMesa({
    activo: () => Boolean(partido?.estado === 'en_curso' && !verConfig && mesaEnVivoRef.current?.getClientRects().length),
    mapa: mapaTeclado,
    ejecutar: ejecutarTecla,
    onDorsal: setDorsalTecla,
  });
  useEffect(() => {
    if (!avisoTecla) return undefined;
    const t = setTimeout(() => setAvisoTecla(null), 1400);
    return () => clearTimeout(t);
  }, [avisoTecla]);
  const destacarTimeoutLocal = useDestaque(partido?.timeoutsLocal);
  const destacarTimeoutVisita = useDestaque(partido?.timeoutsVisita);
  // Pulso breve cada vez que cambia el marcador (anotó, o se corrigió a
  // mano) — antes el número solo cambiaba "seco", sin ninguna señal visual
  // de que algo acababa de pasar.
  const destacarPtsLocal = useDestaque(partido?.ptsLocal, 500);
  const destacarPtsVisita = useDestaque(partido?.ptsVisita, 500);

  const empezarCorreccionPuntos = (equipo) => {
    setEditandoPuntos(equipo);
    setValorPuntosEdit(String(equipo === 'local' ? partido.ptsLocal : partido.ptsVisita));
  };
  const confirmarCorreccionPuntos = () => {
    const puntos = Number(valorPuntosEdit);
    if (Number.isInteger(puntos) && puntos >= 0) {
      emitirAccion('PUNTOS_CORREGIR', { equipo: editandoPuntos, puntos });
    }
    setEditandoPuntos(null);
  };
  const cancelarCorreccionPuntos = () => setEditandoPuntos(null);

  const empezarCorreccionFaltas = (jugador) => {
    setEditandoFaltas(true);
    setValorFaltasEdit(String(jugador.faltasPersonales));
  };
  const confirmarCorreccionFaltas = (equipoKey, jugadorId) => {
    const faltas = Number(valorFaltasEdit);
    if (Number.isInteger(faltas) && faltas >= 0) {
      emitirAccion('FALTAS_CORREGIR', { equipo: equipoKey, jugadorId, faltas });
    }
    setEditandoFaltas(false);
  };
  const cancelarCorreccionFaltas = () => setEditandoFaltas(false);

  const empezarCorreccionFaltasEquipo = (equipo) => {
    setEditandoFaltasEquipo(equipo);
    setValorFaltasEquipoEdit(String(equipo === 'local' ? partido.faltasPeriodoLocal : partido.faltasPeriodoVisita));
  };
  const confirmarCorreccionFaltasEquipo = () => {
    const faltas = Number(valorFaltasEquipoEdit);
    if (Number.isInteger(faltas) && faltas >= 0) {
      emitirAccion('FALTAS_EQUIPO_CORREGIR', { equipo: editandoFaltasEquipo, faltas });
    }
    setEditandoFaltasEquipo(null);
  };
  const cancelarCorreccionFaltasEquipo = () => setEditandoFaltasEquipo(null);

  const empezarEdicionReloj = () => {
    const totalActual = partido.relojSegundos;
    setMinutosRelojEdit(String(Math.floor(totalActual / 60)));
    setSegundosRelojEdit(String(totalActual % 60).padStart(2, '0'));
    setEditandoReloj(true);
  };
  const confirmarEdicionReloj = () => {
    const minutos = Math.max(0, Number(minutosRelojEdit) || 0);
    const segundos = Math.max(0, Math.min(59, Number(segundosRelojEdit) || 0));
    emitirAccion('RELOJ_FIJAR', { segundos: minutos * 60 + segundos });
    setEditandoReloj(false);
  };
  const cancelarEdicionReloj = () => setEditandoReloj(false);

  // Vuelve el marcador/faltas/reloj/estadísticas a cero SIN crear un partido
  // nuevo — el enlace de transmisión (mismo public_token) no cambia, así que
  // sirve para arrancar otro juego reusando el mismo enlace ya cargado en OBS.
  // Los EQUIPOS (Local/Visita) siempre siguen siendo los mismos — lo único
  // que cambia es que la nómina de ambos queda vacía, lista para cargar de
  // nuevo con "+ Nómina" (copiando de un equipo guardado, o a mano). Antes
  // esto abría un modal a elegir, por lado, entre mantener nómina/equipo
  // existente/equipo nuevo — la nómina se perdía igual salvo que se
  // marcara "mantener", así que en la práctica esa elección de más solo
  // agregaba pasos para algo que hoy es siempre el mismo resultado.
  const reiniciarPartido = async () => {
    if (!window.confirm('¿Reiniciar el partido? Vuelve el marcador, faltas, reloj y estadísticas a cero, y deja la mesa sin nómina para elegirla de nuevo (los equipos guardados no se tocan). El enlace de transmisión no cambia.')) return;
    if (tieneJugadas() && !partido.guardado
      && window.confirm('Este partido no está guardado. ¿Guardarlo en "Partidos" antes de reiniciar?\n\nAceptar = guardar y reiniciar · Cancelar = reiniciar sin guardar')
      && !(await guardarPartido())) return;
    emitirAccion('PARTIDO_REINICIAR');
    setJugadas([]);
  };

  const abrirNomina = (equipoKey) => {
    setModalNomina(equipoKey);
    api.listarEquipos().then((d) => setEquiposGuardados(d.equipos)).catch(() => setEquiposGuardados([]));
  };

  // La nómina de cada lado es un equipo guardado usado TAL CUAL (no se copia
  // ni se borra nada de "Equipos"); equipoId null deja el lado sin nómina.
  // El 'estado' que vuelve trae el equipo nuevo y el listener de arriba
  // pide su plantel.
  const elegirNominaEnMesa = (equipoKey, equipoId) => {
    if (partido.ultimaJugada && !window.confirm('Ya hay jugadas cargadas. Al cambiar la nómina, las estadísticas por jugador de la nómina actual dejan de verse en este partido (el marcador no cambia). ¿Seguir?')) return;
    emitirAccion('NOMINA_ELEGIR', { equipo: equipoKey, equipoId });
  };
  const quitarNominaEnMesa = (equipoKey) => {
    const equipo = equipoKey === 'local' ? partido.equipoLocal : partido.equipoVisita;
    if (!window.confirm(`¿Quitar la nómina de ${equipo.nombre} de la mesa? El equipo guardado en "Equipos" no se toca.`)) return;
    emitirAccion('NOMINA_ELEGIR', { equipo: equipoKey, equipoId: null });
  };

  // En cuanto alguien en cancha llega a 5 faltas (o se descalifica por
  // técnicas/antideportivas), se obliga a elegir su cambio ya mismo — antes
  // esto era solo un cartel de aviso, sin forzar nada. Tiene que ir ANTES
  // del "if (!partido) return" de más abajo (las reglas de hooks no dejan
  // llamar useEffect después de un return condicional), así que acá se
  // recalcula quién está descalificado en cancha de forma autónoma, sin usar
  // los helpers que se definen más abajo.
  useEffect(() => {
    if (!partido) return;
    const descalificados = [
      ...partido.equipoLocal.roster.filter((j) => partido.quintetoLocalIds.includes(j.id) && j.descalificado).map((j) => ({ ...j, equipo: 'local' })),
      ...partido.equipoVisita.roster.filter((j) => partido.quintetoVisitaIds.includes(j.id) && j.descalificado).map((j) => ({ ...j, equipo: 'visita' })),
    ];
    if (descalificados.length === 0) return;
    const primero = descalificados.find((j) => !cambiosOmitidosRef.current.has(j.id));
    if (!primero) return;
    setAccionPendiente((actual) => {
      if (actual?.tipo === 'CAMBIO' && actual?.forzado && actual?.jugadorId === primero.id) return actual;
      return { tipo: 'CAMBIO', equipo: primero.equipo, jugadorId: primero.id, forzado: true };
    });
  }, [partido]);

  useEffect(() => {
    onPartidoCambio?.(partido);
  }, [partido, onPartidoCambio]);

  // Cuenta regresiva del aviso "¿quién anotó?" (el primero de la cola).
  const anotacionActual = anotacionesPendientes[0];
  useEffect(() => {
    if (!anotacionActual) return undefined;
    const inicio = Date.now();
    setSegundosAviso(SEGUNDOS_PARA_ASIGNAR);
    const id = setInterval(() => {
      const quedan = SEGUNDOS_PARA_ASIGNAR - Math.floor((Date.now() - inicio) / 1000);
      if (quedan <= 0) {
        clearInterval(id);
        const vencido = anotacionActual.eventoId;
        setAnotacionesPendientes((prev) => prev.filter((p) => p.eventoId !== vencido));
      } else {
        setSegundosAviso(quedan);
      }
    }, 250);
    return () => clearInterval(id);
  }, [anotacionActual?.eventoId]);

  // Los errores de acciones (jugada rechazada, sin permiso…) se muestran un
  // rato y se van solos — antes quedaban pegados arriba para siempre.
  useEffect(() => {
    if (!error || !partido) return undefined;
    const t = setTimeout(() => setError(''), 6000);
    return () => clearTimeout(t);
  }, [error, partido]);

  // "En pantalla" abierto: tocar o hacer clic afuera de la caja la esconde.
  useEffect(() => {
    if (!aireAbierto) return undefined;
    const alTocar = (ev) => { if (!ev.target.closest?.('.mv-aire')) setAireAbierto(false); };
    document.addEventListener('pointerdown', alTocar);
    return () => document.removeEventListener('pointerdown', alTocar);
  }, [aireAbierto]);

  // El aviso de fin de cuarto se va solo al arrancar el reloj o cambiar de cuarto.
  useEffect(() => {
    if (finCuarto && partido && (partido.relojCorriendo || (finCuarto.periodo && partido.periodo !== finCuarto.periodo))) setFinCuarto(null);
  }, [finCuarto, partido]);

  if (!partido) {
    if (error) return <p className="mensaje-error">{error}</p>;
    return embebido ? <p className="texto-tenue">Cargando partido…</p> : <div className="pagina-centrada">Cargando partido…</div>;
  }

  // Si hay convocados armados para este equipo (Mesa → "Elegir
  // convocados"), el roster que se usa para JUGAR (banca/cancha/anotar) se
  // achica a esa lista — el plantel completo (rosterLocalCompleto/
  // rosterVisitaCompleto) sigue intacto, solo se usa acá para saber a quién
  // mostrar. Sin convocatoria armada (array vacío, el default), juega el
  // plantel completo, igual que siempre.
  const rosterConStats = (equipoKey) => {
    const rosterCompleto = equipoKey === 'local' ? rosterLocalCompleto : rosterVisitaCompleto;
    const rosterStats = equipoKey === 'local' ? partido.equipoLocal.roster : partido.equipoVisita.roster;
    const convocados = equipoKey === 'local' ? partido.convocadosLocalIds : partido.convocadosVisitaIds;
    const statsPorId = new Map(rosterStats.map((j) => [j.id, j]));
    const base = convocados?.length ? rosterCompleto.filter((j) => convocados.includes(j.id)) : rosterCompleto;
    return base.map((j) => ({ ...j, ...(statsPorId.get(j.id) || {}) }));
  };

  // Una sola pasada por render (antes se recalculaba ~12 veces por render).
  const rosterJuego = { local: rosterConStats('local'), visita: rosterConStats('visita') };
  const enCanchaDelEquipo = (equipoKey) => {
    const quinteto = equipoKey === 'local' ? partido.quintetoLocalIds : partido.quintetoVisitaIds;
    return rosterJuego[equipoKey].filter((j) => quinteto.includes(j.id));
  };

  const bancaDelEquipo = (equipoKey) => {
    const quinteto = equipoKey === 'local' ? partido.quintetoLocalIds : partido.quintetoVisitaIds;
    return rosterJuego[equipoKey].filter((j) => !quinteto.includes(j.id));
  };

  // Quién arranca en cancha se elige (y se puede volver a elegir en
  // cualquier momento, p. ej. al empezar cada cuarto) desde acá — ya no se
  // pide al armar los equipos en Personalizar diseño.
  const cambiarQuinteto = (equipoKey, ids) => {
    emitirAccion('QUINTETO_ACTUALIZAR', {
      quintetoLocalIds: equipoKey === 'local' ? ids : partido.quintetoLocalIds,
      quintetoVisitaIds: equipoKey === 'visita' ? ids : partido.quintetoVisitaIds,
    });
  };

  // Convocados: quiénes del plantel guardado juegan HOY (máx. 12 sugerido,
  // se puede "elegir igual" con más si hace falta) — no toca el plantel
  // real del equipo, solo filtra a quién se ve en banca/cancha/anotar (ver
  // rosterConStats). Vacío = sin convocatoria armada, juega el plantel
  // completo — "dejar a todos" es simplemente no tocar esto.
  const cambiarConvocados = (equipoKey, ids) => {
    const quintetoActual = equipoKey === 'local' ? partido.quintetoLocalIds : partido.quintetoVisitaIds;
    if (ids.length > 0 && quintetoActual.some((id) => !ids.includes(id))) {
      cambiarQuinteto(equipoKey, quintetoActual.filter((id) => ids.includes(id)));
    }
    emitirAccion('CONVOCADOS_ACTUALIZAR', { equipo: equipoKey, ids });
  };

  // Sacar un jugador de la nómina desde la Mesa (partido ya en curso) — si
  // estaba en cancha en ese momento, sale también del quinteto (si no,
  // quedaba un id fantasma jugando un partido sin existir más en la
  // nómina).
  const eliminarJugadorDeRoster = (equipoKey, jugadorId) => {
    (equipoKey === 'local' ? setRosterLocalCompleto : setRosterVisitaCompleto)((r) => r.filter((j) => j.id !== jugadorId));
    const quinteto = equipoKey === 'local' ? partido.quintetoLocalIds : partido.quintetoVisitaIds;
    if (quinteto.includes(jugadorId)) cambiarQuinteto(equipoKey, quinteto.filter((id) => id !== jugadorId));
  };

  // ✕ de un jugador en "+ Nómina": sale de ESTE partido (deja de estar
  // convocado), no del equipo guardado. Los "solo este partido" sí se borran.
  const quitarJugadorDeMesa = async (equipoKey, jugador, opciones) => {
    if (jugador.temporal) {
      await api.eliminarJugador(jugador.id, opciones);
      eliminarJugadorDeRoster(equipoKey, jugador.id);
      return;
    }
    const restantes = rosterJuego[equipoKey].map((j) => j.id).filter((jid) => jid !== jugador.id);
    if (restantes.length === 0) emitirAccion('NOMINA_ELEGIR', { equipo: equipoKey, equipoId: null });
    else cambiarConvocados(equipoKey, restantes);
  };
  const agregarJugadorEnMesa = (equipoKey, jugador) => {
    (equipoKey === 'local' ? setRosterLocalCompleto : setRosterVisitaCompleto)((r) => [...r, jugador]);
    const convocados = equipoKey === 'local' ? partido.convocadosLocalIds : partido.convocadosVisitaIds;
    if (convocados?.length) cambiarConvocados(equipoKey, [...convocados, jugador.id]);
  };

  // En juego rápido (sin plantel), tocar "Acciones Local/Visita" es lo que
  // abre el panel flotante — no hay un dorsal que tocar para eso (ver
  // mostrarPanelAcciones más abajo).
  const elegirEquipoActivo = (equipoKey) => {
    setEquipoActivo(equipoKey);
    setJugadorSeleccionadoId(null);
    setPanelAccionesAbierto(true);
  };

  const cerrarPanelAcciones = () => {
    setPanelAccionesAbierto(false);
    setJugadorSeleccionadoId(null);
    setEditandoFaltas(false);
  };

  // Tocar cualquier jugador/a en cancha (sea local o visita) habilita
  // automáticamente las acciones de SU equipo — ya no hace falta tocar
  // primero "Acciones Local"/"Acciones Visita" para que el botón responda.
  // Volver a tocar el mismo dorsal ya elegido lo deselecciona y con eso
  // cierra el panel flotante de acciones (ver mostrarPanelAcciones).
  const elegirJugador = (equipoKey, jugadorId) => {
    if (equipoActivo === equipoKey && jugadorSeleccionadoId === jugadorId) {
      setJugadorSeleccionadoId(null);
      setEditandoFaltas(false);
    } else {
      setEquipoActivo(equipoKey);
      setJugadorSeleccionadoId(jugadorId);
      setEditandoFaltas(false);
    }
  };

  const jugadorSeleccionado = enCanchaDelEquipo(equipoActivo).find((j) => j.id === jugadorSeleccionadoId) || null;

  // Juego rápido: si el equipo activo no tiene plantel cargado, las acciones
  // se registran a nivel de equipo (jugadorId null) — no hace sentido exigir
  // elegir un jugador que no existe. Con plantel, se sigue pidiendo elegirlo
  // (así se mantienen las estadísticas por jugador).
  const equipoActivoTieneRoster = rosterJuego[equipoActivo].length > 0;

  // El panel flotante de acciones se muestra al elegir un jugador en cancha
  // (con plantel) o, en juego rápido sin plantel, recién al tocar
  // "Acciones Local/Visita" (ver elegirEquipoActivo/panelAccionesAbierto) —
  // antes este bloque quedaba siempre fijo en pantalla, ocupando lugar aunque
  // no hubiera nada elegido.
  const mostrarPanelAcciones = jugadorSeleccionadoId != null || (!equipoActivoTieneRoster && panelAccionesAbierto);

  const manejarAccion = (tipo, extra = {}) => {
    if (equipoActivoTieneRoster && !jugadorSeleccionadoId) return;
    if (tipo === 'CAMBIO') {
      if (!jugadorSeleccionadoId) return; // el cambio sí necesita un jugador puntual que sale
      setAccionPendiente({ tipo, equipo: equipoActivo, jugadorId: jugadorSeleccionadoId });
      return;
    }
    if (tipo === 'TIRO_LIBRE') {
      setAccionPendiente({ tipo, equipo: equipoActivo, jugadorId: jugadorSeleccionadoId || null });
      return;
    }
    // FALTA ya no abre un modal aparte (ver PanelAcciones: el tipo de falta
    // se elige ahí mismo, debajo de la grilla principal) — llega acá con
    // `extra.tipoFalta` ya puesto, así que se emite directo como cualquier
    // otra acción. "Técnica banco/DT" (extra.sinJugador) siempre manda
    // jugadorId null — no es de nadie en cancha, así que no puede quedar
    // pegada al jugador que casualmente estuviera seleccionado.
    const { sinJugador, ...datosAccion } = extra;
    emitirConCancha(tipo, { equipo: equipoActivo, jugadorId: sinJugador ? null : (jugadorSeleccionadoId || null), ...datosAccion });
  };
  // Tiro de campo con Cancha 2D activa: primero se marca la ubicación; el resto se emite directo.
  function emitirConCancha(tipo, payload) {
    const esTiroDeCampo = (tipo === 'PUNTO' && payload.puntos > 1) || tipo === 'TIRO_FALLADO';
    if (!cancha2d || !esTiroDeCampo) return emitirAccion(tipo, payload);
    const equipo = payload.equipo === 'local' ? partido.equipoLocal : partido.equipoVisita;
    const jugador = rosterJuego[payload.equipo].find((j) => j.id === payload.jugadorId);
    setTiroPendiente({ tipo, payload, jugador, equipo });
  }

  const jugadoresDescalificadosEnCancha = [
    ...enCanchaDelEquipo('local').filter((j) => j.descalificado).map((j) => ({ ...j, equipo: 'local' })),
    ...enCanchaDelEquipo('visita').filter((j) => j.descalificado).map((j) => ({ ...j, equipo: 'visita' })),
  ];

  const equipoActivoNombre = equipoActivo === 'local' ? partido.equipoLocal.nombre : partido.equipoVisita.nombre;

  // Las últimas acciones van al pie de la columna de control (al centro o a la derecha).
  const bloqueJugadas = (
    <div className="mv-jugadas">
      <h6>Últimas acciones</h6>
      <ul className="mv-jugadas-lista">
        {jugadas.slice(0, verTodasJugadas ? 30 : 3).map((j, idx) => (
          <li key={`${j.ts}-${idx}`}>
            <span>{j.texto}</span>
            {j.eventoId && (
              <button type="button" className="mv-jugada-deshacer" title="Deshacer esta jugada" onClick={() => {
                if (window.confirm(`¿Deshacer "${j.texto}"? Se descuenta del marcador y de las estadísticas.`)) emitirAccion('DESHACER', { eventoId: j.eventoId });
              }}>↶</button>
            )}
          </li>
        ))}
        {jugadas.length > 3 && (
          <li className="mv-jugadas-mas"><button type="button" className="btn-link" onClick={() => setVerTodasJugadas((v) => !v)}>{verTodasJugadas ? 'Ver menos' : `Ver todas (${jugadas.length})`}</button></li>
        )}
        {jugadas.length === 0 && <li className="mv-jugadas-vacio">Todavía no hay acciones registradas.</li>}
      </ul>
    </div>
  );
  const bloqueAcciones = mostrarPanelAcciones ? (
    <PanelAcciones
      equipoNombre={equipoActivoNombre}
      equipoLogoUrl={equipoActivo === 'local' ? partido.equipoLocal.logo_url : partido.equipoVisita.logo_url}
      jugadorSeleccionado={jugadorSeleccionado}
      equipoActivoTieneRoster={equipoActivoTieneRoster}
      onAccion={manejarAccion}
      onCerrar={cerrarPanelAcciones}
      ver={verSecciones}
      faltasProps={{
        valor: jugadorSeleccionado?.faltasPersonales,
        editando: editandoFaltas,
        valorEdit: valorFaltasEdit,
        onEmpezar: () => empezarCorreccionFaltas(jugadorSeleccionado),
        onCambiarValor: setValorFaltasEdit,
        onConfirmar: () => confirmarCorreccionFaltas(equipoActivo, jugadorSeleccionado?.id),
        onCancelar: cancelarCorreccionFaltas,
      }}
    />
  ) : null;

  const copiarLinkFooter = (token) => {
    navigator.clipboard?.writeText(`${window.location.origin}/escena/${token}`);
    setCopiadoFooter(token);
    setTimeout(() => setCopiadoFooter(null), 2000);
  };



  const escenaMarcadorActual = escenas.find((e) => e.tipo === 'marcador');

  // Acta oficial: PDF (con las firmas, que no viajan en el estado), cierre y desbloqueo.
  const actaCerrada = Boolean(partido.acta?.cerrada);
  const imprimirActaOficial = () => api.obtenerActa(partido.id).then((d) => imprimirActa(partido, d.acta)).catch((e) => setError(e.message || 'No se pudo abrir el acta'));
  const imprimirFiba = () => api.obtenerActa(partido.id).then((d) => imprimirPlanillaFiba(partido, d.acta, d.eventos)).catch((e) => setError(e.message || 'No se pudo abrir la planilla FIBA'));
  const desbloquearPlanilla = () => {
    if (window.confirm('¿Desbloquear la planilla? Las firmas del acta se descartan (habrá que firmar de nuevo) y el desbloqueo queda registrado.')) emitirAccion('ACTA_DESBLOQUEAR');
  };
  const botonesActa = (
    <>
      <button className="btn-secundario" onClick={imprimirActaOficial} title="Acta oficial lista para imprimir o Guardar como PDF">📄 Acta oficial (PDF)</button>
      <button className="btn-secundario" onClick={imprimirFiba} title="Planilla con formato FIBA: faltas, tiempos muertos y marcador acumulado">🏀 Planilla FIBA</button>
      {actaCerrada
        ? <button className="btn-secundario" onClick={desbloquearPlanilla}>🔓 Desbloquear planilla</button>
        : <button className="btn-primario" onClick={() => { setMostrarResumen(false); setMostrarActa(true); }}>✍ Cerrar y firmar acta</button>}
    </>
  );

  const reproducirNomina = (modo) => emitirAccion('NOMINA_REPRODUCIR', { modo, ocultarMarcador });
  // Presentación automática por dorsal (menor a mayor). Cada paso manda la
  // lista acumulada de ESE equipo: el último es quien entra en grande y el
  // resto queda en la fila de abajo (ver VistaNomina, modo 'presentacion').
  const ordenarPorDorsal = (roster) => [...roster].sort((a, b) => {
    const da = Number.isFinite(Number(a.dorsal)) && a.dorsal !== null ? Number(a.dorsal) : 999;
    const db = Number.isFinite(Number(b.dorsal)) && b.dorsal !== null ? Number(b.dorsal) : 999;
    return da - db || (a.nombre || '').localeCompare(b.nombre || '');
  });
  const colaPresentacion = (cual) => [
    ...(cual !== 'visita' ? ordenarPorDorsal(partido.equipoLocal.roster).map((j) => ({ equipo: 'local', jugador: j })) : []),
    ...(cual !== 'local' ? ordenarPorDorsal(partido.equipoVisita.roster).map((j) => ({ equipo: 'visita', jugador: j })) : []),
  ];
  const detenerPresentacion = () => {
    clearTimeout(presentacionTimerRef.current);
    setPresentacionAuto(null);
  };
  const segundosDiseno = Number(escenaMarcadorActual?.capas?.presentacionSegundosJugador) || 4;
  // Capas que el diseño tiene apagadas: sus botones se desactivan (si no, se tocan y no sale nada al aire).
  // Sin diseño personalizado todas están prendidas (mismo criterio que EscenaPublica).
  const capaApagada = (clave) => escenaMarcadorActual?.capas?.[clave] === false;
  const sinNomina = capaApagada('mostrarNomina');
  const sinIntertanto = capaApagada('mostrarIntertanto');
  const avisoCapa = 'Apagado en el diseño del marcador (Personalizar)';
  const segundosPorJugador = segundosPresentacion ?? segundosDiseno;
  const iniciarPresentacion = () => {
    clearTimeout(presentacionTimerRef.current);
    const cola = colaPresentacion(equipoPresentar);
    if (!cola.length) return;
    const espera = segundosPorJugador * 1000;
    const paso = (k) => {
      const actual = cola[k];
      const ids = cola.slice(0, k + 1).filter((c) => c.equipo === actual.equipo).map((c) => c.jugador.id);
      emitirAccion('NOMINA_REPRODUCIR', { modo: 'presentacion', equipo: actual.equipo, jugadorIds: ids, ocultarMarcador });
      setPresentacionAuto({ paso: k + 1, total: cola.length, jugador: actual.jugador });
      presentacionTimerRef.current = setTimeout(() => (k + 1 < cola.length ? paso(k + 1) : setPresentacionAuto(null)), espera);
    };
    paso(0);
  };

  // Dos operadores: una tablet maneja reloj/período/posesión/tiempos muertos y
  // la otra las jugadas con estadísticas. Cada una elige su uso (se recuerda en el equipo).
  const selectorModoTablet = (
    <div className="mt-tipo mv-config-tipos" role="group" aria-label="Uso de esta tablet">
      {MODOS_TABLET.map((m) => <button key={m.id} type="button" title={m.ayuda} className={modoTablet === m.id ? 'activo' : ''} onClick={() => elegirModoTablet(m.id)}>{m.etiqueta}</button>)}
    </div>
  );

  // Piezas que cada tipo de mesa ubica en otro lugar (mismos botones, mismas acciones).
  const botonesPantallas = [['previa', '🎬 Previa'], ['final', '🏁 Final'], ['mvp', '⭐ Jugadora del partido']].map(([modo, etiqueta]) => (
    <button key={modo} className={pantallaEspecial === modo ? 'btn-peligro-suave' : 'btn-secundario'} onClick={() => mostrarPantalla(modo)} title="Se muestra en la transmisión; tocá de nuevo para sacarla">
      {pantallaEspecial === modo ? `✕ Quitar ${etiqueta.replace(/^\S+ /, '')}` : etiqueta}
    </button>
  ));
  const botonesAire = (
    <>
      <button className={`mv-pill ${!marcadorOculto ? 'activa' : 'mv-pill-alerta'}`} onClick={alternarVisibilidadMarcador}>
        {marcadorOculto ? '🚫 Marcador Oculto' : '🟢 Marcador Visible'}
      </button>
      <button
        className={`mv-pill ${alertaMarcador?.texto === 'ENTRETIEMPO' ? 'mv-pill-alerta' : ''}`}
        title="Oculta el marcador y muestra un cartel de ENTRETIEMPO del mismo tamaño, hasta volver a tocar el botón"
        onClick={() => dispararAlertaMarcador('ENTRETIEMPO')}
      >
        {alertaMarcador?.texto === 'ENTRETIEMPO' ? '🚫 Quitar Entretiempo' : '⏸ Entretiempo'}
      </button>
      <button
        className={`mv-pill ${intertantoActivo ? 'mv-pill-alerta' : 'mv-pill-destacada'}`}
        disabled={sinIntertanto && !intertantoActivo}
        title={sinIntertanto ? avisoCapa : 'Muestra en la transmisión el resumen entre cuartos: marcador, puntos por cuarto y, si hay nóminas, comparativa y líderes. Se quita solo al volver a arrancar el reloj.'}
        onClick={alternarIntertanto}
      >
        {intertantoActivo ? '■ Quitar Intertanto' : '📊 Intertanto'}
      </button>
      {escenaMarcadorActual && (
        <button className="mv-pill" onClick={() => copiarLinkFooter(escenaMarcadorActual.public_token)}>
          {copiadoFooter === escenaMarcadorActual.public_token ? '✓ Enlace copiado' : '🔗 Copiar enlace del marcador'}
        </button>
      )}
    </>
  );
  const disparadoresMesa = (
    <div className="mv-disparadores mv-disparadores-compacto">
      <div className="mv-aire-botones">
        <button className="mv-pill" disabled={sinNomina} title={sinNomina ? avisoCapa : 'Mostrar la nómina de Local'} onClick={() => reproducirNomina('local')}>👥 Nómina Local</button>
        <button className="mv-pill" disabled={sinNomina} title={sinNomina ? avisoCapa : 'Mostrar la nómina de Visita'} onClick={() => reproducirNomina('visita')}>👥 Nómina Visita</button>
        <button className="mv-pill" disabled={sinNomina} title={sinNomina ? avisoCapa : 'Mostrar las dos nóminas'} onClick={() => reproducirNomina('ambos')}>👥 Ambas nóminas</button>
        <button
          className={`mv-pill mv-pill-destacada ${mostrarPresentacion ? 'activo' : ''}`}
          disabled={sinNomina}
          title={sinNomina ? avisoCapa : 'Presentar a cada jugador/a de a uno, con foto y nombre en grande'}
          onClick={() => { setAireAbierto(false); setMostrarPresentacion(true); }}
        >
          🎬 Presentar jugadores
        </button>
      </div>
      {sinNomina && <p className="mv-texto-tenue" style={{ margin: '4px 0 0', fontSize: 12 }}>La nómina está apagada en el diseño de este marcador: prendela en Personalizar → Nómina para usar estos botones.</p>}
      <label className="mv-check-detalle mv-aire-check" title="Ocultar el marcador mientras se muestra la nómina">
        <input type="checkbox" checked={ocultarMarcador} onChange={(e) => setOcultarMarcador(e.target.checked)} />
        Ocultar el marcador mientras se muestra la nómina
      </label>
    </div>
  );

  return (
    <div className={`${embebido ? '' : 'pagina'} ${enPantallaCompleta ? 'mv-raiz-completa' : ''}`} ref={mesaRaizRef}>
      {error && <p className="mensaje-error">{error}</p>}

      {partido.estado === 'en_curso' && !modoApp && (
        <div className="mt-tipo-wrap">
          <span>Tipo de mesa</span>
          <div className="mt-tipo" role="group" aria-label="Tipo de mesa">
            {TIPOS_MESA.map((t) => <button key={t.id} type="button" className={tipoMesa === t.id ? 'activo' : ''} onClick={() => elegirTipoMesa(t.id)}>{t.etiqueta}</button>)}
          </div>
          <span>Uso</span>
          {selectorModoTablet}
        </div>
      )}
      {!(modoApp && partido.estado === 'en_curso') && <div className="fila-form">
        <button className="btn-secundario" onClick={() => setMostrarResumen(true)}>📊 Resumen / intertanto</button>
        {clasica && botonesPantallas}
        <button className="btn-secundario" onClick={() => setMostrarGestionEscenas((v) => !v)}>
          {mostrarGestionEscenas ? 'Ocultar gestión de escenas' : 'Gestión avanzada de escenas'}
        </button>
      </div>}

      {mostrarGestionEscenas && !(modoApp && partido.estado === 'en_curso') && (
        <PanelEscenas escenas={escenas} disenos={disenos} onCambio={cargarEscenas} />
      )}

      {/* Armar equipos (nómina + quinteto) ya no pasa acá — se hace antes,
          en "Personalizar tablero → Equipos", así que el partido ya nace
          "en_curso" directo a la mesa en vivo. */}

      {partido.estado === 'en_curso' && (
        <div className={`mv-wrap ${actaCerrada ? 'mv-solo-lectura' : ''} mv-tipo-${tipoMesa} ${temaMesa !== 'original' ? `mt-tema mt-tema-${temaMesa}` : ''} ${modoApp ? 'mv-app' : ''} mv-columna-control mv-control-${ladoControl} ${modoApp || enPantallaCompleta ? 'mv-pantalla-completa' : ''} ${modoTablet !== 'completo' ? `mv-modo-${modoTablet}` : ''}`} ref={mesaEnVivoRef} style={{ '--mt-local': partido.equipoLocal.color || '#ff3b30', '--mt-visita': partido.equipoVisita.color || '#0a84ff' }}>
          {/* Teléfono o tablet en vertical: la mesa se usa solo en horizontal (en PC no aparece). */}
          <div className="mv-girar" role="alert">
            <span className="mv-girar-icono" aria-hidden="true">📱</span>
            <b>Gira el dispositivo a horizontal</b>
            <small>La Mesa de control se usa con la pantalla en horizontal.</small>
          </div>
          {actaCerrada && (
            <div className="mv-acta-cerrada" role="status">
              <span>🔒 <b>ACTA OFICIAL CERRADA Y FIRMADA</b> · Estadísticas bloqueadas (solo lectura)</span>
              <button type="button" className="mv-pill" onClick={imprimirActaOficial}>📄 Acta PDF</button>
              <button type="button" className="mv-pill" onClick={imprimirFiba}>🏀 Planilla FIBA</button>
              <button type="button" className="mv-pill" onClick={desbloquearPlanilla}>🔓 Desbloquear planilla</button>
            </div>
          )}
          {finCuarto && (
            <div className="mv-fin-cuarto" role="dialog" aria-label="Fin del cuarto">
              <div className="mv-fin-cuarto-cabeza">
                <span className="mv-fin-cuarto-icono" aria-hidden="true">⏱</span>
                <div>
                  <p className="mv-fin-cuarto-titulo">Terminó el {etiquetaPeriodo(finCuarto.periodo || partido.periodo)}</p>
                  <p className="mv-fin-cuarto-texto">
                    {intertantoActivo
                      ? 'Intertanto en pantalla. Se quita solo al iniciar el próximo cuarto o al cambiar el período.'
                      : '¿Mostrar el intertanto en la transmisión?'}
                  </p>
                </div>
                <button type="button" className="mv-panel-cerrar" onClick={() => setFinCuarto(null)} title="Cerrar aviso">✕</button>
              </div>
              <div className="mv-fin-cuarto-botones">
                {intertantoActivo ? (
                  <button type="button" className="mv-pill mv-pill-alerta" onClick={alternarIntertanto}>■ Quitar intertanto</button>
                ) : (
                  <>
                    <button type="button" className="mv-btn-electrico" onClick={alternarIntertanto}>📊 Mostrar intertanto</button>
                    <button type="button" className="mv-pill" onClick={() => setFinCuarto(null)}>Ahora no</button>
                  </>
                )}
              </div>
            </div>
          )}
          {modoApp && mostrarGestionEscenas && (
            <div className="mv-panel-fondo mv-escenas-fondo" onClick={() => setMostrarGestionEscenas(false)}>
              <div className="mv-escenas-caja" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="mv-panel-cerrar" onClick={() => setMostrarGestionEscenas(false)} title="Cerrar">✕</button>
                <PanelEscenas escenas={escenas} disenos={disenos} onCambio={cargarEscenas} />
              </div>
            </div>
          )}
          {modoApp ? (
            <div className="mv-barra-app">
          <aside className={`mv-aire ${aireAbierto ? 'abierto' : ''}`} aria-label="Gráficos en pantalla">
            <button type="button" className="mv-aire-titulo" onClick={() => setAireAbierto((v) => !v)} aria-expanded={aireAbierto}>
              <span>📺 En pantalla</span>
              <span className="mv-aire-resumen">{[!marcadorOculto && 'Marcador', intertantoActivo && 'Intertanto', pantallaEspecial && ({ previa: 'Previa', final: 'Final', mvp: 'Jugadora del partido', tabla: 'Tabla' })[pantallaEspecial], alertaMarcador?.texto === 'ENTRETIEMPO' && 'Entretiempo'].filter(Boolean).join(' · ') || 'Nada al aire'}</span>
              <span className="mv-aire-flecha">{aireAbierto ? '▴' : '▾'}</span>
            </button>
            <div className="mv-aire-cuerpo">
              <p className="mv-aire-seccion">Marcador</p>
              <div className="mv-aire-botones">{botonesAire}</div>
              <p className="mv-aire-seccion">Pantallas grandes</p>
              <div className="mv-aire-botones">{botonesPantallas}</div>
              <p className="mv-aire-seccion">Nómina</p>
              {disparadoresMesa}
            </div>
          </aside>
              <div className="mv-barra-rapida">
                <button className="mv-pill mv-deshacer" disabled={!partido.ultimaJugada} onClick={deshacerUltima} title={partido.ultimaJugada ? `Deshacer: ${describirUltima(partido.ultimaJugada)} (Ctrl+Z)` : 'Nada para deshacer'}>
                  ↶ {partido.ultimaJugada ? <>Deshacer <small>{describirUltima(partido.ultimaJugada)}</small></> : 'Nada para deshacer'}
                </button>
                <span className={`mv-pill ${conectado ? 'mv-ok' : 'mv-pill-alerta'}`} title={conectado ? 'Conectado al servidor' : 'Sin conexión: las jugadas se guardan en este equipo y se envían solas al volver'}>
                  {conectado ? '🟢 Conectado' : `🔴 Sin conexión${pendientes ? ` · ${pendientes} por enviar` : ''}`}
                </span>
                {escenaMarcadorActual && (
                  <span className={`mv-pill ${viewersMarcador > 0 ? 'mv-ok' : 'mv-pill-alerta'}`} title="Fuentes (OBS u otro navegador) con el enlace del marcador abierto">
                    {viewersMarcador === null ? '📡 …' : viewersMarcador > 0 ? `📡 OBS: ${viewersMarcador}` : '📡 OBS: nadie'}
                  </span>
                )}
                <button className="mv-pill" onClick={alternarPantallaCompleta}>{enPantallaCompleta ? '✕ Salir' : '⛶ Pantalla completa'}</button>
                <button className={`mv-pill mv-btn-config ${verConfig ? 'activa' : ''}`} onClick={() => setVerConfig(true)} title="Configuración de la mesa">⚙ Configuración</button>
                <button className="mv-pill mv-pill-peligro mv-btn-finalizar" onClick={finalizarPartido} title="Finalizar el partido (después se puede reiniciar con el mismo enlace)">⏹ Finalizar</button>
              </div>
            </div>
          ) : (
            <>
          <div className="mv-topbar">
            <span className={`mv-pill ${conectado ? '' : 'mv-pill-alerta'}`} title={conectado ? 'Conectado al servidor' : 'Sin conexión: las jugadas se guardan y se envían solas al volver'}>
              {conectado ? '🟢 Conectado' : `🔴 Sin conexión · ${pendientes ? `${pendientes} por enviar` : 'se envía al volver'}`}
            </span>
            <button className="mv-pill" disabled={!partido.ultimaJugada} onClick={deshacerUltima} title="Deshacer la última jugada (Ctrl+Z)">
              ↶ {partido.ultimaJugada ? `Deshacer: ${describirUltima(partido.ultimaJugada)}` : 'Nada para deshacer'}
            </button>
            <button className={`mv-pill ${bocinaActiva ? 'activa' : ''}`} onClick={alternarBocina} title="Bocina al terminar cada cuarto">
              {bocinaActiva ? '🔔 Bocina' : '🔕 Bocina'}
            </button>
            <button className={`mv-pill ${ladoControl !== 'centro' ? 'activa' : ''}`} onClick={alternarLadoControl} title="Columna de control entre Local y Visita, a la derecha o a la izquierda (tocá para cambiar)">
              ✋ Control {etiquetaLadoControl}
            </button>
            <button className={`mv-pill ${verAtajos ? 'activa' : ''}`} onClick={() => setVerAtajos((v) => !v)} title="Teclado numérico como deck: elegí qué hace cada tecla">⌨️ Teclado / deck</button>
            {verAtajos && <ConfigTeclado mapa={mapaTeclado} onCambiar={cambiarMapaTeclado} />}
            {/* A diferencia de "Mesa simple" (navega a otra página, no tiene
                sentido ofrecerlo adentro de "Juego en vivo" embebido), este
                botón solo copia al portapapeles — no saca de la pantalla, así
                que se muestra siempre, embebido o no. Antes quedaba escondido
                acá también, y "Juego en vivo" (el lugar donde de verdad se
                arma cada partido) es justo donde más falta hace. */}
            <button
              className={`mv-pill ${partido.sincronizacionCamara?.activo ? (lectorEstado?.conectado ? 'activa' : 'mv-pill-alerta') : ''}`}
              onClick={() => setMostrarCamara(true)}
              title="Leer el marcador del estadio (reloj, puntos, cuarto, faltas) con la cámara de un celular, o dejarlo manual"
            >
              {!partido.sincronizacionCamara?.activo
                ? '📷 Marcador: manual'
                : lectorEstado?.conectado ? '📷 Marcador por cámara ●' : '📷 Cámara sin señal'}
            </button>
            <button className="mv-pill" onClick={alternarPantallaCompleta}>
              {enPantallaCompleta ? '✕ Salir de Pantalla Completa' : '⛶ Pantalla Completa'}
            </button>
            {clasica && botonesAire}
            {escenaMarcadorActual && (
              <span
                className={`mv-viewers ${viewersMarcador > 0 ? 'conectado' : 'desconectado'}`}
                title="Cuántas fuentes (OBS u otro navegador) tienen abierto ahora mismo el enlace del marcador"
              >
                {viewersMarcador === null
                  ? '… viendo el enlace'
                  : viewersMarcador > 0
                    ? `🟢 ${viewersMarcador} conectado${viewersMarcador === 1 ? '' : 's'}`
                    : '🔴 Nadie está mirando el enlace'}
              </span>
            )}
            <span className="mv-topbar-separador" />
            <details className="mv-mas">
              <summary className="mv-pill">☰ Más</summary>
              <div className="mv-mas-menu">
                {!embebido && <Link className="mv-pill" to={`/mesa/${id}/simple`}>📋 Mesa simple</Link>}
                {!embebido && escenaMarcadorActual?.diseno_id && <Link className="mv-pill" to={`/disenos?editar=${escenaMarcadorActual.diseno_id}`}>🎨 Personalizar</Link>}
                <button className="mv-pill" title="Vuelve el marcador a 0-0 para empezar otro partido — el enlace de OBS no cambia" onClick={reiniciarPartido}>↺ Reiniciar Partido</button>
                <button className="mv-pill mv-pill-peligro" title="El enlace de OBS sigue funcionando después de finalizar" onClick={finalizarPartido}>⏹ Finalizar Partido</button>
              </div>
            </details>
          </div>


              {clasica ? disparadoresMesa : (
              <aside className={`mv-aire ${aireAbierto ? 'abierto' : ''}`} aria-label="Gráficos en pantalla">
                <button type="button" className="mv-aire-titulo" onClick={() => setAireAbierto((v) => !v)} aria-expanded={aireAbierto}>
                  <span>📺 En pantalla</span>
                  <span className="mv-aire-resumen">{[!marcadorOculto && 'Marcador', intertantoActivo && 'Intertanto', pantallaEspecial && ({ previa: 'Previa', final: 'Final', mvp: 'Jugadora del partido', tabla: 'Tabla' })[pantallaEspecial], alertaMarcador?.texto === 'ENTRETIEMPO' && 'Entretiempo'].filter(Boolean).join(' · ') || 'Nada al aire'}</span>
                  <span className="mv-aire-flecha">{aireAbierto ? '▴' : '▾'}</span>
                </button>
                <div className="mv-aire-cuerpo">
                  <p className="mv-aire-seccion">Marcador</p>
                  <div className="mv-aire-botones">{botonesAire}</div>
                  <p className="mv-aire-seccion">Pantallas grandes</p>
                  <div className="mv-aire-botones">{botonesPantallas}</div>
                  <p className="mv-aire-seccion">Nómina</p>
                  {disparadoresMesa}
                </div>
              </aside>
              )}
            </>
          )}

          {modoApp && verConfig && (
            <div className="mv-panel-fondo mv-escenas-fondo" onClick={() => setVerConfig(false)}>
              <div className="mv-escenas-caja mv-config-caja" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Configuración de la mesa">
                <button type="button" className="mv-panel-cerrar" onClick={() => setVerConfig(false)} title="Cerrar">✕</button>
                <h3 className="mv-config-titulo">⚙ Configuración de la mesa</h3>
                <p className="mv-config-seccion">Tipo de mesa</p>
                <div className="mt-tipo mv-config-tipos" role="group" aria-label="Tipo de mesa">
                  {TIPOS_MESA.map((t) => <button key={t.id} type="button" className={tipoMesa === t.id ? 'activo' : ''} onClick={() => elegirTipoMesa(t.id)}>{t.etiqueta}</button>)}
                </div>
                <p className="mv-config-seccion">Uso de esta tablet</p>
                {selectorModoTablet}
                <p className="mv-config-seccion">Estilo y color</p>
                <div className="mv-config-colores">
                  {TEMAS_MESA.map((t) => (
                    <button key={t.id} type="button" className={`mv-config-color mt-muestra-${t.id} ${temaMesa === t.id ? 'activo' : ''}`} onClick={() => elegirTemaMesa(t.id)}>
                      <span className="mv-config-muestra" aria-hidden="true" />{t.etiqueta}
                    </button>
                  ))}
                </div>
                <p className="mv-config-seccion">Botones en pantalla (todas las mesas)</p>
                <div className="mv-config-checks">
                  {SECCIONES_MESA.map((x) => (
                    <label key={x.id} className="mv-config-check">
                      <input type="checkbox" checked={Boolean(verSecciones[x.id])} onChange={() => alternarSeccion(x.id)} /> {x.etiqueta}
                    </label>
                  ))}
                </div>
                <p className="mv-config-seccion">Mesa</p>
                <div className="mv-config-botones">
                  <button className="mv-pill" onClick={() => { setVerConfig(false); setMostrarResumen(true); }}>📊 Resumen / intertanto</button>
                  <button className={`mv-pill ${bocinaActiva ? 'activa' : ''}`} onClick={alternarBocina}>{bocinaActiva ? '🔔 Bocina: sí' : '🔕 Bocina: no'}</button>
                  <button className={`mv-pill ${ladoControl !== 'centro' ? 'activa' : ''}`} onClick={alternarLadoControl}>✋ Control: {etiquetaLadoControl}</button>
                  <button className={`mv-pill ${partido.sincronizacionCamara?.activo ? (lectorEstado?.conectado ? 'activa' : 'mv-pill-alerta') : ''}`} onClick={() => { setVerConfig(false); setMostrarCamara(true); }} title="Leer el marcador del estadio con la cámara de un celular, o dejarlo manual">
                    {!partido.sincronizacionCamara?.activo ? '📷 Marcador: manual' : lectorEstado?.conectado ? '📷 Marcador por cámara ●' : '📷 Cámara sin señal'}
                  </button>
                  <button className={`mv-pill ${cancha2d ? 'activa' : ''}`} onClick={alternarCancha2d} title="Marcar en la cancha desde dónde fue cada tiro">📍 Cancha 2D: {cancha2d ? 'sí' : 'no'}</button>
                  <button className={`mv-pill ${verAtajos ? 'activa' : ''}`} onClick={() => setVerAtajos((v) => !v)}>⌨️ Teclado / deck</button>
                  <button className="mv-pill" onClick={() => { setVerConfig(false); setMostrarGestionEscenas(true); }}>🎬 Escenas</button>
                </div>
                {verAtajos && <ConfigTeclado mapa={mapaTeclado} onCambiar={cambiarMapaTeclado} />}
                <p className="mv-config-seccion">Partido</p>
                <div className="mv-config-botones">
                  <button className="mv-pill" onClick={() => { setVerConfig(false); abrirNomina('local'); }}>🔄 Equipo local: {partido.equipoLocal.nombre}</button>
                  <button className="mv-pill" onClick={() => { setVerConfig(false); abrirNomina('visita'); }}>🔄 Equipo visita: {partido.equipoVisita.nombre}</button>
                  {!embebido && <Link className="mv-pill" to="/partidos">← Partidos</Link>}
                  {!embebido && <Link className="mv-pill" to={`/mesa/${id}/simple`}>📋 Mesa simple</Link>}
                  {!embebido && escenaMarcadorActual?.diseno_id && <Link className="mv-pill" to={`/disenos?editar=${escenaMarcadorActual.diseno_id}`}>🎨 Personalizar</Link>}
                  <button className="mv-pill" title="Vuelve el marcador a 0-0 para empezar otro partido — el enlace de OBS no cambia" onClick={() => { setVerConfig(false); reiniciarPartido(); }}>↺ Reiniciar partido</button>
                  <button className="mv-pill mv-pill-peligro" title="El enlace de OBS sigue funcionando después de finalizar" onClick={() => { setVerConfig(false); finalizarPartido(); }}>⏹ Finalizar partido</button>
                </div>
              </div>
            </div>
          )}

          {mostrarPresentacion && (
            <div className="mv-panel-fondo mv-escenas-fondo" onClick={() => setMostrarPresentacion(false)}>
              <div className="mv-escenas-caja mv-pres-caja" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Presentación de jugadores">
                <button type="button" className="mv-panel-cerrar" onClick={() => setMostrarPresentacion(false)} title="Cerrar">✕</button>
                <h3 className="mv-config-titulo">🎬 Presentación</h3>
                <p className="mv-pres-ayuda">Se presenta a cada jugador/a de a uno, del número más bajo al más alto, con foto y nombre en grande.</p>
                <p className="mv-config-seccion">1 · ¿A quién presentamos?</p>
                <div className="mv-pres-equipos">
                  {[
                    ['local', partido.equipoLocal.nombre, partido.equipoLocal.color, partido.equipoLocal.logo_url, partido.equipoLocal.roster.length],
                    ['visita', partido.equipoVisita.nombre, partido.equipoVisita.color, partido.equipoVisita.logo_url, partido.equipoVisita.roster.length],
                    ['ambos', 'Ambos', null, null, partido.equipoLocal.roster.length + partido.equipoVisita.roster.length],
                  ].map(([id, nombre, color, logo, n]) => (
                    <button key={id} type="button" className={`mv-pres-equipo ${equipoPresentar === id ? 'activo' : ''}`} style={{ '--pres-color': color || '#8e8e93' }} disabled={Boolean(presentacionAuto)} onClick={() => setEquipoPresentar(id)}>
                      {logo ? <img src={logo} alt="" /> : <span className="mv-pres-equipo-icono" aria-hidden="true">{id === 'ambos' ? '⇄' : nombre.charAt(0)}</span>}
                      <span className="mv-pres-equipo-nombre">{nombre}</span>
                      <span className="mv-pres-equipo-n">{id === 'ambos' ? `local y después visita · ${n}` : `${n} jugadores`}</span>
                    </button>
                  ))}
                </div>
                <p className="mv-config-seccion">2 · Orden de salida</p>
                <div className="mv-pres-orden">
                  {colaPresentacion(equipoPresentar).map((c, k) => (
                    <span key={`${c.equipo}-${c.jugador.id}`} className={`mv-pres-chip ${presentacionAuto && k < presentacionAuto.paso - 1 ? 'hecho' : ''} ${presentacionAuto && k === presentacionAuto.paso - 1 ? 'actual' : ''}`} style={{ '--pres-color': c.equipo === 'local' ? partido.equipoLocal.color : partido.equipoVisita.color }}>
                      #{c.jugador.dorsal ?? '–'}
                    </span>
                  ))}
                  {colaPresentacion(equipoPresentar).length === 0 && <span className="mv-texto-tenue">Este equipo no tiene jugadores cargados.</span>}
                </div>
                <p className="mv-config-seccion">3 · Tiempo y salida</p>
                {presentacionAuto ? (
                  <div className="mv-pres-curso">
                    <div className="mv-pres-barra"><span style={{ width: `${(presentacionAuto.paso / presentacionAuto.total) * 100}%` }} /></div>
                    <p className="mv-pres-ahora">En pantalla ({presentacionAuto.paso} de {presentacionAuto.total}): <b>#{presentacionAuto.jugador.dorsal ?? '–'} {presentacionAuto.jugador.nombre}</b></p>
                    <button type="button" className="mv-pill mv-pill-alerta mv-pres-boton" onClick={detenerPresentacion}>■ Detener presentación</button>
                  </div>
                ) : (
                  <div className="mv-pres-salida">
                    <label className="mv-pres-segundos">
                      Segundos por jugador
                      <select className="mv-select" value={segundosPorJugador} onChange={(e) => setSegundosPresentacion(Number(e.target.value))}>
                        {[...new Set([2, 3, 4, 5, 6, 8, 10, segundosPorJugador])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n} s{n === segundosDiseno ? ' (diseño)' : ''}</option>)}
                      </select>
                    </label>
                    <button type="button" className="mv-btn-electrico mv-pres-boton" disabled={!colaPresentacion(equipoPresentar).length} onClick={iniciarPresentacion}>▶ Play</button>
                  </div>
                )}
              </div>
            </div>
          )}
          {presentacionAuto && !mostrarPresentacion && (
            <button type="button" className="mv-pres-flotante" onClick={() => setMostrarPresentacion(true)} title="Ver la presentación en curso">
              🎬 Presentando {presentacionAuto.paso}/{presentacionAuto.total} · #{presentacionAuto.jugador.dorsal ?? '–'}
            </button>
          )}

          {jugadoresDescalificadosEnCancha.length > 0 && (
            <div className="mensaje-error" style={{ marginBottom: 12 }}>
              Sustitución obligatoria: {jugadoresDescalificadosEnCancha.map((j) => `#${j.dorsal ?? '-'} ${j.nombre} (${j.equipo})`).join(', ')}
            </div>
          )}

          {/* Barra de marcador: los puntajes quedan siempre pegados al reloj
              central (a la derecha en Local, a la izquierda en Visita),
              nombre/logo hacia el borde exterior de la pantalla. Las "F"
              que se ven acá (y en el marcador real, todas las plantillas)
              son faltasPeriodoLocal/Visita — las del PERÍODO actual (se
              reinician solas en cada cuarto/prórroga, ver fijarPeriodo en
              el backend), no el total del partido — es lo que de verdad
              importa para saber cuándo el rival entra en bonus. El total
              del partido completo (faltasLocal/Visita) sigue existiendo
              en el estado por si hace falta en otro lado, pero ya no se
              muestra como el contador de "F" en ningún lugar. */}
          {dorsalTecla !== null && (
            <div className="mv-aviso-tecla dorsal" role="status">
              Jugador # <b>{dorsalTecla || '_'}</b> · {(equipoActivo === 'local' ? partido.equipoLocal : partido.equipoVisita).nombre}
              <small>Enter confirma · Esc cancela</small>
            </div>
          )}
          {avisoTecla && dorsalTecla === null && <div key={avisoTecla.n} className="mv-aviso-tecla" role="status">⌨ {avisoTecla.texto}</div>}
          {tiroPendiente && (
            <SelectorCancha
              titulo={`${tiroPendiente.tipo === 'PUNTO' ? `+${tiroPendiente.payload.puntos}` : `${tiroPendiente.payload.puntos}P fallado`} · ${tiroPendiente.jugador ? `#${tiroPendiente.jugador.dorsal ?? '–'} ${tiroPendiente.jugador.nombre}` : tiroPendiente.equipo.nombre}`}
              puntos={tiroPendiente.payload.puntos}
              color={tiroPendiente.equipo.color}
              onElegir={(ubicacion) => { emitirAccion(tiroPendiente.tipo, { ...tiroPendiente.payload, ubicacion }); setTiroPendiente(null); }}
              onOmitir={() => { emitirAccion(tiroPendiente.tipo, tiroPendiente.payload); setTiroPendiente(null); }}
            />
          )}
          {pro ? (
            <MesaPro
              partido={partido}
              enCancha={enCanchaDelEquipo}
              banca={bancaDelEquipo}
              rosterJuego={rosterJuego}
              equipoActivo={equipoActivo}
              jugadorSeleccionadoId={jugadorSeleccionadoId}
              setEquipoActivo={setEquipoActivo}
              setJugadorSeleccionadoId={setJugadorSeleccionadoId}
              emitirAccion={emitirAccion}
              emitirConCancha={emitirConCancha}
              cancha2d={cancha2d}
              alternarCancha2d={alternarCancha2d}
              ver={verSecciones}
              setAccionPendiente={setAccionPendiente}
              solicitarTimeout={solicitarTimeout}
              setModalQuinteto={setModalQuinteto}
              setModalConvocados={setModalConvocados}
              abrirNomina={abrirNomina}
              bocinaActiva={bocinaActiva}
              jugadas={jugadas}
              deshacer={deshacerUltima}
              describirUltima={describirUltima}
              onResumen={() => setMostrarResumen(true)}
            />
          ) : (<>
          <div className="mv-scorebar">
            <div className={`mv-equipo-box ${destacarTimeoutLocal ? 'mv-box-destacado' : ''}`} style={{ border: `1px solid ${partido.equipoLocal.color}88`, background: `${partido.equipoLocal.color}14` }}>
              <div className="mv-equipo-fila">
                {verSecciones.tiempos && <BotonTimeout restantes={partido.timeoutsLocal} destacado={destacarTimeoutLocal} onClick={() => solicitarTimeout('local')} />}
                {partido.equipoLocal.logo_url && <img className="mv-equipo-logo" src={partido.equipoLocal.logo_url} alt="" />}
                <div className="mv-equipo-nombres">
                  <span className="mv-equipo-etiqueta" style={{ color: partido.equipoLocal.color }}>LOCAL {partido.posesion === 'local' && '◀'}</span>
                  <span className="mv-equipo-nombre">{partido.equipoLocal.nombre}</span>
                </div>
                <PuntosCorregibles
                  valor={partido.ptsLocal}
                  destacado={destacarPtsLocal}
                  editando={editandoPuntos === 'local'}
                  valorEdit={valorPuntosEdit}
                  onEmpezar={() => empezarCorreccionPuntos('local')}
                  onCambiarValor={setValorPuntosEdit}
                  onConfirmar={confirmarCorreccionPuntos}
                  onCancelar={cancelarCorreccionPuntos}
                />
              </div>
              <div className="mv-equipo-pie">
                <FaltasEquipoCorregibles
                  valor={partido.faltasPeriodoLocal}
                  enBonus={Boolean(partido.bonusLocal)}
                  editando={editandoFaltasEquipo === 'local'}
                  valorEdit={valorFaltasEquipoEdit}
                  onEmpezar={() => empezarCorreccionFaltasEquipo('local')}
                  onCambiarValor={setValorFaltasEquipoEdit}
                  onConfirmar={confirmarCorreccionFaltasEquipo}
                  onCancelar={cancelarCorreccionFaltasEquipo}
                />
              </div>
            </div>

            <div className="mv-centro">
              <span className="mv-chip-competicion">Partido en curso</span>
              {/* Solo lectura acá — el control de verdad (editar a mano,
                  subir/bajar rápido) vive debajo de "Control de Partido",
                  más grande y pensado para el dedo, no para leer de reojo. */}
              <RelojLectura partido={partido} bocinaActiva={bocinaActiva} />
              <h4 className="mv-periodo-label">{etiquetaPeriodo(partido.periodo)}</h4>
              {verSecciones.posesionLados
                ? <BotonesPosesion partido={partido} emitirAccion={emitirAccion} />
                : <button className="mv-btn-posesion" onClick={() => emitirAccion('POSESION_TOGGLE')} title="Cambiar posesión">⇄</button>}
            </div>

            <div className={`mv-equipo-box visita ${destacarTimeoutVisita ? 'mv-box-destacado' : ''}`} style={{ border: `1px solid ${partido.equipoVisita.color}88`, background: `${partido.equipoVisita.color}14` }}>
              <div className="mv-equipo-fila">
                <PuntosCorregibles
                  valor={partido.ptsVisita}
                  destacado={destacarPtsVisita}
                  editando={editandoPuntos === 'visita'}
                  valorEdit={valorPuntosEdit}
                  onEmpezar={() => empezarCorreccionPuntos('visita')}
                  onCambiarValor={setValorPuntosEdit}
                  onConfirmar={confirmarCorreccionPuntos}
                  onCancelar={cancelarCorreccionPuntos}
                />
                <div className="mv-equipo-nombres">
                  <span className="mv-equipo-etiqueta" style={{ color: partido.equipoVisita.color }}>{partido.posesion === 'visita' && '▶'} VISITA</span>
                  <span className="mv-equipo-nombre">{partido.equipoVisita.nombre}</span>
                </div>
                {partido.equipoVisita.logo_url && <img className="mv-equipo-logo" src={partido.equipoVisita.logo_url} alt="" />}
                {verSecciones.tiempos && <BotonTimeout restantes={partido.timeoutsVisita} destacado={destacarTimeoutVisita} onClick={() => solicitarTimeout('visita')} />}
              </div>
              <div className="mv-equipo-pie">
                <FaltasEquipoCorregibles
                  valor={partido.faltasPeriodoVisita}
                  enBonus={Boolean(partido.bonusVisita)}
                  editando={editandoFaltasEquipo === 'visita'}
                  valorEdit={valorFaltasEquipoEdit}
                  onEmpezar={() => empezarCorreccionFaltasEquipo('visita')}
                  onCambiarValor={setValorFaltasEquipoEdit}
                  onConfirmar={confirmarCorreccionFaltasEquipo}
                  onCancelar={cancelarCorreccionFaltasEquipo}
                />
              </div>
            </div>
          </div>

          <div className="mv-layout-grid">
            <div className="mv-zona mv-zona-local">
              <div className="mv-zona-titulo-fila">
                <p className="mv-zona-titulo">Roster Local ({rosterJuego.local.length}/12)</p>
                <button type="button" className="mv-btn-nomina" onClick={() => setModalConvocados('local')}>
                  🎽 {partido.convocadosLocalIds?.length ? `Convocados (${partido.convocadosLocalIds.length})` : 'Convocados: todos'}
                </button>
                <button type="button" className="mv-btn-nomina" onClick={() => abrirNomina('local')}>🔄 Equipo / nómina</button>
              </div>
              <div className="mv-split local">
                <div className="mv-col exterior">
                  <h6>Banco Local ({bancaDelEquipo('local').length})</h6>
                  <div className="mv-banco-grid">
                    {bancaDelEquipo('local').map((j) => (
                      <BotonDorsal key={j.id} jugador={j} color={partido.equipoLocal.color} variante="banco" interactivo={false} />
                    ))}
                    {bancaDelEquipo('local').length === 0 && <p className="mv-texto-tenue" style={{ margin: 0 }}>Sin jugadoras/es de banca.</p>}
                  </div>
                </div>
                <div className="mv-col interior">
                  <h6>En Cancha (5) · Local</h6>
                  <div className="mv-cancha-grid">
                    {enCanchaDelEquipo('local').map((j) => (
                      <BotonDorsal
                        key={j.id}
                        jugador={j}
                        color={partido.equipoLocal.color}
                        interactivo
                        seleccionado={equipoActivo === 'local' && jugadorSeleccionadoId === j.id}
                        onClick={() => elegirJugador('local', j.id)}
                      />
                    ))}
                    {Array.from({ length: Math.max(0, 5 - enCanchaDelEquipo('local').length) }).map((_, idx) => <VacanteDorsal key={idx} />)}
                  </div>
                  <button type="button" className="mv-btn-quinteto" onClick={() => setModalQuinteto('local')}>✎ Editar quinteto</button>
                </div>
              </div>
            </div>

            <div className="mv-zona mv-zona-centro">
              <div className="mv-control-card">
                <h6>Reloj y período</h6>
                <select
                  className="mv-select mv-select-periodo-grande"
                  value={partido.periodo}
                  onChange={(e) => emitirAccion('PERIODO_FIJAR', { periodo: Number(e.target.value) })}
                  title="Elegir el cuarto/prórroga que se está jugando"
                >
                  {PERIODOS_DISPONIBLES.map((p) => <option key={p} value={p}>{etiquetaPeriodo(p)}</option>)}
                </select>
                {partido.relojCorriendo ? (
                  <button className="mv-btn-electrico mv-btn-electrico-grande mv-btn-reloj-play" onClick={() => emitirAccion('RELOJ_PAUSAR')}>⏸ Pausar</button>
                ) : (
                  <button className="mv-btn-electrico mv-btn-electrico-grande mv-btn-reloj-play" onClick={() => emitirAccion('RELOJ_INICIAR')}>▶ Iniciar</button>
                )}

              <RuedaReloj
                partido={partido}
                corriendo={partido.relojCorriendo}
                editando={editandoReloj}
                minutosEdit={minutosRelojEdit}
                segundosEdit={segundosRelojEdit}
                onCambiarMinutos={setMinutosRelojEdit}
                onCambiarSegundos={setSegundosRelojEdit}
                onEmpezarEdicion={empezarEdicionReloj}
                onConfirmarEdicion={confirmarEdicionReloj}
                onCancelarEdicion={cancelarEdicionReloj}
                onAjustar={(delta) => emitirAccion('RELOJ_AJUSTAR', { segundos: delta })}
                onReiniciar={() => emitirAccion('RELOJ_REINICIAR')}
              />

              <Posesion24 partido={partido} onFijar={(segundos) => emitirAccion('POSESION_FIJAR', { segundos })} />
              </div>

              {/* Con plantel, tocar cualquier jugador/a ya elige el equipo activo
                  solo (ver elegirJugador) — estos botones quedaban de adorno,
                  sin nada que hacer. Solo hacen falta cuando alguno de los dos
                  equipos juega "rápido" sin plantel: ahí no hay jugador que
                  tocar para activarlo, así que es la única forma de elegirlo. */}
              {(rosterJuego.local.length === 0 || rosterJuego.visita.length === 0) && (
                <div className="mv-acciones-segmentado">
                  <button className={`mv-acciones-segmento ${equipoActivo === 'local' && panelAccionesAbierto ? 'activo' : ''}`} onClick={() => elegirEquipoActivo('local')}>
                    Acciones Local
                  </button>
                  <button className={`mv-acciones-segmento ${equipoActivo === 'visita' && panelAccionesAbierto ? 'activo' : ''}`} onClick={() => elegirEquipoActivo('visita')}>
                    Acciones Visita
                  </button>
                </div>
              )}
              {bloqueJugadas}
            </div>

            <div className="mv-zona mv-zona-visita">
              <div className="mv-zona-titulo-fila">
                <p className="mv-zona-titulo">Roster Visita ({rosterJuego.visita.length}/12)</p>
                <button type="button" className="mv-btn-nomina" onClick={() => setModalConvocados('visita')}>
                  🎽 {partido.convocadosVisitaIds?.length ? `Convocados (${partido.convocadosVisitaIds.length})` : 'Convocados: todos'}
                </button>
                <button type="button" className="mv-btn-nomina" onClick={() => abrirNomina('visita')}>🔄 Equipo / nómina</button>
              </div>
              <div className="mv-split">
                <div className="mv-col interior">
                  <h6>En Cancha (5) · Visita</h6>
                  <div className="mv-cancha-grid">
                    {enCanchaDelEquipo('visita').map((j) => (
                      <BotonDorsal
                        key={j.id}
                        jugador={j}
                        color={partido.equipoVisita.color}
                        interactivo
                        seleccionado={equipoActivo === 'visita' && jugadorSeleccionadoId === j.id}
                        onClick={() => elegirJugador('visita', j.id)}
                      />
                    ))}
                    {Array.from({ length: Math.max(0, 5 - enCanchaDelEquipo('visita').length) }).map((_, idx) => <VacanteDorsal key={idx} />)}
                  </div>
                  <button type="button" className="mv-btn-quinteto" onClick={() => setModalQuinteto('visita')}>✎ Editar quinteto</button>
                </div>
                <div className="mv-col exterior">
                  <h6>Banco Visita ({bancaDelEquipo('visita').length})</h6>
                  <div className="mv-banco-grid">
                    {bancaDelEquipo('visita').map((j) => (
                      <BotonDorsal key={j.id} jugador={j} color={partido.equipoVisita.color} variante="banco" interactivo={false} />
                    ))}
                    {bancaDelEquipo('visita').length === 0 && <p className="mv-texto-tenue" style={{ margin: 0 }}>Sin jugadoras/es de banca.</p>}
                  </div>
                </div>
              </div>
            </div>
          </div>
          </>)}

          {/* Las acciones son siempre ventana emergente: el envoltorio evita la
              regla de "Por jugadora" que la fijaba en la grilla. */}
          <div style={{ display: 'contents' }}>{!pro && bloqueAcciones}</div>

        </div>
      )}

      {partido.estado === 'finalizado' && (
        <div className="pagina-centrada">
          <p>Este partido ya finalizó. Marcador final: {partido.ptsLocal} - {partido.ptsVisita}</p>
          <div className="fila-form" style={{ justifyContent: 'center' }}>
            {partido.guardado
              ? <span className="texto-tenue">✓ Guardado en Partidos</span>
              : tieneJugadas() && <button className="btn-primario" onClick={guardarPartido}>💾 Guardar partido</button>}
            <button className="btn-secundario" onClick={reiniciarPartido}>🔄 Reiniciar partido (mismo enlace)</button>
            {!embebido && <Link className="btn-secundario" to="/partidos">📊 Ver estadísticas en Partidos</Link>}
          </div>
        </div>
      )}

      {accionPendiente?.tipo === 'TIRO_LIBRE' && (
        <ModalTiroLibre
          onCerrar={() => setAccionPendiente(null)}
          onElegir={(combo) => {
            emitirAccion('TIRO_LIBRE', { equipo: accionPendiente.equipo, jugadorId: accionPendiente.jugadorId, ...combo });
            setAccionPendiente(null);
          }}
        />
      )}

      {accionPendiente?.tipo === 'CAMBIO' && (
        <ModalCambio
          banca={bancaDelEquipo(accionPendiente.equipo)}
          forzado={accionPendiente.forzado}
          onCerrar={() => {
            if (accionPendiente.forzado) cambiosOmitidosRef.current.add(accionPendiente.jugadorId);
            setAccionPendiente(null);
          }}
          onElegir={(jugadorEntraId) => {
            emitirAccion('SUSTITUCION', { equipo: accionPendiente.equipo, jugadorSaleId: accionPendiente.jugadorId, jugadorEntraId });
            setAccionPendiente(null);
            setJugadorSeleccionadoId(null);
          }}
        />
      )}

      {anotacionActual && (
        <AvisoAnotacion
          pendiente={anotacionActual}
          equipo={anotacionActual.equipo === 'visita' ? partido.equipoVisita : partido.equipoLocal}
          jugadoras={enCanchaDelEquipo(anotacionActual.equipo)}
          restantes={segundosAviso}
          onAsignar={(jugadorId) => {
            emitirAccion('ASIGNAR_ANOTACION', { eventoId: anotacionActual.eventoId, jugadorId });
            setAnotacionesPendientes((prev) => prev.filter((p) => p.eventoId !== anotacionActual.eventoId));
          }}
          onOmitir={() => setAnotacionesPendientes((prev) => prev.filter((p) => p.eventoId !== anotacionActual.eventoId))}
        />
      )}
      {mostrarCamara && (
        <PanelMarcadorCamara
          partido={partido}
          lector={lectorEstado}
          onCambiar={(config) => emitirAccion('SINCRONIZACION_CAMARA', config)}
          onCerrar={() => setMostrarCamara(false)}
        />
      )}
      {mostrarResumen && <ModalResumen partido={partido} intertantoActivo={intertantoActivo} sinIntertanto={sinIntertanto} onAlternarIntertanto={alternarIntertanto} onCerrar={() => setMostrarResumen(false)} botonesActa={botonesActa} />}
      {mostrarActa && <ModalActa partido={partido} onCerrar={() => setMostrarActa(false)} onCerrarActa={(datos) => { emitirAccion('ACTA_CERRAR', datos); setMostrarActa(false); }} />}

      {modalNomina && (
        <ModalRoster onCerrar={() => { setModalNomina(null); setModalElegirEquipo(false); }}>
          <div className="tarjeta mv-copiar-nomina">
            <div className="fila-form" style={{ flexWrap: 'wrap' }}>
              <button type="button" className="btn-primario" onClick={() => setModalElegirEquipo(true)}>
                🔄 Elegir equipo guardado
              </button>
              {rosterJuego[modalNomina].length > 0 && (
                <button type="button" className="btn-peligro-suave" onClick={() => quitarNominaEnMesa(modalNomina)}>
                  ✕ Quitar nómina de la mesa
                </button>
              )}
            </div>
            <p className="texto-tenue" style={{ margin: '6px 0 0', fontSize: 12 }}>
              Elegir una nómina la usa tal cual para este partido. Quitarla (o sacar un jugador con ✕) solo la saca de la mesa: los equipos guardados no se tocan.
            </p>
          </div>
          <FichaEquipoMesa
            equipo={modalNomina === 'local' ? partido.equipoLocal : partido.equipoVisita}
            partidoId={partido.id}
            roster={rosterJuego[modalNomina]}
            onGuardado={() => {
              const eq = modalNomina === 'local' ? partido.equipoLocal : partido.equipoVisita;
              api.listarJugadores(eq.id, partido.id).then((r) => (modalNomina === 'local' ? setRosterLocalCompleto : setRosterVisitaCompleto)(r.jugadores)).catch(() => {});
            }}
          />
          <EquipoRoster
            equipo={modalNomina === 'local' ? partido.equipoLocal : partido.equipoVisita}
            roster={rosterJuego[modalNomina]}
            seleccionable={false}
            onJugadorAgregado={(j) => agregarJugadorEnMesa(modalNomina, j)}
            permitirEliminar
            onEliminarJugador={(j, opciones) => quitarJugadorDeMesa(modalNomina, j, opciones)}
            mensajeEliminar={(j) => (j.temporal ? `¿Borrar a ${j.nombre || `#${j.dorsal}`}? Era solo para este partido.` : `¿Sacar a ${j.nombre || `#${j.dorsal}`} de este partido? Sigue en el equipo guardado (se puede volver a sumar desde Convocados).`)}
            permitirEditar
            onEditarJugador={async (j, datos) => {
              if (!j.temporal && !window.confirm(`${j.nombre || `#${j.dorsal}`} es del equipo guardado "${(modalNomina === 'local' ? partido.equipoLocal : partido.equipoVisita).nombre}": el cambio también queda guardado ahí. ¿Guardar?`)) return j;
              return (await api.actualizarJugador(j.id, datos)).jugador;
            }}
            onJugadorEditado={(actualizado) => (modalNomina === 'local' ? setRosterLocalCompleto : setRosterVisitaCompleto)((r) => r.map((x) => (x.id === actualizado.id ? actualizado : x)))}
            partidoId={partido.id}
          />
        </ModalRoster>
      )}

      {modalNomina && modalElegirEquipo && (
        <ModalElegirEquipo
          equipos={equiposGuardados}
          excluirIds={[partido.equipoLocal.id, partido.equipoVisita.id]}
          onUsar={(equipoId) => {
            elegirNominaEnMesa(modalNomina, equipoId);
            setModalElegirEquipo(false);
          }}
          onCerrar={() => setModalElegirEquipo(false)}
        />
      )}

      {modalQuinteto && (
        <ModalRoster onCerrar={() => { setModalQuinteto(null); setAvisoQuinteto(''); }}>
          <EquipoRoster
            equipo={modalQuinteto === 'local' ? partido.equipoLocal : partido.equipoVisita}
            roster={rosterConStats(modalQuinteto)}
            seleccionados={modalQuinteto === 'local' ? partido.quintetoLocalIds : partido.quintetoVisitaIds}
            onCambiarQuinteto={(ids) => cambiarQuinteto(modalQuinteto, ids)}
            permitirAgregar={false}
          />
          <div className="fila-form" style={{ flexWrap: 'wrap', marginTop: 8 }}>
            <button type="button" className="btn-secundario"
              disabled={!(modalQuinteto === 'local' ? partido.quintetoLocalIds : partido.quintetoVisitaIds).length}
              title="Este quinteto entra solo la próxima vez que se elija la nómina de este equipo"
              onClick={() => { emitirAccion('QUINTETO_INICIAL', { equipo: modalQuinteto, accion: 'guardar' }); setAvisoQuinteto('Guardado como quinteto inicial del equipo'); }}>
              ⭐ Guardar como quinteto inicial
            </button>
            {(modalQuinteto === 'local' ? partido.equipoLocal : partido.equipoVisita).quinteto_inicial_ids?.length > 0 && (
              <button type="button" className="btn-secundario" onClick={() => { emitirAccion('QUINTETO_INICIAL', { equipo: modalQuinteto, accion: 'cargar' }); setAvisoQuinteto('Quinteto inicial cargado'); }}>
                ↺ Poner quinteto inicial
              </button>
            )}
          </div>
          {avisoQuinteto && <p className="texto-tenue" style={{ margin: '6px 0 0', fontSize: 12 }}>✓ {avisoQuinteto}</p>}
        </ModalRoster>
      )}

      {modalConvocados && (
        <ModalRoster onCerrar={() => setModalConvocados(null)}>
          <EquipoRoster
            equipo={modalConvocados === 'local' ? partido.equipoLocal : partido.equipoVisita}
            roster={modalConvocados === 'local' ? rosterLocalCompleto : rosterVisitaCompleto}
            seleccionados={
              (modalConvocados === 'local' ? partido.convocadosLocalIds : partido.convocadosVisitaIds)?.length
                ? (modalConvocados === 'local' ? partido.convocadosLocalIds : partido.convocadosVisitaIds)
                : (modalConvocados === 'local' ? rosterLocalCompleto : rosterVisitaCompleto).map((j) => j.id)
            }
            onCambiarQuinteto={(ids) => cambiarConvocados(modalConvocados, ids)}
            permitirAgregar={false}
            maxSeleccion={12}
            toqueSuave
            etiquetaSeleccion="convocados"
          />
          <p className="texto-tenue" style={{ margin: '8px 0 0', fontSize: 12 }}>
            Máximo sugerido 12 (norma FIBA) — podés convocar a todo el plantel si hace falta.
          </p>
          <button
            type="button"
            className="btn-link"
            style={{ marginTop: 4 }}
            onClick={() => cambiarConvocados(modalConvocados, [])}
          >
            Dejar a todos convocados
          </button>
        </ModalRoster>
      )}

    </div>
  );
}

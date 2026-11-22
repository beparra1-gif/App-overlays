import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api/client';
import { crearSocket } from '../socket';
import VistaMarcador from '../marcadores/vistas/VistaMarcador';
import VistaNomina from '../marcadores/vistas/VistaNomina';
import VistaEstadisticas from '../marcadores/vistas/VistaEstadisticas';
import VistaAnuncios from '../marcadores/vistas/VistaAnuncios';
import VistaIntertanto from '../marcadores/vistas/VistaIntertanto';
import AlertaMarcador from '../marcadores/vistas/AlertaMarcador';
import RelojPosesion from '../marcadores/RelojPosesion';
import { soporteDePlantilla } from '../marcadores/soporte';
import VistaPublicidad from '../marcadores/vistas/VistaPublicidad';
import ErrorBoundary from '../components/ErrorBoundary';
import { aplicarColoresEquipo, equipoParaColores, useCajaMarcador, useRelojVivo } from '../marcadores/utils';

// El payload que viaja por socket (stats_pulso) trae solo lo mínimo; acá se
// arma la config completa que espera VistaEstadisticas para cada uno de los
// 3 modos disparables desde la Mesa.
// Misma referencia estable que CONFIG_VACIA en VistaMarcador.jsx — evita
// pasarles a los hijos (VistaNomina/VistaEstadisticas/VistaAnuncios/
// AlertaMarcador) un objeto `{}` nuevo en cada render cuando el diseño
// todavía no está cargado, que podría disparar el mismo loop de render si
// alguno lo usara en una dependencia de efecto.
const CONFIG_VACIA = {};

function configEstadisticas(stats) {
  if (stats.modo === 'jugador') return { modo: 'jugador', jugadorId: stats.jugadorId };
  if (stats.modo === 'ambos') return { modo: 'ambos', detalle: stats.detalle, puntosPorPeriodo: stats.puntosPorPeriodo };
  return { modo: 'equipo', equipo: stats.equipo, detalle: stats.detalle, puntosPorPeriodo: stats.puntosPorPeriodo };
}

export default function EscenaPublica() {
  const { token } = useParams();
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');
  const [nomina, setNomina] = useState(null);
  const [jugadas, setJugadas] = useState([]);
  const [stats, setStats] = useState(null);
  // Interruptor manual desde la Mesa (independiente de Nómina/Estadísticas)
  // — se queda así hasta que alguien lo vuelva a prender, sin temporizador.
  const [marcadorOculto, setMarcadorOculto] = useState(false);
  // "Entretiempo" / "Minuto solicitado", disparados desde la Mesa — igual
  // que marcadorOculto, no tiene temporizador propio: queda así hasta que
  // desde la Mesa se apague (texto null). Mientras haya texto, el marcador
  // real queda oculto detrás (ver ocultarMarcadorAhora, más abajo) y este
  // cartel ocupa exactamente su lugar.
  const [alertaMarcador, setAlertaMarcador] = useState(null);
  // Publicidad en el tiempo muerto: visible hasta esta hora (0 = no).
  const [publicidadHasta, setPublicidadHasta] = useState(0);
  // Tabla de posiciones (pantalla "Tabla"): se pide cuando se muestra.
  const [tablaPosiciones, setTablaPosiciones] = useState(null);
  // Intertanto (resumen grande entre cuartos): null o { ocultarMarcador,
  // ts, saliendo }. Lo prende/apaga la Mesa (o el servidor solo, al llegar
  // el reloj a 0 si el diseño lo pide) y se apaga al arrancar el reloj.
  const [intertanto, setIntertanto] = useState(null);

  // Medida real de la caja del marcador, para que Anuncios pueda apilarse
  // sin pisar el título cuando los dos están activos (ver
  // config.anunciosTituloModo, más abajo). Se mide siempre (hook
  // incondicional, como pide React) sobre el contenedor de la escena
  // 'marcador' — en las otras 3 escenas dedicadas (nomina/estadisticas/
  // anuncios sueltas) el ref nunca se cuelga de nada, así que el hook
  // simplemente no mide nada, sin costo.
  const contenedorRef = useRef(null);
  const caja = useCajaMarcador(contenedorRef, [datos?.diseno?.plantilla_base, datos?.diseno?.config]);

  // Último minuto de cada período: reloj con décimas (ver useRelojVivo) —
  // se arma UNA vez acá y se lo pasa a VistaMarcador en vez de
  // `datos.partido.relojSegundos` tal cual, así las ~35 plantillas (todas
  // llaman a formatearReloj(partido.relojSegundos) directo) lo reciben ya
  // listo, sin tener que tocar ninguna.
  const relojVivo = useRelojVivo(datos?.partido);

  // Fondo transparente de verdad, sin depender de que el reproductor
  // soporte el selector CSS :has() (las reglas `html:has(...) {background:
  // transparent}` de cada plantilla dependen de eso) — muchas apps de
  // streaming para celular usan un WebView más viejo/limitado donde ese
  // selector simplemente no aplica, y como el <body> global (index.css)
  // siempre pinta su propio fondo (`background: var(--fondo)`), ese fondo
  // opaco gana y tapa la transparencia. Un estilo inline por JS (la
  // especificidad más alta que existe) funciona sea cual sea el motor.
  useEffect(() => {
    const raiz = document.documentElement;
    const cuerpo = document.body;
    raiz.style.background = 'transparent';
    cuerpo.style.background = 'transparent';
    return () => {
      raiz.style.background = '';
      cuerpo.style.background = '';
    };
  }, []);

  useEffect(() => {
    let activo = true;
    api
      .obtenerEscenaPublica(token)
      .then((d) => activo && setDatos(d))
      .catch((err) => activo && setError(err.message));

    const socket = crearSocket();
    socket.on('connect', () => socket.emit('unirse', { escenaToken: token }));
    socket.on('estado', (estado) => activo && setDatos((prev) => (prev ? { ...prev, partido: estado } : prev)));
    socket.on('escena_config', (d) => activo && setDatos((prev) => ({ ...(prev || {}), escena: d.escena, diseno: d.diseno })));
    socket.on('escena_actualizada', (escenaNueva) => activo && setDatos((prev) => (prev ? { ...prev, escena: escenaNueva } : prev)));
    // Cualquier cambio guardado en "Personalizar tablero" (colores, logo,
    // animaciones, lo que sea) llega acá al instante, sin recargar — el
    // usuario puede seguir ajustando el diseño con el partido ya en curso.
    socket.on('diseno_actualizado', (disenoNuevo) => activo && setDatos((prev) => (prev ? { ...prev, diseno: disenoNuevo } : prev)));
    socket.on('nomina_pulso', ({ modo, ocultarMarcador, jugadorIds, equipo }) => activo && setNomina({ modo, ocultarMarcador, jugadorIds, equipo, ts: Date.now() }));
    socket.on('marcador_visibilidad', ({ oculto }) => activo && setMarcadorOculto(!!oculto));
    socket.on('marcador_alerta', ({ texto, equipo, autoOcultar }) => activo && setAlertaMarcador(texto ? { texto, equipo, autoOcultar: !!autoOcultar, ts: Date.now() } : null));
    socket.on('intertanto', (d) => {
      if (!activo) return;
      if (d?.activo) setIntertanto({ ocultarMarcador: d.ocultarMarcador !== false, ts: d.ts || Date.now(), modo: d.modo || 'intertanto' });
      // Se apaga en dos pasos (fade de salida, después se saca del DOM).
      else setIntertanto((prev) => (prev ? { ...prev, saliendo: true } : prev));
    });
    // Un tiro fallado es solo estadística de la Mesa: no se anuncia al aire.
    socket.on('jugada', (jugada) => activo && jugada.tipo !== 'TIRO_FALLADO' && setJugadas((prev) => [jugada, ...prev].slice(0, 5)));
    socket.on('stats_pulso', (payload) => activo && setStats({ ...payload, ts: Date.now() }));
    socket.on('error_marcador', (payload) => activo && setError(payload.error));

    return () => {
      activo = false;
      socket.disconnect();
    };
  }, [token]);

  // Nómina y Estadísticas disparadas desde Mesa quedan un rato en pantalla y
  // se ocultan solas — así se piden "cuando hagan falta" sin quedar pegadas
  // tapando el marcador el resto del partido. Cuánto rato es cada una lo
  // elige el diseño (Personalizar diseño → segundos visible), con un
  // respaldo razonable si todavía no se configuró.
  const duracionNominaMs = (Number(datos?.diseno?.config?.nominaDuracionSeg) || 6) * 1000;
  const duracionStatsMs = (Number(datos?.diseno?.config?.estadisticasDuracionSeg) || 7) * 1000;
  // Presentación (Personalizar → Nómina → Presentación → Tiempos): queda lo
  // que se eligió al final, y nunca menos que el paso entre jugadores (si no,
  // se apagaría entre una y otra).
  const segundosPorJugador = Number(datos?.diseno?.config?.presentacionSegundosJugador) || 4;
  const duracionPresentacionMs = Math.max(Number(datos?.diseno?.config?.presentacionSegundosFinal) || 6, segundosPorJugador + 1) * 1000;
  const duracionNominaActualMs = nomina?.modo === 'presentacion' ? duracionPresentacionMs : duracionNominaMs;
  // Antes se sacaba del DOM de un tirón (setNomina(null) directo) apenas se
  // cumplía el tiempo — Anuncios ya se desvanece suave (ver `saliendo` en
  // VistaAnuncios), Nómina desaparecía de golpe, sin ninguna transición.
  // Dos pasos: primero se marca `saliendo` (VistaNomina agrega la clase
  // CSS que dispara el fade), recién MÁS TARDE (cuando ya terminó de
  // desvanecerse) se saca de verdad del DOM.
  const DURACION_SALIDA_NOMINA_MS = 580;
  useEffect(() => {
    if (!nomina) return undefined;
    const salir = setTimeout(() => setNomina((n) => (n ? { ...n, saliendo: true } : n)), duracionNominaActualMs);
    const sacar = setTimeout(() => setNomina(null), duracionNominaActualMs + DURACION_SALIDA_NOMINA_MS);
    return () => { clearTimeout(salir); clearTimeout(sacar); };
  }, [nomina?.ts, duracionNominaActualMs]);
  useEffect(() => {
    if (!intertanto?.saliendo) return undefined;
    const t = setTimeout(() => setIntertanto(null), 620);
    return () => clearTimeout(t);
  }, [intertanto?.saliendo]);
  // Duración opcional (Personalizar → Intertanto): 0/vacío = queda hasta que
  // arranque el reloj o se apague desde la Mesa.
  const duracionIntertantoMs = (Number(datos?.diseno?.config?.intertantoDuracionSeg) || 0) * 1000;
  useEffect(() => {
    if (!intertanto || intertanto.saliendo || !duracionIntertantoMs) return undefined;
    const t = setTimeout(() => setIntertanto((prev) => (prev ? { ...prev, saliendo: true } : prev)), duracionIntertantoMs);
    return () => clearTimeout(t);
  }, [intertanto?.ts, intertanto?.saliendo, duracionIntertantoMs]);
  useEffect(() => {
    if (!stats) return undefined;
    const temporizador = setTimeout(() => setStats(null), duracionStatsMs);
    return () => clearTimeout(temporizador);
  }, [stats?.ts, duracionStatsMs]);

  // Solo hace falta saber "hay un aviso en pantalla ahora mismo" para el
  // modo 'reemplaza-titulo' (ver más abajo) — mismo patrón que
  // nómina/estadísticas de arriba, aproximado (no filtra por
  // anunciarFaltas como VistaAnuncios internamente sí hace) pero alcanza
  // para saber cuándo tapar el título.
  const ultimaJugada = jugadas[0];
  const duracionAnunciosMs = (Number(datos?.diseno?.config?.anunciosDuracionSeg) || 3.8) * 1000;
  const [anuncioVisible, setAnuncioVisible] = useState(false);
  useEffect(() => {
    if (!ultimaJugada) return undefined;
    setAnuncioVisible(true);
    const temporizador = setTimeout(() => setAnuncioVisible(false), duracionAnunciosMs);
    return () => clearTimeout(temporizador);
  }, [ultimaJugada?.ts, duracionAnunciosMs]);

  // "Minuto solicitado" (autoOcultar) se apaga solo, con la MISMA duración
  // que Anuncios — es justo lo que pidió el usuario ("debe estar ajustado a
  // los anuncios"), en vez de un tiempo fijo propio. "Entretiempo" no manda
  // autoOcultar: queda como estaba, hasta que la Mesa lo apague a mano.
  useEffect(() => {
    if (!alertaMarcador?.autoOcultar) return undefined;
    const temporizador = setTimeout(() => setAlertaMarcador(null), duracionAnunciosMs);
    return () => clearTimeout(temporizador);
  }, [alertaMarcador?.ts, alertaMarcador?.autoOcultar, duracionAnunciosMs]);

  useEffect(() => {
    if (intertanto?.modo !== 'tabla' || !datos?.partido?.publicToken) return;
    api.obtenerTablaPublica(datos.partido.publicToken).then(setTablaPosiciones).catch(() => setTablaPosiciones({ tabla: [] }));
  }, [intertanto?.modo, intertanto?.ts, datos?.partido?.publicToken]);

  // Tiempo muerto ("MINUTO SOLICITADO"): la publicidad queda en pantalla el
  // tiempo elegido en el diseño (por defecto 30 s), aunque el cartel se vaya antes.
  const segundosPublicidad = Number(datos?.diseno?.config?.publicidadDuracionSeg) || 30;
  useEffect(() => {
    if (alertaMarcador?.texto !== 'MINUTO SOLICITADO') return undefined;
    setPublicidadHasta(Date.now() + segundosPublicidad * 1000);
    const t = setTimeout(() => setPublicidadHasta(0), segundosPublicidad * 1000);
    return () => clearTimeout(t);
  }, [alertaMarcador?.ts, alertaMarcador?.texto, segundosPublicidad]);

  // Colores según equipo: se recalcula solo cuando cambia el equipo que
  // "manda" el color (p. ej. cuando cambia quién va ganando), no en cada tick.
  const colorManda = equipoParaColores(datos?.diseno?.config, datos?.partido)?.color || '';
  const disenoVivo = useMemo(() => (datos?.diseno ? { ...datos.diseno, config: aplicarColoresEquipo(datos.diseno.config || CONFIG_VACIA, datos.partido) } : datos?.diseno),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [datos?.diseno, colorManda]);

  if (error || !datos?.partido || !datos?.escena) return null;
  if (datos.escena.eliminada || datos.escena.activo === false) return null;

  const contenido = (() => {
  switch (datos.escena.tipo) {
    case 'marcador': {
      // Enlace único por diseño: el marcador compone encima suyo la Nómina
      // y las Estadísticas (ambas se activan "a demanda" con los botones ▶ /
      // 📊 de Mesa, y se ocultan solas después de unos segundos) y los
      // Anuncios (se activan solos con cada jugada) — cada una según lo que
      // ese diseño tenga habilitado en Personalizar diseño — así alcanza con
      // un solo enlace en OBS en vez de cuatro fuentes.
      const cfg = disenoVivo?.config || CONFIG_VACIA;
      const plantillaId = disenoVivo?.plantilla_base;
      // Al disparar nómina/estadísticas desde la Mesa, el que dispara elige
      // (checkbox "Ocultar el marcador mientras se muestra") si el marcador
      // base se tapa mientras esa capa está en pantalla o se queda visible
      // debajo — antes siempre quedaba visible, sin poder elegir. Se suma el
      // interruptor manual (`marcadorOculto`, botón "Marcador Visible/
      // Oculto" en la Mesa) — cualquiera de los tres motivos alcanza para
      // tapar el marcador.
      const intertantoVisible = cfg.mostrarIntertanto !== false && intertanto;
      // Sin diseño personalizado vale lo mismo que el diseño por defecto (prendido).
      const nominaVisible = cfg.mostrarNomina !== false && nomina;
      const statsVisible = cfg.mostrarEstadisticas !== false && stats;
      // Diseños que muestran el tiempo muerto en el bloque del equipo: el cartel no tapa el marcador.
      const timeoutEn = alertaMarcador?.texto === 'MINUTO SOLICITADO' && soporteDePlantilla(plantillaId).timeoutAdentro ? alertaMarcador.equipo : null;
      const alertaVisible = alertaMarcador && !timeoutEn;
      const ocultarMarcadorAhora = Boolean((nominaVisible && nomina.ocultarMarcador) || (statsVisible && stats.ocultarMarcador) || marcadorOculto || alertaVisible || (intertantoVisible && intertanto.ocultarMarcador && !intertanto.saliendo));
      // Modo "reemplazar el título por el anuncio" (Personalizar diseño →
      // Anuncios → Cómo convive con el título): mientras hay un aviso en
      // pantalla, el título se apaga del todo y el aviso ocupa exactamente
      // su lugar — ver TituloMarcador (prop `suprimir`) y VistaAnuncios
      // (modo 'reemplaza-titulo').
      const suprimirTitulo = cfg.anunciosTituloModo === 'reemplaza-titulo' && (cfg.tituloPosicion || 'arriba') === 'arriba' && cfg.anunciarJugadas && anuncioVisible;
      return (
        <div ref={contenedorRef} style={{ position: 'fixed', inset: 0, pointerEvents: 'none' }}>
          {/* Siempre montado (nunca se saca del DOM) — la animación de
              salida/entrada la hace VistaMarcador con opacity/scale según
              `oculto`; sacarlo de golpe con un `&&` condicional no dejaba
              lugar para ninguna transición. */}
          <ErrorBoundary>
            <VistaMarcador partido={{ ...datos.partido, relojSegundos: relojVivo, timeoutEn }} diseno={disenoVivo} oculto={ocultarMarcadorAhora} suprimirTitulo={suprimirTitulo} />
          </ErrorBoundary>
          <ErrorBoundary>
            <RelojPosesion partido={datos.partido} config={cfg} caja={caja} relojJuego={relojVivo} oculto={ocultarMarcadorAhora} plantillaId={plantillaId} />
          </ErrorBoundary>
          {alertaVisible && (
            <ErrorBoundary>
              <AlertaMarcador
                texto={alertaMarcador.texto}
                equipo={alertaMarcador.equipo}
                subtitulo={
                  alertaMarcador.equipo === 'local'
                    ? datos.partido.equipoLocal?.nombre
                    : alertaMarcador.equipo === 'visita'
                      ? datos.partido.equipoVisita?.nombre
                      : null
                }
                caja={caja}
                config={cfg}
                plantillaId={plantillaId}
                colorLocal={datos.partido.equipoLocal?.color}
                colorVisita={datos.partido.equipoVisita?.color}
              />
            </ErrorBoundary>
          )}
          {nominaVisible && (
            <ErrorBoundary>
              <VistaNomina key={nomina.ts} partido={datos.partido} modo={nomina.modo} claveAnimacion={nomina.ts} config={cfg} plantillaId={plantillaId} saliendo={nomina.saliendo} jugadorIds={nomina.jugadorIds} equipoPresentacion={nomina.equipo} caja={caja} />
            </ErrorBoundary>
          )}
          {statsVisible && (
            <ErrorBoundary>
              <VistaEstadisticas
                key={stats.ts}
                partido={datos.partido}
                config={configEstadisticas(stats)}
                tema={cfg}
                plantillaId={plantillaId}
                caja={caja}
              />
            </ErrorBoundary>
          )}
          {intertantoVisible && (
            <ErrorBoundary>
              <VistaIntertanto key={intertanto.ts} partido={{ ...datos.partido, relojSegundos: relojVivo }} tema={cfg} plantillaId={plantillaId} saliendo={intertanto.saliendo} caja={caja} modo={intertanto.modo} tabla={tablaPosiciones} />
            </ErrorBoundary>
          )}
          {cfg.publicidadEnPausas && ((intertantoVisible && !intertanto.saliendo && intertanto.modo !== 'mvp') || publicidadHasta > 0) && (
            <ErrorBoundary>
              <VistaPublicidad patrocinadores={datos.partido.patrocinadores} caja={caja} esquina={Boolean(intertantoVisible && !intertanto.saliendo)} />
            </ErrorBoundary>
          )}
          {cfg.anunciarJugadas && (
            <ErrorBoundary>
              <VistaAnuncios
                jugadas={jugadas}
                config={cfg}
                tema={cfg}
                plantillaId={plantillaId}
                colorLocal={datos.partido.equipoLocal?.color}
                colorVisita={datos.partido.equipoVisita?.color}
                caja={caja}
              />
            </ErrorBoundary>
          )}
        </div>
      );
    }
    case 'nomina':
      // Escena dedicada (no la compuesta arriba): se queda visible mientras
      // esté activa, sin ocultarse sola — es su propia fuente de OBS, el
      // interruptor de Mesa ya la prende/apaga.
      return (
        <ErrorBoundary>
          <VistaNomina partido={datos.partido} modo={nomina?.modo || 'ambos'} claveAnimacion={nomina?.ts || 0} config={disenoVivo?.config} plantillaId={disenoVivo?.plantilla_base} />
        </ErrorBoundary>
      );
    case 'estadisticas':
      return (
        <ErrorBoundary>
          <VistaEstadisticas partido={datos.partido} config={datos.escena.config} tema={disenoVivo?.config} plantillaId={disenoVivo?.plantilla_base} />
        </ErrorBoundary>
      );
    case 'anuncios':
      return (
        <ErrorBoundary>
          <VistaAnuncios
            jugadas={jugadas}
            config={datos.escena.config}
            tema={disenoVivo?.config}
            plantillaId={disenoVivo?.plantilla_base}
            colorLocal={datos.partido.equipoLocal?.color}
            colorVisita={datos.partido.equipoVisita?.color}
          />
        </ErrorBoundary>
      );
    default:
      return null;
  }
  })();
  return <LienzoEscena>{contenido}</LienzoEscena>;
}

// Lienzo fijo de 1920×1080 escalado al tamaño de la ventana, igual que la
// vista previa del editor: en OBS (1920×1080) la escala es 1 y no cambia
// nada; en apps que cargan el enlace en un recuadro más chico (celular,
// otras apps de transmisión) todo se achica junto, en el mismo lugar y
// proporción que en el editor, en vez de quedar gigante.
function escalaVentana() {
  if (typeof window === 'undefined' || !window.innerWidth || !window.innerHeight) return 1;
  return Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
}
function LienzoEscena({ children }) {
  const [escala, setEscala] = useState(escalaVentana);
  useEffect(() => {
    const medir = () => setEscala(escalaVentana());
    window.addEventListener('resize', medir);
    window.visualViewport?.addEventListener('resize', medir);
    return () => {
      window.removeEventListener('resize', medir);
      window.visualViewport?.removeEventListener('resize', medir);
    };
  }, []);
  return (
    <div
      className="escena-lienzo"
      style={{
        position: 'fixed', left: '50%', top: '50%', width: 1920, height: 1080,
        transform: `translate(-50%, -50%) scale(${escala})`, transformOrigin: 'center',
        pointerEvents: 'none', '--u-vw': '19.2px', '--u-vh': '10.8px',
      }}
    >
      {children}
    </div>
  );
}

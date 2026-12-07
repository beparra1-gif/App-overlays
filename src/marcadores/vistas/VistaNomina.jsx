import { estiloTema, estiloTemaCapa, familiaEfectiva, fuenteEfectiva, varsPaletaTablero } from '../utils';
import { urlFotoJugador } from '../../api/client';
import LogoEquipo from '../LogoEquipo';
import PresentacionQuinteto from './PresentacionQuinteto';
import '../nomina.css';

// Titulares (quinteto en cancha) primero, banca después — dentro de cada
// grupo se mantiene el orden que ya traía el roster (dorsal/nombre). Así se
// lee de un vistazo quién arranca sin tener que buscar la insignia fila por
// fila en una lista de 12.
function conTitularesPrimero(roster, quintetoIds) {
  const titulares = roster.filter((j) => quintetoIds.includes(j.id));
  const banca = roster.filter((j) => !quintetoIds.includes(j.id));
  return [...titulares, ...banca];
}

export default function VistaNomina({ partido, modo = 'ambos', claveAnimacion = 0, config, plantillaId, saliendo = false, jugadorIds, equipoPresentacion, caja = null }) {
  // Nómina COMPLETA (antes solo se mostraba el quinteto en cancha) — quien
  // está arrancando en cancha se distingue con una insignia en su fila, no
  // ocultando al resto del plantel.
  const rosterLocal = conTitularesPrimero(partido.equipoLocal.roster, partido.quintetoLocalIds);
  const rosterVisita = conTitularesPrimero(partido.equipoVisita.roster, partido.quintetoVisitaIds);
  const mostrarLocal = modo === 'local' || modo === 'ambos';
  const mostrarVisita = modo === 'visita' || modo === 'ambos';
  const conEstadisticas = config?.nominaConEstadisticas === true;
  const mostrarLogo = config?.logoEnNomina !== false;
  // 'costado' (por defecto): chico, junto al nombre. 'fondo': grande,
  // colgado justo abajo del título de ese equipo, detrás de toda la lista
  // (ver nominaLogoFondoTamano, más abajo, y el comentario junto a
  // altoLogoFondo). 'ambos': los dos a la vez — el chico junto al nombre Y
  // el grande de fondo.
  const posicionLogo = config?.nominaLogoPosicion || 'costado';
  const mostrarLogoCostado = mostrarLogo && (posicionLogo === 'costado' || posicionLogo === 'ambos');
  const logoDeFondo = mostrarLogo && (posicionLogo === 'fondo' || posicionLogo === 'ambos');
  const opacidadLogo = (Number.isFinite(config?.logoOpacidadNomina) ? config.logoOpacidadNomina : 100) / 100;
  // Con el interruptor prendido, se usa el logo "de fondo" (blanco y negro
  // u otra variante) que quedó emparejado por nombre con el escudo normal
  // del equipo (ver logoFondoPara en el backend) — si ese club no tiene
  // ninguno cargado, cae solo en el logo de siempre, sin romper nada.
  const usarLogoAlternativo = config?.nominaUsarLogoFondoAlternativo === true;
  const logoFondoSrc = (equipo) => (usarLogoAlternativo && equipo.logoFondoUrl) || equipo.logo_url;
  // Antes se centraba en el alto de TODA la columna (título + lista de
  // jugadores) — con un plantel de 3 quedaba centrado casi sobre el título;
  // con uno de 12, mucho más abajo, prácticamente perdido. El ancla real
  // ahora es el título (ver .nomina-logo-fondo en nomina.css: es hijo de
  // .nomina-encabezado-equipo, no de .nomina-equipo), así que el tamaño
  // también se independiza del alto de la columna: se mide en vh (alto de
  // pantalla), no en % de un contenedor cuya altura cambiaba con la
  // cantidad de jugadores. 100% ≈ 55vh; el slider llega hasta 500% y de
  // verdad crece hasta ahí (sin ningún tope de ancho escondido, ver el
  // comentario junto a `estiloLogoFondo` más abajo) — a tamaños grandes
  // puede salirse de pantalla o superponerse con el otro equipo, a
  // propósito: el ajuste fino de posición de ahí abajo es la herramienta
  // para corregir eso, no un límite automático.
  const altoLogoFondo = (Number.isFinite(config?.nominaLogoFondoTamano) ? config.nominaLogoFondoTamano : 130) * 0.55;
  const familia = familiaEfectiva(config, 'nomina', plantillaId);
  const mostrarFoto = config?.nominaMostrarFoto === true;
  // Tamaño (px, diámetro del círculo) y posición del recorte (object-position,
  // para centrar bien una foto donde la cara no quedó justo al medio) de las
  // dos fotos de jugador que hay en la app: la chica de la lista normal y la
  // grande de "Presentación" (la ficha que entra uno por uno al presentar el
  // plantel). Van como variables CSS en `estilo` (más abajo) para que las
  // reciban .nomina-foto-chica/.np-foto por herencia, sin pasar props fila
  // por fila.
  const fotoTamano = Number.isFinite(config?.nominaFotoTamano) ? config.nominaFotoTamano : 34;
  const fotoPosX = Number.isFinite(config?.nominaFotoPosX) ? config.nominaFotoPosX : 50;
  const fotoPosY = Number.isFinite(config?.nominaFotoPosY) ? config.nominaFotoPosY : 50;
  const presentacionFotoTamano = Number.isFinite(config?.nominaPresentacionFotoTamano) ? config.nominaPresentacionFotoTamano : 170;
  const presentacionFotoPosX = Number.isFinite(config?.nominaPresentacionFotoPosX) ? config.nominaPresentacionFotoPosX : 50;
  const presentacionFotoPosY = Number.isFinite(config?.nominaPresentacionFotoPosY) ? config.nominaPresentacionFotoPosY : 50;
  // Chip chico de cada jugador que YA pasó por la ficha grande de
  // Presentación (queda acumulado en la fila de abajo) — tenía tamaño fijo
  // (32px), sin ligar con ninguno de los dos controles de arriba (son fotos
  // en momentos distintos: una a la vez vs. una lista que se va llenando).
  const chipFotoTamano = Number.isFinite(config?.nominaPresentacionChipFotoTamano) ? config.nominaPresentacionChipFotoTamano : 32;
  // Borde de las fotos (color/grosor) — antes fijo: 2px del color de banner
  // para la chica, 4px del color del equipo para la grande. Grosor siempre
  // tiene un valor (el de siempre si no se tocó nada); el color en cambio
  // solo se manda como variable CSS cuando el usuario eligió uno a mano —
  // si no, la regla en nomina.css cae en su fallback de siempre (var
  // encadenada), así default y "restablecer" (borrar la config) se ven
  // IGUAL sin tener que duplicar acá cuál es ese color por defecto.
  const fotoBordeAncho = Number.isFinite(config?.nominaFotoBordeAncho) ? config.nominaFotoBordeAncho : 2;
  const fotoBordeColor = /^#/.test(config?.nominaFotoBordeColor) ? config.nominaFotoBordeColor : null;
  const presentacionFotoBordeAncho = Number.isFinite(config?.nominaPresentacionFotoBordeAncho) ? config.nominaPresentacionFotoBordeAncho : 4;
  const presentacionFotoBordeColor = /^#/.test(config?.nominaPresentacionFotoBordeColor) ? config.nominaPresentacionFotoBordeColor : null;
  // Antes había un techo de ANCHO fijo acá (32vw, después 40vw/88vw según el
  // modo) pensado para que dos logos grandes en modo "ambos" no se tocaran.
  // El problema real reportado: para un `<img>` con `height` fijo y SIN
  // `width` propio, un `max-width` no es un techo de ancho nomás — en
  // cuanto el ancho calculado a partir del alto pedido lo supera, el
  // navegador recalcula el alto EFECTIVO a partir de ese max-width (para
  // mantener la proporción), así que el logo dejaba de crecer en los dos
  // ejes mucho antes de que el slider llegara a su tope (400%), sin ningún
  // aviso de por qué. Sacarlo del todo (en vez de subirlo de nuevo) es la
  // única forma de que el slider haga lo que dice: el usuario ya tiene el
  // ajuste fino de posición (abajo) para separar los dos escudos si llegan
  // a superponerse al agrandarlos — el control queda en sus manos, no en un
  // techo invisible.
  // Ajuste fino de POSICIÓN del logo de fondo: un solo control mueve los DOS
  // logos a la vez, reflejados en espejo respecto del centro de la pantalla
  // — mover "hacia afuera" separa los dos escudos de los costados del
  // marcador; "hacia adentro" los acerca al centro. Local y Visita reciben
  // el mismo valor con signo opuesto, así que ajustar uno solo ya ajusta los
  // dos siempre de forma simétrica (nunca hace falta tocar cada lado por
  // separado). El vertical (arriba/abajo), en cambio, SÍ es el mismo para
  // los dos — no tiene un "espejo" natural en ese eje.
  const offsetXFondo = Number(config?.nominaLogoFondoOffsetX) || 0;
  const offsetYFondo = Number(config?.nominaLogoFondoOffsetY) || 0;
  const estiloLogoFondo = (esLocal) => ({
    height: `calc(${altoLogoFondo} * var(--u-vh, 1vh))`,
    opacity: opacidadLogo,
    '--logo-opacidad-final': opacidadLogo,
    '--logofondo-offset-x': `${esLocal ? -offsetXFondo : offsetXFondo}px`,
    '--logofondo-offset-y': `${offsetYFondo}px`,
  });
  // Centrar logo+título como grupo dentro de su caja — por defecto quedan
  // pegados a la izquierda (comportamiento de siempre).
  const tituloCentrado = config?.nominaTituloCentrado === true;
  // Por defecto la nómina arranca pegada arriba, sea cual sea la cantidad de
  // jugadores (3 o 12) o el modo (un equipo o los dos juntos) — antes el
  // disparo de un solo equipo usaba la ubicación "izquierda"/"derecha", que
  // además de mover el bloque al costado lo CENTRABA verticalmente,
  // dejándolo flotando a mitad de pantalla con un plantel corto. Ahora
  // "arriba" sigue siendo el default, pero config.nominaPosicionVertical
  // permite elegir centro/abajo a propósito si el usuario lo quiere así —
  // ya no es una regla fija, es una libertad más.
  // Un solo equipo: cada club tiene su propia ubicación (Personalizar → Nómina → Solo Local / Solo Visita).
  const horizontal = modo === 'local' ? (config?.nominaUbicacionLocal || 'izquierda') : modo === 'visita' ? (config?.nominaUbicacionVisita || 'derecha') : config?.nominaPosicion;
  const justifyContent = horizontal === 'izquierda' ? 'flex-start' : horizontal === 'derecha' ? 'flex-end' : 'center';
  const vertical = config?.nominaPosicionVertical || 'arriba';
  const alignItems = vertical === 'abajo' ? 'flex-end' : vertical === 'centro' ? 'center' : 'flex-start';
  // Ajuste fino en px, ENCIMA de "Arriba/Centro/Abajo" — ese selector solo
  // da 3 puntos fijos; esto deja correr la nómina de a poco desde ahí,
  // sin tener que elegir un preset distinto para cada corrimiento chico.
  const offsetY = Number(config?.nominaOffsetY) || 0;
  const estilo = {
    ...varsPaletaTablero(caja, plantillaId), ...estiloTema(config), ...estiloTemaCapa(config, 'nomina'),
    alignItems, justifyContent, '--pm-fuente': fuenteEfectiva(config, plantillaId),
    '--nomina-foto-tamano': `${fotoTamano}px`,
    '--nomina-foto-pos': `${fotoPosX}% ${fotoPosY}%`,
    '--nomina-foto-borde-ancho': `${fotoBordeAncho}px`,
    ...(fotoBordeColor ? { '--nomina-foto-borde-color': fotoBordeColor } : {}),
    '--np-foto-tamano': `${presentacionFotoTamano}px`,
    '--np-foto-pos': `${presentacionFotoPosX}% ${presentacionFotoPosY}%`,
    '--np-foto-borde-ancho': `${presentacionFotoBordeAncho}px`,
    ...(presentacionFotoBordeColor ? { '--np-foto-borde-color': presentacionFotoBordeColor } : {}),
    '--np-chip-foto-tamano': `${chipFotoTamano}px`,
    ...(offsetY ? { transform: `translateY(${offsetY}px)` } : {}),
  };

  // El delay del "entra deslizando" se achica con listas más largas (plantel
  // completo, hasta 12) para que no tarde años en aparecer el último — antes
  // solo eran 5 (el quinteto), 0.15s por fila alcanzaba.
  //
  // Orden de entrada de toda la ficha: título → logo (con su propia
  // animación, ver .nomina-logo/.nomina-logo-fondo en nomina.css) → recién
  // ahí la lista de jugadores — antes las filas arrancaban a los 0s, al
  // mismo tiempo que el título/logo, así que todo aparecía junto en vez de
  // leerse como una secuencia. Si no hay logo (mostrarLogo apagado), no
  // tiene sentido hacer esperar a las filas por una animación que no va a
  // pasar — arrancan apenas termina el título.
  const retrasoBaseFilas = mostrarLogo ? 0.55 : 0.3;
  const filaJugador = (quintetoIds) => (j, idx) => {
    const enCancha = quintetoIds.includes(j.id);
    return (
      <div className={`nomina-jugador ${conEstadisticas ? 'con-stats' : ''} ${enCancha ? 'en-cancha' : ''} ${mostrarFoto ? 'con-foto' : ''}`} key={j.id} style={{ animationDelay: `${retrasoBaseFilas + Math.min(idx, 12) * 0.07}s` }}>
        {mostrarFoto && (
          j.fotoUrl
            ? <img className="nomina-foto-chica" src={urlFotoJugador(j.fotoUrl)} alt="" />
            : <span className="nomina-foto-chica nomina-foto-vacia">{j.dorsal ?? '-'}</span>
        )}
        <span className="nomina-dorsal">{j.dorsal ?? '-'}</span>
        <span className="nomina-nombre">{j.nombre}</span>
        {enCancha && <span className="nomina-insignia" title="En cancha">★</span>}
        {conEstadisticas && <span className="nomina-stats">{j.pts ?? 0} PTS · {j.reb ?? 0} REB · {j.ast ?? 0} AST</span>}
      </div>
    );
  };

  // "Presentación" uno por uno: Mesa manda, en cada disparo, la lista
  // COMPLETA de ids ya presentados (ver el comentario en socket/index.js,
  // case NOMINA_REPRODUCIR) — el ÚLTIMO id de esa lista es quien se está
  // presentando ahora (la ficha grande, con foto/nombre entrando), el
  // resto ya tuvo su momento y queda en la fila acumulada de abajo. Al
  // llegar el siguiente jugador, el actual pasa a esa fila SIN volver a
  // animarse desde cero (React lo desmonta de la ficha grande y lo monta
  // de nuevo como chip nuevo en la lista — esa es justo la "entra con una
  // animación chica y después queda en la lista" que se pidió, gratis por
  // el propio cambio de posición en el árbol).
  if (modo === 'presentacion') {
    // Ajustes propios de la presentación (Personalizar → Nómina → Presentación):
    // tamaño, corrimiento, colores y forma. Solo se mandan los que se tocaron.
    const num = (k, d) => (Number.isFinite(config?.[k]) ? config[k] : d);
    const colorAcento = /^#/.test(config?.presentacionColorAcento) ? config.presentacionColorAcento : null;
    // Escudo y nombre del club: más grandes por defecto (se veían chicos) y ajustables.
    const escalaEquipo = num('presentacionTamanoEquipo', 150) / 100;
    const configPres = { ...config, logoTamanoNomina: (Number(config?.logoTamanoNomina) || Number(config?.logoTamano) || 40) * escalaEquipo };
    const estiloPresentacion = {
      '--pq-escala': num('presentacionEscala', 100) / 100,
      '--pq-equipo': escalaEquipo,
      '--nomina-escala-texto': num('presentacionEscalaTexto', 100) / 100,
      '--pq-offset-y': `${num('presentacionOffsetY', 0)}px`,
      ...(Number.isFinite(config?.presentacionRadio) ? { '--pq-radio': `${config.presentacionRadio}px` } : {}),
      ...(/^#/.test(config?.presentacionColorFondo) ? { '--nomina-fondo': config.presentacionColorFondo } : {}),
      ...(/^#/.test(config?.presentacionColorTexto) ? { '--nomina-texto': config.presentacionColorTexto, color: config.presentacionColorTexto } : {}),
    };
    const formaFoto = config?.presentacionFormaFoto || 'original';
    const claseAjustes = `pq-foto-${formaFoto} ${Number.isFinite(config?.presentacionRadio) ? 'pq-con-radio' : ''}`;
    const equipoDatos = equipoPresentacion === 'visita' ? partido.equipoVisita : partido.equipoLocal;
    const ids = Array.isArray(jugadorIds) ? jugadorIds : [];
    const presentados = ids.map((id) => equipoDatos.roster.find((j) => j.id === id)).filter(Boolean);
    const actual = presentados[presentados.length - 1];
    const anteriores = presentados.slice(0, -1);
    if (!actual) return null;
    const formato = config?.presentacionEstilo || 'tarjeta';
    // La presentación usa su propio ajuste de foto (prendido salvo que se apague), en todos los formatos.
    const fotoPresentacion = mostrarFoto || config?.presentacionFoto !== false;
    const equipoConAcento = colorAcento ? { ...equipoDatos, color: colorAcento } : equipoDatos;
    if (formato !== 'tarjeta') {
      return (
        <PresentacionQuinteto
          formato={formato}
          equipo={equipoConAcento}
          presentados={presentados}
          config={configPres}
          mostrarFoto={fotoPresentacion}
          claseRaiz={`nomina-overlay fam-${familia} nomina-presentacion ${claseAjustes} ${saliendo ? 'nomina-saliendo' : ''}`}
          estilo={{ ...estilo, ...estiloPresentacion, justifyContent: 'center', alignItems: 'center' }}
        />
      );
    }
    return (
      <div className={`nomina-overlay fam-${familia} nomina-presentacion ${claseAjustes} ${saliendo ? 'nomina-saliendo' : ''}`} style={{ ...estilo, ...estiloPresentacion, justifyContent: 'center', alignItems: 'center' }}>
        <div className="np-tarjeta" key={actual.id} style={{ '--color-equipo': equipoConAcento.color }}>
          {mostrarLogoCostado && <LogoEquipo equipo={equipoDatos} config={configPres} className="np-logo-equipo" contexto="nomina" />}
          <span className="np-titulo-equipo">{equipoDatos.nombre}</span>
          {fotoPresentacion && actual.fotoUrl
            ? <img className="np-foto" src={urlFotoJugador(actual.fotoUrl)} alt="" />
            : <span className="np-foto np-foto-vacia">{actual.dorsal ?? '-'}</span>}
          <span className="np-dorsal">#{actual.dorsal ?? '-'}</span>
          <span className="np-nombre">{actual.nombre}</span>
        </div>
        {anteriores.length > 0 && (
          <div className="np-lista" style={{ '--color-equipo': equipoConAcento.color }}>
            {anteriores.map((j) => (
              <div className="np-chip" key={j.id}>
                {fotoPresentacion && (
                  j.fotoUrl
                    ? <img className="np-chip-foto" src={urlFotoJugador(j.fotoUrl)} alt="" />
                    : <span className="np-chip-foto np-foto-vacia">{j.dorsal ?? '-'}</span>
                )}
                <span className="np-chip-dorsal">{j.dorsal ?? '-'}</span>
                <span className="np-chip-nombre">{j.nombre}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // `estiloUbicacion` (alignItems/justifyContent en `estilo`) decide DÓNDE
  // va todo el bloque de nómina en la pantalla (arriba/abajo/centro) — ese
  // alignItems, si viviera en la MISMA fila que las dos columnas, también
  // las cruzaría entre sí (centradas o al piso cada una según su propia
  // altura), así que con 13 jugadores de un lado y 12 del otro los
  // encabezados quedaban a distinta altura. Por eso el "quién va dónde en
  // la pantalla" vive en .nomina-overlay (afuera) y el "las dos columnas
  // arrancan parejas arriba" vive en .nomina-fila (adentro, siempre
  // flex-start), cada uno en su propio nivel de flex.
  return (
    <div className={`nomina-overlay fam-${familia} ${saliendo ? 'nomina-saliendo' : ''}`} key={claveAnimacion} style={estilo}>
      <div className="nomina-fila">
        {mostrarLocal && (
          <div className="nomina-equipo">
            <div className="nomina-encabezado-equipo" style={{ color: partido.equipoLocal.color, justifyContent: tituloCentrado ? 'center' : 'flex-start' }}>
              {mostrarLogoCostado && <LogoEquipo equipo={partido.equipoLocal} config={config} className="nomina-logo" contexto="nomina" />}
              <span className="nomina-titulo">{partido.equipoLocal.nombre}</span>
              {/* Colgado del ENCABEZADO (no de .nomina-equipo, que incluye
                  toda la lista) — así siempre arranca pegado justo debajo
                  del título, sea cual sea la cantidad de jugadores. */}
              {logoDeFondo && partido.equipoLocal.logo_url && (
                <img className="nomina-logo-fondo" src={logoFondoSrc(partido.equipoLocal)} alt="" style={estiloLogoFondo(true)} />
              )}
            </div>
            {rosterLocal.map(filaJugador(partido.quintetoLocalIds))}
          </div>
        )}
        {mostrarVisita && (
          <div className="nomina-equipo nomina-visita">
            <div className="nomina-encabezado-equipo" style={{ color: partido.equipoVisita.color, justifyContent: tituloCentrado ? 'center' : 'flex-start' }}>
              {mostrarLogoCostado && <LogoEquipo equipo={partido.equipoVisita} config={config} className="nomina-logo" contexto="nomina" />}
              <span className="nomina-titulo">{partido.equipoVisita.nombre}</span>
              {logoDeFondo && partido.equipoVisita.logo_url && (
                <img className="nomina-logo-fondo" src={logoFondoSrc(partido.equipoVisita)} alt="" style={estiloLogoFondo(false)} />
              )}
            </div>
            {rosterVisita.map(filaJugador(partido.quintetoVisitaIds))}
          </div>
        )}
      </div>
    </div>
  );
}

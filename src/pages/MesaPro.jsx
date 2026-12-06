import { useState } from 'react';
import { useRelojPosesion, formatearPosesion, contrasteTexto } from '../marcadores/utils';
import { RelojLectura, etiquetaPeriodo } from './mesaPiezas';
import './mesaPro.css';

// Mesa "Pro": filas de jugadores a los costados y una botonera grande al
// centro. Flujo: tocar un jugador (o "Colectivo") y después la acción.
// Usa las mismas acciones del socket que el resto de las mesas.

const ESTADISTICAS = [
  ['REBOTE', { tipoRebote: 'ofensivo' }, 'Reb. Of.', '🔁'],
  ['REBOTE', { tipoRebote: 'defensivo' }, 'Reb. Def.', '🛡'],
  ['ASISTENCIA', {}, 'Asist.', '🎯'],
  ['ROBO', {}, 'Robo', '🖐'],
  ['TAPON', {}, 'Tapón', '✋'],
  ['PERDIDA', {}, 'Pérdida', '✖'],
  ['TIRO_FALLADO', { puntos: 2 }, '2P fallado', '○'],
  ['TIRO_FALLADO', { puntos: 3 }, '3P fallado', '◎'],
];

const totalFaltas = (j) => (j.faltasPersonales || 0) + (j.faltasTecnicas || 0) + (j.faltasAntideportivas || 0);

function Puntos({ n, max = 5, clase = '' }) {
  return (
    <span className={`mp-puntos ${clase}`} aria-label={`${n} de ${max}`}>
      {Array.from({ length: max }, (_, i) => <span key={i} className={i < n ? 'lleno' : ''} />)}
    </span>
  );
}

function CabezaEquipo({ lado, equipo, pts, faltasPeriodo, bonus, timeouts, posesion, periodo }) {
  return (
    <div className={`mp-cabeza ${lado}`} style={{ '--mp-color': equipo.color }}>
      {equipo.logo_url ? <img className="mp-logo" src={equipo.logo_url} alt="" /> : <span className="mp-logo mp-logo-letra">{equipo.nombre.charAt(0)}</span>}
      <div className="mp-cabeza-nombre">
        <span className="mp-etq">● {lado === 'local' ? 'LOCAL' : 'VISITA'} {posesion === lado && <b title="Posesión">{lado === 'local' ? '◀' : '▶'}</b>}</span>
        <span className="mp-nombre">{equipo.nombre}</span>
      </div>
      <span className="mp-score">{pts}</span>
      <Puntos n={timeouts} max={3} clase="mp-to" />
      <div className="mp-cabeza-faltas">
        <span>FALTAS {etiquetaPeriodo(periodo)}:</span>
        <span className="mp-faltas-num">
          {[1, 2, 3, 4, 5].map((n) => <span key={n} className={n <= faltasPeriodo ? 'lleno' : ''}>{n}</span>)}
        </span>
        <span className={`mp-bonus ${bonus ? 'activo' : ''}`}>{bonus ? 'BONUS' : '5 p/bonus'}</span>
      </div>
    </div>
  );
}

function ColumnaEquipo({ lado, equipo, enCancha, banca, sinNomina, seleccion, onElegir, onCambio, onTitulares, onNomina, onConvocados, onColectivo, onFaltaBanca }) {
  const nombreCorto = lado === 'local' ? 'LOCAL' : 'VISITA';
  return (
    <section className={`mp-columna ${lado}`} style={{ '--mp-color': equipo.color, '--mp-texto': contrasteTexto(equipo.color || '#0a84ff') }}>
      <div className="mp-columna-cabeza">
        <span className="mp-chip-equipo">● {nombreCorto} · {equipo.nombre}</span>
        {sinNomina ? (
          <button type="button" className="mp-chip" onClick={onNomina}>+ Nómina</button>
        ) : (
          <>
            <button type="button" className="mp-chip" onClick={onTitulares}>⚡ Titulares ({enCancha.length}/5)</button>
            <button type="button" className="mp-chip" onClick={onConvocados} title="Convocados del partido">👥 Banca ({banca.length})</button>
          </>
        )}
      </div>

      <div className="mp-filas">
        {enCancha.map((j) => {
          const sel = seleccion.equipo === lado && seleccion.jugadorId === j.id;
          const f = totalFaltas(j);
          return (
            <div key={j.id} className={`mp-fila ${sel ? 'seleccionada' : ''} ${j.descalificado ? 'descalificada' : ''}`}>
              <button type="button" className="mp-fila-elegir" onClick={() => onElegir(j.id)} aria-pressed={sel}>
                <span className="mp-dorsal">{j.dorsal ?? '–'}</span>
                <span className="mp-fila-datos">
                  <span className="mp-fila-nombre">{j.nombre}</span>
                  <span className="mp-fila-stats">
                    <span className="mp-pts">{j.pts || 0} pts</span>
                    <span className="mp-f">F:</span>
                    <Puntos n={f} clase={f >= 5 ? 'critica' : f >= 4 ? 'alta' : ''} />
                  </span>
                </span>
              </button>
              <button type="button" className="mp-cambio" onClick={() => onCambio(j.id)} disabled={banca.length === 0} title="Cambio">⇄<span> CAMBIO</span></button>
            </div>
          );
        })}
        {!sinNomina && Array.from({ length: Math.max(0, 5 - enCancha.length) }, (_, i) => (
          <button key={i} type="button" className="mp-fila mp-fila-vacia" onClick={onTitulares}>+ Elegir titular</button>
        ))}
        {sinNomina && <p className="mp-vacio">Sin nómina: las jugadas se cargan al equipo con «Colectivo».</p>}
      </div>

      <div className="mp-columna-pie">
        <button type="button" className={`mp-colectivo ${seleccion.equipo === lado && seleccion.colectivo ? 'seleccionado' : ''}`} onClick={onColectivo}>
          <b>COLECTIVO {nombreCorto}</b>
          <small>Puntos o falta de equipo</small>
        </button>
        <button type="button" className="mp-falta-banca" onClick={onFaltaBanca}>
          <b>FALTA DT / BANCA</b>
          <small>Técnica C / B ({equipo.nombre})</small>
        </button>
      </div>
    </section>
  );
}

function Posesion({ partido, onFijar }) {
  const p = useRelojPosesion(partido);
  return (
    <>
      <span className={`mp-24 ${p < 5 ? 'alerta' : ''}`}><small>24S</small>{formatearPosesion(p)}</span>
      <button type="button" className="mp-redondo" onClick={() => onFijar(24)}>24s</button>
      <button type="button" className="mp-redondo azul" onClick={() => onFijar(14)}>14s</button>
    </>
  );
}

export default function MesaPro({
  partido, enCancha, banca, rosterJuego, equipoActivo, jugadorSeleccionadoId, setEquipoActivo, setJugadorSeleccionadoId,
  emitirAccion, setAccionPendiente, solicitarTimeout, setModalQuinteto, setModalConvocados, abrirNomina, bocinaActiva, jugadas, deshacer, describirUltima,
}) {
  const [colectivo, setColectivo] = useState(false);
  const seleccion = { equipo: equipoActivo, jugadorId: jugadorSeleccionadoId, colectivo };
  const sinNomina = (lado) => rosterJuego[lado].length === 0;
  const hayDestino = colectivo || jugadorSeleccionadoId != null || sinNomina(equipoActivo);
  const equipoSel = equipoActivo === 'local' ? partido.equipoLocal : partido.equipoVisita;
  const jugadorSel = enCancha(equipoActivo).find((j) => j.id === jugadorSeleccionadoId);

  const limpiar = () => { setJugadorSeleccionadoId(null); setColectivo(false); };
  const elegir = (lado, id) => {
    setColectivo(false);
    if (equipoActivo === lado && jugadorSeleccionadoId === id) { setJugadorSeleccionadoId(null); return; }
    setEquipoActivo(lado);
    setJugadorSeleccionadoId(id);
  };
  const elegirColectivo = (lado) => {
    const yaEstaba = colectivo && equipoActivo === lado;
    setEquipoActivo(lado);
    setJugadorSeleccionadoId(null);
    setColectivo(!yaEstaba);
  };
  const accion = (tipo, extra = {}) => {
    if (!hayDestino) return;
    const jugadorId = colectivo ? null : jugadorSeleccionadoId;
    if (tipo === 'TIRO_LIBRE') setAccionPendiente({ tipo, equipo: equipoActivo, jugadorId });
    else emitirAccion(tipo, { equipo: equipoActivo, jugadorId, ...extra });
    limpiar();
  };
  const cambiarReloj = () => {
    const txt = window.prompt('Reloj de juego (mm:ss)', '');
    const m = /^(\d{1,2}):?(\d{2})$/.exec((txt || '').trim());
    if (m && Number(m[2]) < 60) emitirAccion('RELOJ_FIJAR', { segundos: Number(m[1]) * 60 + Number(m[2]) });
  };
  const ot = partido.periodo >= 5;

  const columna = (lado) => (
    <ColumnaEquipo
      lado={lado}
      equipo={lado === 'local' ? partido.equipoLocal : partido.equipoVisita}
      enCancha={enCancha(lado)}
      banca={banca(lado)}
      sinNomina={sinNomina(lado)}
      seleccion={seleccion}
      onElegir={(id) => elegir(lado, id)}
      onCambio={(id) => setAccionPendiente({ tipo: 'CAMBIO', equipo: lado, jugadorId: id })}
      onTitulares={() => setModalQuinteto(lado)}
      onNomina={() => abrirNomina(lado)}
      onConvocados={() => setModalConvocados(lado)}
      onColectivo={() => elegirColectivo(lado)}
      onFaltaBanca={() => emitirAccion('FALTA', { equipo: lado, jugadorId: null, tipoFalta: 'tecnica_banco' })}
    />
  );

  return (
    <div className="mp-wrap">
      <div className="mp-col-lado">
        <CabezaEquipo lado="local" equipo={partido.equipoLocal} pts={partido.ptsLocal} faltasPeriodo={partido.faltasPeriodoLocal} bonus={Boolean(partido.bonusLocal)} timeouts={partido.timeoutsLocal} posesion={partido.posesion} periodo={partido.periodo} />
        {columna('local')}
      </div>

      <div className="mp-centro">
        <div className="mp-reloj-card">
          <div className="mp-reloj-fila">
            <button type="button" className="mp-reloj" onClick={cambiarReloj} title="Tocá para corregir el reloj">
              <RelojLectura partido={partido} bocinaActiva={bocinaActiva} />
            </button>
            {partido.relojCorriendo
              ? <button type="button" className="mp-iniciar pausa" onClick={() => emitirAccion('RELOJ_PAUSAR')}>⏸ PAUSAR</button>
              : <button type="button" className="mp-iniciar" onClick={() => emitirAccion('RELOJ_INICIAR')}>▶ INICIAR</button>}
            <Posesion partido={partido} onFijar={(segundos) => emitirAccion('POSESION_FIJAR', { segundos })} />
          </div>
          <div className="mp-reloj-fila mp-periodos">
            <button type="button" className="mp-mini" onClick={() => emitirAccion('RELOJ_AJUSTAR', { segundos: -1 })} title="Restar un segundo">−1s</button>
            <button type="button" className="mp-mini" onClick={() => emitirAccion('RELOJ_AJUSTAR', { segundos: 1 })} title="Sumar un segundo">+1s</button>
            <button type="button" className="mp-mini" onClick={() => emitirAccion('POSESION_TOGGLE')} title="Cambiar flecha de posesión">◂L V▸</button>
            <span className="mp-sep" />
            {[1, 2, 3, 4].map((p) => (
              <button key={p} type="button" className={`mp-periodo ${partido.periodo === p ? 'activo' : ''}`} onClick={() => emitirAccion('PERIODO_FIJAR', { periodo: p })}>{p}Q</button>
            ))}
            <button type="button" className={`mp-periodo ${ot ? 'activo' : ''}`} onClick={() => emitirAccion('PERIODO_FIJAR', { periodo: ot ? Math.min(7, partido.periodo + 1) : 5 })} title={ot ? 'Pasar a la siguiente prórroga' : 'Prórroga'}>
              {ot ? etiquetaPeriodo(partido.periodo) : 'OT'}
            </button>
          </div>
        </div>

        <p className={`mp-destino ${hayDestino ? 'listo' : ''}`} style={{ '--mp-color': equipoSel.color }}>
          {jugadorSel ? <>Anotando a <b>#{jugadorSel.dorsal ?? '–'} {jugadorSel.nombre}</b> ({equipoSel.nombre})</>
            : hayDestino ? <>Jugada de equipo: <b>{equipoSel.nombre}</b></>
              : 'Tocá un jugador o «Colectivo» y después la acción'}
        </p>

        <div className="mp-grandes">
          <button type="button" className="mp-grande verde" disabled={!hayDestino} onClick={() => accion('PUNTO', { puntos: 2 })}><b>+2</b><small>DOBLE / CANASTA</small></button>
          <button type="button" className="mp-grande azul" disabled={!hayDestino} onClick={() => accion('PUNTO', { puntos: 3 })}><b>+3</b><small>TRIPLE</small></button>
          <button type="button" className="mp-grande naranja" disabled={!hayDestino} onClick={() => accion('TIRO_LIBRE')}><b>+1</b><small>TIRO LIBRE</small></button>
          <button type="button" className="mp-grande rojo" disabled={!hayDestino} onClick={() => accion('FALTA', { tipoFalta: 'personal' })}><b>⚠ FALTA</b><small>PERSONAL</small></button>
        </div>

        <div className="mp-faltas-esp">
          <button type="button" className="mp-esp ambar" disabled={!hayDestino} onClick={() => accion('FALTA', { tipoFalta: 'tecnica' })}><b>◆ TÉCNICA (T)</b><small>2T = Expulsión</small></button>
          <button type="button" className="mp-esp rosa" disabled={!hayDestino} onClick={() => accion('FALTA', { tipoFalta: 'antideportiva' })}><b>● ANTIDEP. (U)</b><small>2U = Expulsión</small></button>
          <button type="button" className="mp-esp rojo" disabled={!hayDestino} onClick={() => accion('FALTA', { tipoFalta: 'descalificante' })}><b>⛔ DESCALIF.</b><small>Expulsión (D)</small></button>
        </div>

        <div className="mp-tiempos">
          {['local', 'visita'].map((lado) => {
            const quedan = lado === 'local' ? partido.timeoutsLocal : partido.timeoutsVisita;
            return (
              <button key={lado} type="button" className={`mp-tiempo ${lado}`} disabled={quedan <= 0} onClick={() => solicitarTimeout(lado)}>
                <b>⏱ TIEMPO {lado === 'local' ? 'LOCAL' : 'VISITA'}</b>
                <small>{quedan} disp.</small>
              </button>
            );
          })}
        </div>

        <div className="mp-stats">
          {ESTADISTICAS.map(([tipo, extra, etq, icono]) => (
            <button key={etq} type="button" className="mp-stat" disabled={!hayDestino} onClick={() => accion(tipo, extra)}>
              <span aria-hidden="true">{icono}</span> {etq}
            </button>
          ))}
        </div>

        <div className="mp-pie">
          <button type="button" className="mp-deshacer" disabled={!partido.ultimaJugada} onClick={deshacer}>
            ↶ {partido.ultimaJugada ? `Deshacer: ${describirUltima(partido.ultimaJugada)}` : 'Nada para deshacer'}
          </button>
          <span className="mp-jugadas">{jugadas.length} jugadas</span>
        </div>
      </div>

      <div className="mp-col-lado">
        <CabezaEquipo lado="visita" equipo={partido.equipoVisita} pts={partido.ptsVisita} faltasPeriodo={partido.faltasPeriodoVisita} bonus={Boolean(partido.bonusVisita)} timeouts={partido.timeoutsVisita} posesion={partido.posesion} periodo={partido.periodo} />
        {columna('visita')}
      </div>
    </div>
  );
}

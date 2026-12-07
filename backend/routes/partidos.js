import { Router } from 'express';
import pool from '../db.js';
import { authenticate, firmarTokenLector, versionDeSesion } from '../middleware/auth.js';
import { construirEstado, reiniciarPartido, archivarPartido, equipoVacio, borrarBorradorSuelto } from '../socket/estadoPartido.js';
import { generarToken } from '../utils/token.js';

const router = Router();
router.use(authenticate);

async function partidoDelUsuario(id, userId) {
  // Ver el mismo guard en routes/equipos.js (equipoDelUsuario) — un id no
  // numérico acá, sin este corte, revienta la query y tira abajo TODO el
  // proceso del backend (promesa sin atrapar, se llama antes del
  // try/catch de cada ruta).
  if (!/^\d+$/.test(String(id))) return null;
  const resultado = await pool.query('SELECT * FROM partidos WHERE id = $1 AND user_id = $2', [id, userId]);
  return resultado.rows[0] || null;
}

// Un diseño no solo define el look del tablero — sus toggles de "Opciones"
// (anunciarJugadas/mostrarNomina/anunciarFaltas/mostrarEstadisticas) deciden
// qué escenas nacen activas para el partido armado con ese diseño. Sin
// diseño (o sin ese toggle definido) todo arranca activo por defecto.
function activoSegunToggle(configDiseno, clave) {
  return configDiseno?.[clave] !== false;
}

async function crearEscenasPorDefecto(partidoId, disenoIdMarcador, configDiseno) {
  // Las 4 escenas quedan enlazadas al MISMO diseño — sin esto, una escena
  // dedicada de Nómina/Estadísticas/Anuncios (fuente de OBS aparte, no la
  // compuesta) se quedaba sin diseño (diseno_id null) y por lo tanto sin
  // NINGUNA personalización (color/tamaño/posición/animación, nada de lo
  // que se elige en "Personalizar diseño"): ni al cargarla ni al recibir
  // cambios en vivo por socket (ver roomDiseno en backend/socket/index.js,
  // que solo se une si escena.diseno_id existe).
  const definicion = [
    { tipo: 'marcador', nombre: 'Marcador', disenoId: disenoIdMarcador || null, activo: true, config: {} },
    { tipo: 'nomina', nombre: 'Nómina', disenoId: disenoIdMarcador || null, activo: activoSegunToggle(configDiseno, 'mostrarNomina'), config: {} },
    {
      tipo: 'estadisticas',
      nombre: 'Estadísticas',
      disenoId: disenoIdMarcador || null,
      activo: activoSegunToggle(configDiseno, 'mostrarEstadisticas'),
      config: { modo: 'equipo', equipo: 'local' },
    },
    {
      tipo: 'anuncios',
      nombre: 'Anuncios',
      disenoId: disenoIdMarcador || null,
      activo: activoSegunToggle(configDiseno, 'anunciarJugadas'),
      config: { anunciarFaltas: activoSegunToggle(configDiseno, 'anunciarFaltas') },
    },
  ];

  const filas = [];
  for (const base of definicion) {
    const resultado = await pool.query(
      'INSERT INTO escenas (partido_id, tipo, nombre, diseno_id, config, activo, public_token) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7) RETURNING *',
      [partidoId, base.tipo, base.nombre, base.disenoId, JSON.stringify(base.config), base.activo, generarToken()]
    );
    filas.push(resultado.rows[0]);
  }
  return filas;
}

router.get('/', async (req, res) => {
  try {
    const resultado = await pool.query(
      `SELECT p.*, el.nombre AS equipo_local_nombre, ev.nombre AS equipo_visita_nombre,
              el.color AS equipo_local_color, ev.color AS equipo_visita_color,
              el.logo_url AS equipo_local_logo_url, ev.logo_url AS equipo_visita_logo_url
       FROM partidos p
       JOIN equipos el ON el.id = p.equipo_local_id
       JOIN equipos ev ON ev.id = p.equipo_visita_id
       WHERE p.user_id = $1
       ORDER BY p.creado_en DESC`,
      [req.userId]
    );
    res.json({ partidos: resultado.rows });
  } catch (error) {
    console.error('[GET /partidos]', error);
    res.status(500).json({ error: 'No se pudieron obtener los partidos' });
  }
});

router.post('/', async (req, res) => {
  const equipoLocalId = Number(req.body?.equipo_local_id);
  const equipoVisitaId = Number(req.body?.equipo_visita_id);
  const quintetoLocalIds = Array.isArray(req.body?.quinteto_local_ids) ? req.body.quinteto_local_ids.map(Number) : [];
  const quintetoVisitaIds = Array.isArray(req.body?.quinteto_visita_ids) ? req.body.quinteto_visita_ids.map(Number) : [];
  const disenoIdMarcador = req.body?.diseno_id ? Number(req.body.diseno_id) : null;

  // Sin equipos (Diseños → Juego en vivo): los equipos y nóminas se eligen en la Mesa,
  // así que el partido nace con dos nóminas rápidas vacías (o retoma el activo tal cual).
  const sinEquipos = !req.body?.equipo_local_id && !req.body?.equipo_visita_id;
  if (!sinEquipos && (!equipoLocalId || !equipoVisitaId || equipoLocalId === equipoVisitaId)) {
    return res.status(400).json({ error: 'Selecciona dos equipos distintos' });
  }

  try {
    const equipos = sinEquipos ? null : await pool.query('SELECT id FROM equipos WHERE id = ANY($1::int[]) AND user_id = $2', [
      [equipoLocalId, equipoVisitaId],
      req.userId,
    ]);
    if (!sinEquipos && equipos.rows.length !== 2) return res.status(404).json({ error: 'Alguno de los equipos no existe' });

    let configDiseno = null;
    if (disenoIdMarcador) {
      const diseno = await pool.query('SELECT id, config, partido_activo_id FROM disenos_guardados WHERE id = $1 AND user_id = $2', [disenoIdMarcador, req.userId]);
      if (diseno.rows.length === 0) return res.status(404).json({ error: 'Diseño no encontrado' });
      configDiseno = diseno.rows[0].config;

      // Un diseño ya "activado" para jugar recuerda su partido: volver del
      // catálogo (o de cualquier lado) y reabrir "Juego en vivo" debe
      // retomar el MISMO enlace de OBS ya cargado, siempre — sea que se
      // esté retomando el mismo partido en curso, o que se haya elegido un
      // rival distinto (lo normal: cada partido real es contra otro
      // equipo). Antes acá se devolvía la fila existente TAL CUAL sin mirar
      // si equipo_local_id/equipo_visita_id habían cambiado — así que armar
      // "Juego en vivo" contra un rival nuevo mostraba el marcador viejo (u
      // otros equipos) hasta que alguien creaba un partido aparte a mano,
      // lo que sí generaba un enlace distinto. Ahora, si los equipos
      // cambiaron, se reutiliza esta MISMA fila (mismo id, mismo
      // public_token) con reiniciarPartido: archiva el partido anterior (si
      // tenía jugadas — aparece solo en "Partidos → Guardados") y deja el
      // marcador en 0-0 con los equipos nuevos, sin tocar el enlace.
      const partidoActivoId = diseno.rows[0].partido_activo_id;
      if (partidoActivoId) {
        const existente = await partidoDelUsuario(partidoActivoId, req.userId);
        if (existente) {
          const escenasExistentes = await pool.query('SELECT * FROM escenas WHERE partido_id = $1 ORDER BY creado_en ASC', [existente.id]);
          const mismoEmparejamiento = existente.equipo_local_id === equipoLocalId && existente.equipo_visita_id === equipoVisitaId;
          if (sinEquipos || mismoEmparejamiento) {
            return res.status(200).json({ partido: existente, escenas: escenasExistentes.rows });
          }
          const partidoReiniciado = await reiniciarPartido(existente, {
            equipoLocalId,
            equipoVisitaId,
            quintetoLocalIds,
            quintetoVisitaIds,
            minutosPeriodo: configDiseno?.minutosPeriodo,
            minutosProrroga: configDiseno?.minutosProrroga,
          });
          // Si OBS ya tiene esta escena abierta (el enlace fijo, ver arriba),
          // se entera del rival/marcador nuevo al instante, sin recargar.
          req.app.locals.io?.to(`partido:${partidoReiniciado.public_token}`).emit('estado', await construirEstado(partidoReiniciado));
          return res.status(200).json({ partido: partidoReiniciado, escenas: escenasExistentes.rows });
        }
      }
    }

    // El diseño define cuántos minutos dura cada período/prórroga (regla real
    // de juego, no solo estética) — se siembra acá tanto la columna (para que
    // "Período siguiente" más adelante sepa a qué resetear) como el reloj
    // inicial del propio partido (en vez de confiar en el DEFAULT de la
    // columna, que sería siempre 10:00 sin importar el diseño elegido).
    const minutosPeriodo = Number(configDiseno?.minutosPeriodo) || 10;
    const minutosProrroga = Number(configDiseno?.minutosProrroga) || 5;

    // Armar equipos (nómina + quinteto) ya pasó a vivir en "Personalizar
    // tablero → Equipos", antes de crear el partido — así que acá ya llega
    // todo resuelto (o a propósito vacío, para juego rápido). Ya no hace
    // falta el estado intermedio "prepartido" pidiendo lo mismo de nuevo en
    // la Mesa: el partido nace directo "en_curso".
    const localId = sinEquipos ? await equipoVacio(req.userId, 'local', null, null) : equipoLocalId;
    const visitaId = sinEquipos ? await equipoVacio(req.userId, 'visita', localId, null) : equipoVisitaId;
    const publicToken = generarToken();
    const resultado = await pool.query(
      `INSERT INTO partidos (user_id, public_token, equipo_local_id, equipo_visita_id, quinteto_local_ids, quinteto_visita_ids, minutos_periodo, minutos_prorroga, reloj_segundos, estado)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'en_curso') RETURNING *`,
      [req.userId, publicToken, localId, visitaId, quintetoLocalIds, quintetoVisitaIds, minutosPeriodo, minutosProrroga, minutosPeriodo * 60]
    );
    const partido = resultado.rows[0];
    const escenas = await crearEscenasPorDefecto(partido.id, disenoIdMarcador, configDiseno);
    if (disenoIdMarcador) {
      await pool.query('UPDATE disenos_guardados SET partido_activo_id = $1 WHERE id = $2', [partido.id, disenoIdMarcador]);
    }
    res.status(201).json({ partido, escenas });
  } catch (error) {
    console.error('[POST /partidos]', error);
    res.status(500).json({ error: 'No se pudo crear el partido' });
  }
});

// El lector de reloj por cámara pasó de tener un enlace POR PARTIDO (había
// que copiar uno nuevo cada vez que arrancaba otro juego) a uno solo, FIJO,
// por usuario — apenas se abre, hay que saber a QUÉ partido está mandando
// los RELOJ_INICIAR/PAUSAR/FIJAR sin que venga un id en la URL. Acá se
// resuelve: el partido "en_curso" más reciente del usuario logueado (si
// tiene varios abiertos a la vez, el que se tocó último es casi siempre el
// que está jugando de verdad ahora mismo). Registrada ANTES de GET /:id
// para que Express no confunda "activo" con un id de partido.
router.get('/activo', async (req, res) => {
  try {
    const resultado = await pool.query(
      `SELECT * FROM partidos WHERE user_id = $1 AND estado = 'en_curso' ORDER BY actualizado_en DESC LIMIT 1`,
      [req.userId]
    );
    const partido = resultado.rows[0];
    if (!partido) return res.status(404).json({ error: 'No hay ningún partido en curso ahora mismo' });
    res.json({ partido: await construirEstado(partido) });
  } catch (error) {
    console.error('[GET /partidos/activo]', error);
    res.status(500).json({ error: 'No se pudo obtener el partido activo' });
  }
});

router.get('/:id', async (req, res) => {
  const partido = await partidoDelUsuario(req.params.id, req.userId);
  if (!partido) return res.status(404).json({ error: 'Partido no encontrado' });
  res.json({ partido: await construirEstado(partido) });
});

// Acta oficial completa (con las imágenes de las firmas), para imprimirla desde la Mesa.
router.get('/:id/acta', async (req, res) => {
  const partido = await partidoDelUsuario(req.params.id, req.userId);
  if (!partido) return res.status(404).json({ error: 'Partido no encontrado' });
  // Todas las jugadas en orden: con ellas se arma la planilla FIBA (marcador acumulado, faltas, tiempos).
  const eventos = await pool.query(
    `SELECT id, tipo, equipo, jugador_id, puntos, periodo, reloj_segundos_evento, metadata
     FROM eventos_partido WHERE partido_id = $1 ORDER BY id ASC`,
    [partido.id]
  );
  res.json({ acta: partido.acta || null, eventos: eventos.rows });
});

// Enlace (y QR) para el celular que lee el marcador físico con la cámara:
// un token de alcance limitado a ESTE partido, así no hace falta iniciar
// sesión en ese celular ni darle acceso al resto de la cuenta.
router.post('/:id/enlace-lector', async (req, res) => {
  const partido = await partidoDelUsuario(req.params.id, req.userId);
  if (!partido) return res.status(404).json({ error: 'Partido no encontrado' });
  res.json({ token: firmarTokenLector(req.userId, partido.id, await versionDeSesion(req.userId)), expiraEnDias: 7 });
});

router.put('/:id/quintetos', async (req, res) => {
  const partido = await partidoDelUsuario(req.params.id, req.userId);
  if (!partido) return res.status(404).json({ error: 'Partido no encontrado' });

  const quintetoLocalIds = Array.isArray(req.body?.quinteto_local_ids)
    ? req.body.quinteto_local_ids.map(Number)
    : partido.quinteto_local_ids;
  const quintetoVisitaIds = Array.isArray(req.body?.quinteto_visita_ids)
    ? req.body.quinteto_visita_ids.map(Number)
    : partido.quinteto_visita_ids;

  try {
    const resultado = await pool.query(
      'UPDATE partidos SET quinteto_local_ids = $1, quinteto_visita_ids = $2, actualizado_en = now() WHERE id = $3 RETURNING *',
      [quintetoLocalIds, quintetoVisitaIds, partido.id]
    );
    res.json({ partido: resultado.rows[0] });
  } catch (error) {
    console.error('[PUT /partidos/:id/quintetos]', error);
    res.status(500).json({ error: 'No se pudieron actualizar los quintetos' });
  }
});

router.delete('/:id', async (req, res) => {
  const partido = await partidoDelUsuario(req.params.id, req.userId);
  if (!partido) return res.status(404).json({ error: 'Partido no encontrado' });

  // Si este partido es el tablero ACTIVO de algún diseño (disenos_guardados.
  // partido_activo_id), borrarlo lo deja huérfano — la columna tiene
  // ON DELETE SET NULL, así que no rompe la base, pero la PRÓXIMA vez que
  // se entra a "Juego en vivo" para ese diseño, al no encontrar un partido
  // activo, se crea uno NUEVO con un public_token distinto: el enlace de
  // OBS que ya estaba cargado ahí cambia solo, sin ningún aviso. Se bloquea
  // acá para que el enlace en uso nunca cambie como efecto secundario de
  // "Eliminar" — para borrar este partido de verdad, primero hay que dejar
  // de usarlo como tablero activo (reiniciarlo con otro equipo, o abrir
  // "Juego en vivo" con un diseño distinto).
  const disenosQueLoUsan = await pool.query(
    'SELECT nombre FROM disenos_guardados WHERE partido_activo_id = $1 AND user_id = $2',
    [partido.id, req.userId]
  );
  // ?forzar=1: el usuario ya vio el aviso y quiere borrarlo igual (el diseño creará otro partido y otro enlace).
  if (disenosQueLoUsan.rows.length > 0 && req.query.forzar !== '1') {
    const nombres = disenosQueLoUsan.rows.map((d) => d.nombre).join(', ');
    return res.status(409).json({
      error: `Este partido es el tablero activo de "${nombres}" — no se puede eliminar mientras esté en uso, porque el enlace de ese diseño cambiaría. Reiniciá el partido o pasá ese diseño a otro partido primero.`,
    });
  }

  try {
    await pool.query('DELETE FROM partidos WHERE id = $1', [partido.id]);
    for (const eq of [partido.equipo_local_id, partido.equipo_visita_id]) await borrarBorradorSuelto(eq);
    res.status(204).end();
  } catch (error) {
    console.error('[DELETE /partidos/:id]', error);
    res.status(500).json({ error: 'No se pudo eliminar el partido' });
  }
});

// Guardar en "Partidos → Guardados": solo cuando el usuario lo pide (Mesa → Finalizar o antes de
// reiniciar). Volver a guardarlo actualiza la misma foto.
router.post('/:id/guardar', async (req, res) => {
  const partido = await partidoDelUsuario(req.params.id, req.userId);
  if (!partido) return res.status(404).json({ error: 'Partido no encontrado' });
  try {
    const archivado = await archivarPartido(partido);
    if (!archivado) return res.status(400).json({ error: 'El partido todavía no tiene jugadas: no hay nada que guardar' });
    const actualizado = (await pool.query('SELECT * FROM partidos WHERE id = $1', [partido.id])).rows[0];
    req.app.locals.io?.to(`partido:${actualizado.public_token}`).emit('estado', await construirEstado(actualizado));
    res.json({ archivado: { id: archivado.id } });
  } catch (error) {
    console.error('[POST /partidos/:id/guardar]', error);
    res.status(500).json({ error: 'No se pudo guardar el partido' });
  }
});

router.get('/:id/escenas', async (req, res) => {
  const partido = await partidoDelUsuario(req.params.id, req.userId);
  if (!partido) return res.status(404).json({ error: 'Partido no encontrado' });
  try {
    // `capas`: qué capas tiene prendidas el diseño (la Mesa apaga los botones de
    // las que no van a salir) y los segundos de la presentación — sin bajar el diseño entero.
    const resultado = await pool.query(
      `SELECT e.*, jsonb_build_object(
         'mostrarNomina', d.config->'mostrarNomina', 'mostrarEstadisticas', d.config->'mostrarEstadisticas',
         'mostrarIntertanto', d.config->'mostrarIntertanto', 'presentacionSegundosJugador', d.config->'presentacionSegundosJugador'
       ) AS capas
       FROM escenas e LEFT JOIN disenos_guardados d ON d.id = e.diseno_id
       WHERE e.partido_id = $1 ORDER BY e.creado_en ASC`,
      [partido.id]
    );
    res.json({ escenas: resultado.rows });
  } catch (error) {
    console.error('[GET /partidos/:id/escenas]', error);
    res.status(500).json({ error: 'No se pudieron obtener las escenas' });
  }
});

const TIPOS_ESCENA_VALIDOS = ['marcador', 'nomina', 'estadisticas', 'anuncios'];

router.post('/:id/escenas', async (req, res) => {
  const partido = await partidoDelUsuario(req.params.id, req.userId);
  if (!partido) return res.status(404).json({ error: 'Partido no encontrado' });

  const tipo = String(req.body?.tipo || '').trim();
  const nombre = String(req.body?.nombre || '').trim();
  const disenoId = req.body?.diseno_id ? Number(req.body.diseno_id) : null;
  const config = typeof req.body?.config === 'object' && req.body.config !== null ? req.body.config : {};

  if (!TIPOS_ESCENA_VALIDOS.includes(tipo)) return res.status(400).json({ error: 'Tipo de escena inválido' });
  if (!nombre) return res.status(400).json({ error: 'El nombre de la escena es obligatorio' });

  if (disenoId) {
    const diseno = await pool.query('SELECT id FROM disenos_guardados WHERE id = $1 AND user_id = $2', [disenoId, req.userId]);
    if (diseno.rows.length === 0) return res.status(404).json({ error: 'Diseño no encontrado' });
  }

  try {
    const resultado = await pool.query(
      'INSERT INTO escenas (partido_id, tipo, nombre, diseno_id, config, public_token) VALUES ($1, $2, $3, $4, $5::jsonb, $6) RETURNING *',
      [partido.id, tipo, nombre, disenoId, JSON.stringify(config), generarToken()]
    );
    res.status(201).json({ escena: resultado.rows[0] });
  } catch (error) {
    console.error('[POST /partidos/:id/escenas]', error);
    res.status(500).json({ error: 'No se pudo crear la escena' });
  }
});

export default router;

// Estadísticas de jugadas en la base: libres suman a los PTS del jugador,
// tiros fallados cuentan como intentos, se puede deshacer una jugada del medio
// y el quinteto inicial guardado entra al elegir la nómina. Crea y borra su
// propio usuario; sin base de datos, se salta.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pool from '../db.js';
import {
  construirEstado, registrarPunto, registrarTiroLibre, registrarTiroFallado, registrarRebote, registrarTapon,
  deshacerJugada, actualizarQuintetos, quintetoInicial, elegirEquipoDeLado,
} from '../socket/estadoPartido.js';

const hayBase = await pool.query('SELECT 1').then(() => true, () => false);

test('jugadas: PTS con libres, intentos, deshacer del medio y quinteto inicial', { skip: !hayBase && 'sin base de datos' }, async (t) => {
  const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
  const [usuario] = await q('INSERT INTO usuarios (email, password_hash) VALUES ($1, $2) RETURNING id', [`test-${crypto.randomUUID()}@example.test`, 'x']);
  t.after(async () => {
    await q('DELETE FROM eventos_partido WHERE partido_id IN (SELECT id FROM partidos WHERE user_id = $1)', [usuario.id]);
    await q('DELETE FROM partidos WHERE user_id = $1', [usuario.id]);
    await q('DELETE FROM jugadores WHERE equipo_id IN (SELECT id FROM equipos WHERE user_id = $1)', [usuario.id]);
    await q('DELETE FROM equipos WHERE user_id = $1', [usuario.id]);
    await q('DELETE FROM usuarios WHERE id = $1', [usuario.id]);
    await pool.end();
  });
  const equipo = async (nombre, n) => {
    const [e] = await q('INSERT INTO equipos (user_id, nombre, color) VALUES ($1, $2, $3) RETURNING id', [usuario.id, nombre, '#000000']);
    const ids = [];
    for (let i = 1; i <= n; i += 1) ids.push((await q('INSERT INTO jugadores (equipo_id, dorsal, nombre) VALUES ($1, $2, $3) RETURNING id', [e.id, String(i), `J${i}`]))[0].id);
    return { id: e.id, ids };
  };
  const local = await equipo('A', 6);
  const visita = await equipo('B', 5);
  // Reloj con décimas: antes hacía fallar el cambio de quinteto (columna entera).
  let partido = (await q(
    `INSERT INTO partidos (user_id, public_token, equipo_local_id, equipo_visita_id, quinteto_local_ids, quinteto_visita_ids, minutos_periodo, minutos_prorroga, reloj_segundos, estado)
     VALUES ($1, $2, $3, $4, '{}', '{}', 10, 5, 596.85, 'en_curso') RETURNING *`,
    [usuario.id, crypto.randomUUID(), local.id, visita.id]
  ))[0];
  const j = local.ids[0];
  const yo = async () => (await construirEstado(partido)).equipoLocal.roster.find((x) => x.id === j);

  partido = await registrarPunto(partido, { equipo: 'local', jugadorId: j, puntos: 2 });
  partido = await registrarTiroLibre(partido, { equipo: 'local', jugadorId: j, convertidos: 1, intentos: 2 });
  await registrarTiroFallado(partido, { equipo: 'local', jugadorId: j, puntos: 3 });
  await registrarRebote(partido, { equipo: 'local', jugadorId: j, tipoRebote: 'ofensivo' });
  await registrarTapon(partido, { equipo: 'local', jugadorId: j });

  let stats = await yo();
  assert.equal(stats.pts, 3, 'los libres suman a los PTS del jugador');
  assert.deepEqual([stats.fg2m, stats.fg2a, stats.fg3m, stats.fg3a, stats.ftm, stats.fta], [1, 1, 0, 1, 1, 2]);
  assert.deepEqual([stats.reb, stats.oreb, stats.dreb, stats.blk], [1, 1, 0, 1]);
  assert.equal(partido.pts_local, 3, 'el fallado no suma al marcador');

  // Deshacer la canasta de 2 (no es la última jugada).
  const [canasta] = await q("SELECT id FROM eventos_partido WHERE partido_id = $1 AND tipo = 'PUNTO'", [partido.id]);
  partido = await deshacerJugada(partido, canasta.id);
  stats = await yo();
  assert.equal(partido.pts_local, 1);
  assert.equal(stats.pts, 1);
  assert.equal(stats.blk, 1, 'las demás jugadas siguen');
  await assert.rejects(deshacerJugada(partido, canasta.id), /ya no existe/);

  // Quinteto con reloj en décimas + quinteto inicial guardado.
  partido = await actualizarQuintetos(partido, { quintetoLocalIds: local.ids.slice(0, 5), quintetoVisitaIds: [] });
  await quintetoInicial(partido, { equipo: 'local', accion: 'guardar' });
  partido = await elegirEquipoDeLado(partido, { equipo: 'local', equipoId: null });
  assert.deepEqual(partido.quinteto_local_ids, []);
  partido = await elegirEquipoDeLado(partido, { equipo: 'local', equipoId: local.id });
  assert.deepEqual(partido.quinteto_local_ids, local.ids.slice(0, 5));
});

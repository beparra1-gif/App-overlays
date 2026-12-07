const resolveApiBaseUrl = () => {
  const envUrl = String(import.meta.env.VITE_API_URL || '').trim();
  if (envUrl) return envUrl.replace(/\/$/, '');
  if (typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname)) {
    return 'http://localhost:3000/api';
  }
  return '/api';
};

export const API_BASE_URL = resolveApiBaseUrl();

const TOKEN_KEY = 'app_overlays_token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (token) => {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
};

async function solicitud(path, { method = 'GET', body, autenticado = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (autenticado) {
    const token = getToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
  }

  const respuesta = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: body != null ? JSON.stringify(body) : undefined,
  });

  if (respuesta.status === 204) return null;

  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) {
    const error = new Error(datos?.error || `Error ${respuesta.status}`);
    // Campos extra del cuerpo del error (p. ej. partidos_bloqueando en
    // DELETE /equipos/:id) van colgando del error en vez de perderse — quien
    // atrapa el error sigue pudiendo usar err.message como siempre, y quien
    // necesite el detalle extra lo lee de err.data sin romper nada existente.
    error.status = respuesta.status;
    error.data = datos;
    throw error;
  }
  return datos;
}

export const urlLogo = (filename) => `${API_BASE_URL}/logos/file/${filename}`;
// `jugador.fotoUrl` (si tiene foto) ya viene como ruta relativa a la API
// (`/jugadores/foto/:token`, un token al azar; ver urlFotoJugador en backend/utils/token.js) — se arma la URL
// completa acá, mismo criterio que urlLogo.
export const urlFotoJugador = (fotoUrl) => (fotoUrl ? `${API_BASE_URL}${fotoUrl}` : null);

async function subirArchivo(path, formData) {
  const headers = {};
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const respuesta = await fetch(`${API_BASE_URL}${path}`, { method: 'POST', headers, body: formData });
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) throw new Error(datos?.error || `Error ${respuesta.status}`);
  return datos;
}

export const api = {
  registro: (payload) => solicitud('/auth/registro', { method: 'POST', body: payload, autenticado: false }),
  login: (payload) => solicitud('/auth/login', { method: 'POST', body: payload, autenticado: false }),
  loginGoogle: (credential) => solicitud('/auth/google', { method: 'POST', body: { credential }, autenticado: false }),
  olvidePassword: (email) => solicitud('/auth/olvide-password', { method: 'POST', body: { email }, autenticado: false }),
  resetearPassword: (token, password) => solicitud('/auth/resetear-password', { method: 'POST', body: { token, password }, autenticado: false }),
  me: () => solicitud('/auth/me'),
  actualizarPerfil: (payload) => solicitud('/auth/perfil', { method: 'PUT', body: payload }),
  cambiarPassword: (payload) => solicitud('/auth/password', { method: 'PUT', body: payload }),

  listarEquipos: () => solicitud('/equipos'),
  crearEquipo: (payload) => solicitud('/equipos', { method: 'POST', body: payload }),
  actualizarEquipo: (id, payload) => solicitud(`/equipos/${id}`, { method: 'PUT', body: payload }),
  eliminarEquipo: (id, opciones) => solicitud(`/equipos/${id}${opciones?.forzar ? '?forzar=true' : ''}`, { method: 'DELETE' }),
  listarJugadores: (equipoId, partidoId) => solicitud(`/equipos/${equipoId}/jugadores${partidoId ? `?partido_id=${partidoId}` : ''}`),
  crearJugador: (equipoId, payload) => solicitud(`/equipos/${equipoId}/jugadores`, { method: 'POST', body: payload }),
  guardarNomina: (equipoId, datos) => solicitud(`/equipos/${equipoId}/guardar-nomina`, { method: 'POST', body: datos }),
  copiarNomina: (equipoId, desdeEquipoId) => solicitud(`/equipos/${equipoId}/copiar-nomina`, { method: 'POST', body: { desde_equipo_id: desdeEquipoId } }),
  actualizarJugador: (id, payload) => solicitud(`/jugadores/${id}`, { method: 'PUT', body: payload }),
  eliminarJugador: (id, opciones) => solicitud(`/jugadores/${id}${opciones?.forzar ? '?forzar=true' : ''}`, { method: 'DELETE' }),
  subirFotoJugador: (id, archivo) => {
    const formData = new FormData();
    formData.append('archivo', archivo);
    return subirArchivo(`/jugadores/${id}/foto`, formData);
  },
  eliminarFotoJugador: (id) => solicitud(`/jugadores/${id}/foto`, { method: 'DELETE' }),

  listarPartidos: () => solicitud('/partidos'),
  crearPartido: (payload) => solicitud('/partidos', { method: 'POST', body: payload }),
  obtenerPartido: (id) => solicitud(`/partidos/${id}`),
  obtenerActa: (id) => solicitud(`/partidos/${id}/acta`),
  obtenerPartidoActivo: () => solicitud('/partidos/activo'),
  actualizarQuintetos: (id, payload) => solicitud(`/partidos/${id}/quintetos`, { method: 'PUT', body: payload }),
  eliminarPartido: (id, opciones) => solicitud(`/partidos/${id}${opciones?.forzar ? '?forzar=1' : ''}`, { method: 'DELETE' }),
  guardarPartido: (id) => solicitud(`/partidos/${id}/guardar`, { method: 'POST' }),

  listarPartidosArchivados: () => solicitud('/partidos-archivados'),
  obtenerPartidoArchivado: (id) => solicitud(`/partidos-archivados/${id}`),
  eliminarPartidoArchivado: (id) => solicitud(`/partidos-archivados/${id}`, { method: 'DELETE' }),

  // "Temporada" = todos los partidos archivados que comparten categoría/
  // rama de equipo, ver backend/routes/temporadas.js — categoria/rama
  // pueden venir vacíos (equipos sin esa categoría cargada), de ahí el
  // `?? ''` antes de meterlos en la URL.
  listarTemporadas: () => solicitud('/temporadas'),
  obtenerTablaTemporada: (categoria, rama) => solicitud(`/temporadas/tabla?${new URLSearchParams({ categoria: categoria ?? '', rama: rama ?? '' })}`),
  obtenerJugadoresTemporada: (categoria, rama) => solicitud(`/temporadas/jugadores?${new URLSearchParams({ categoria: categoria ?? '', rama: rama ?? '' })}`),
  obtenerHistorialTemporada: (categoria, rama) => solicitud(`/temporadas/historial?${new URLSearchParams({ categoria: categoria ?? '', rama: rama ?? '' })}`),

  obtenerMarcadorPublico: (token) => solicitud(`/public/partidos/${token}`, { autenticado: false }),

  listarPatrocinadores: () => solicitud('/patrocinadores'),
  crearPatrocinador: (payload) => solicitud('/patrocinadores', { method: 'POST', body: payload }),
  actualizarPatrocinador: (id, payload) => solicitud(`/patrocinadores/${id}`, { method: 'PUT', body: payload }),
  eliminarPatrocinador: (id) => solicitud(`/patrocinadores/${id}`, { method: 'DELETE' }),

  listarLogos: () => solicitud('/logos'),
  subirLogo: (archivo, nombre, categoria) => {
    const formData = new FormData();
    formData.append('archivo', archivo);
    formData.append('nombre', nombre || archivo.name);
    if (categoria) formData.append('categoria', categoria);
    return subirArchivo('/logos', formData);
  },
  actualizarLogo: (id, payload) => solicitud(`/logos/${id}`, { method: 'PUT', body: payload }),
  eliminarLogo: (id) => solicitud(`/logos/${id}`, { method: 'DELETE' }),

  listarPlantillasOcultas: () => solicitud('/disenos/plantillas-ocultas'),
  listarDisenos: () => solicitud('/disenos'),
  crearDiseno: (payload) => solicitud('/disenos', { method: 'POST', body: payload }),
  actualizarDiseno: (id, payload) => solicitud(`/disenos/${id}`, { method: 'PUT', body: payload }),
  eliminarDiseno: (id) => solicitud(`/disenos/${id}`, { method: 'DELETE' }),

  listarEscenas: (partidoId) => solicitud(`/partidos/${partidoId}/escenas`),
  crearEscena: (partidoId, payload) => solicitud(`/partidos/${partidoId}/escenas`, { method: 'POST', body: payload }),
  actualizarEscena: (id, payload) => solicitud(`/escenas/${id}`, { method: 'PUT', body: payload }),
  eliminarEscena: (id) => solicitud(`/escenas/${id}`, { method: 'DELETE' }),

  obtenerEscenaPublica: (token) => solicitud(`/public/escenas/${token}`, { autenticado: false }),
  obtenerLector: (token) => solicitud(`/public/lector/${token}`, { autenticado: false }),
  crearEnlaceOperador: () => solicitud('/auth/operador', { method: 'POST' }),
  anularOperadores: () => solicitud('/auth/operador', { method: 'DELETE' }),
  obtenerTablaPublica: (publicToken) => solicitud(`/public/tabla/${publicToken}`, { autenticado: false }),
  crearEnlaceLector: (partidoId) => solicitud(`/partidos/${partidoId}/enlace-lector`, { method: 'POST' }),

  listarPosiciones: () => solicitud('/posiciones'),
  crearPosicion: (payload) => solicitud('/posiciones', { method: 'POST', body: payload }),
  eliminarPosicion: (id) => solicitud(`/posiciones/${id}`, { method: 'DELETE' }),

  listarPlantillasPersonalizadas: () => solicitud('/plantillas-personalizadas'),
  crearPlantillaPersonalizada: (payload) => solicitud('/plantillas-personalizadas', { method: 'POST', body: payload }),
  renombrarPlantillaPersonalizada: (id, nombre) => solicitud(`/plantillas-personalizadas/${id}`, { method: 'PUT', body: { nombre } }),
  eliminarPlantillaPersonalizada: (id) => solicitud(`/plantillas-personalizadas/${id}`, { method: 'DELETE' }),

  adminListarUsuarios: () => solicitud('/admin/usuarios'),
  adminListarDisenosDeUsuario: (userId) => solicitud(`/admin/usuarios/${userId}/disenos`),
  adminEliminarDiseno: (id) => solicitud(`/admin/disenos/${id}`, { method: 'DELETE' }),
  adminListarPlantillasOcultas: () => solicitud('/admin/plantillas-ocultas'),
  adminOcultarPlantilla: (id) => solicitud(`/admin/plantillas/${id}`, { method: 'DELETE' }),
  adminRestaurarPlantilla: (id) => solicitud(`/admin/plantillas/${id}/restaurar`, { method: 'POST' }),
};

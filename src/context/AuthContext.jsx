import { createContext, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [usuario, setUsuario] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [sinConexion, setSinConexion] = useState(false);

  useEffect(() => {
    if (!getToken()) {
      setCargando(false);
      return undefined;
    }
    // Solo un rechazo real del servidor (401/403) cierra la sesión. Sin
    // conexión (o el servidor caído) se reintenta: antes recargar la Mesa sin
    // internet borraba la sesión y dejaba al operador en el login.
    let reintento;
    let vivo = true;
    const verificar = () => api
      .me()
      .then((datos) => { if (vivo) { setUsuario(datos.usuario); setSinConexion(false); setCargando(false); } })
      .catch((err) => {
        if (!vivo) return;
        if (err.status === 401 || err.status === 403) { setToken(null); setCargando(false); return; }
        setSinConexion(true);
        reintento = setTimeout(verificar, 3000);
      });
    verificar();
    return () => { vivo = false; clearTimeout(reintento); };
  }, []);

  // Las 4 formas de terminar con una sesión iniciada (login, registro,
  // Google, reset de contraseña) devuelven la misma forma { token, usuario }
  // — todas pasan por acá para no repetir el guardado en 4 lados.
  const establecerSesion = (datos) => {
    setToken(datos.token);
    setUsuario(datos.usuario);
  };

  const login = async (email, password) => establecerSesion(await api.login({ email, password }));
  const registro = async (email, password, nombre) => establecerSesion(await api.registro({ email, password, nombre }));
  const loginGoogle = async (credential) => establecerSesion(await api.loginGoogle(credential));
  const resetearPassword = async (token, password) => establecerSesion(await api.resetearPassword(token, password));

  // Editar el perfil no devuelve un token nuevo (la sesión sigue siendo la
  // misma) — solo hace falta refrescar los datos del usuario ya logueado.
  const actualizarPerfil = async (payload) => {
    const { usuario: actualizado } = await api.actualizarPerfil(payload);
    setUsuario(actualizado);
    return actualizado;
  };

  const logout = () => {
    setToken(null);
    setUsuario(null);
  };

  return (
    <AuthContext.Provider value={{ usuario, cargando, sinConexion, login, registro, loginGoogle, resetearPassword, actualizarPerfil, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const contexto = useContext(AuthContext);
  if (!contexto) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return contexto;
}

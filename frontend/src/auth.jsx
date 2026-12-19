import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, setOnUnauthorized } from './api';

const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined = carregando; null = sem sessão
  const [aviso, setAviso] = useState('');

  const carregar = useCallback(async () => {
    try {
      setUser(await api.get('/auth/me'));
    } catch (e) {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    setOnUnauthorized((msg) => { setUser(null); if (msg) setAviso(msg); });
    carregar();
  }, [carregar]);

  const sair = async () => {
    try { await api.post('/auth/logout'); } catch { /* ignore */ }
    setUser(null);
  };

  const pode = (modulo, acao = 'visualizar') => !!user?.perms?.[modulo]?.includes(acao);

  return (
    <AuthCtx.Provider value={{ user, setUser, carregar, sair, pode, aviso, setAviso }}>
      {children}
    </AuthCtx.Provider>
  );
}

/** Encerramento por inatividade com aviso prévio (item 4.8). */
export function useInatividade() {
  const { user, sair, setAviso } = useAuth();
  const [restante, setRestante] = useState(null);
  const ultimo = useRef(Date.now());
  const ultimoPing = useRef(Date.now());

  useEffect(() => {
    if (!user?.sessao) return;
    const limite = user.sessao.inatividade_min * 60000;
    const aviso = user.sessao.aviso_seg * 1000;
    const atividade = () => {
      ultimo.current = Date.now();
      // renova a sessão no servidor no máximo a cada 60s
      if (Date.now() - ultimoPing.current > 60000) { ultimoPing.current = Date.now(); api.post('/auth/ping').catch(() => {}); }
    };
    const evs = ['mousedown', 'keydown', 'touchstart', 'scroll'];
    evs.forEach((e) => window.addEventListener(e, atividade, { passive: true }));
    const t = setInterval(() => {
      const ocioso = Date.now() - ultimo.current;
      if (ocioso >= limite) {
        setAviso('Sessão encerrada por inatividade.');
        sair();
      } else if (ocioso >= limite - aviso) setRestante(Math.ceil((limite - ocioso) / 1000));
      else setRestante(null);
    }, 1000);
    return () => { evs.forEach((e) => window.removeEventListener(e, atividade)); clearInterval(t); };
  }, [user, sair, setAviso]);

  const continuar = () => { ultimo.current = Date.now(); ultimoPing.current = Date.now(); api.post('/auth/ping').catch(() => {}); setRestante(null); };
  return { restante, continuar };
}

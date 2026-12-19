import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { Field } from '../components/ui';

export function Login() {
  const { carregar, aviso, setAviso, user } = useAuth();
  const [f, setF] = useState({ usuario: '', senha: '' });
  const [mfa, setMfa] = useState(null);
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState('');
  const [modo, setModo] = useState('login');
  const [msg, setMsg] = useState('');
  const [enviando, setEnviando] = useState(false);
  const nav = useNavigate();

  useEffect(() => { if (user) nav('/'); }, [user, nav]);

  const entrar = async (e) => {
    e.preventDefault(); setErro(''); setAviso(''); setEnviando(true);
    try {
      const r = mfa ? await api.post('/auth/login/mfa', { desafio: mfa.desafio, codigo }) : await api.post('/auth/login', f);
      if (r.mfa) { setMfa(r); return; }
      await carregar();
      nav('/');
    } catch (e2) { setErro(e2.message); } finally { setEnviando(false); }
  };

  const recuperar = async (e) => {
    e.preventDefault(); setErro('');
    try { const r = await api.post('/auth/esqueci-senha', { email: f.usuario }); setMsg(r.mensagem); } catch (e2) { setErro(e2.message); }
  };

  return (
    <div className="login-bg">
      <div className="login-box">
        <img className="login-logo" src="/logo-dopet.png" alt="DoPet — Mais saúde, mais momentos juntos" />
        <div className="login-tag">PRONTUÁRIO VETERINÁRIO</div>
        {aviso && <div className="alerta warn" style={{ marginTop: 12 }}>{aviso}</div>}
        {modo === 'login' ? (
          <form onSubmit={entrar}>
            {!mfa ? (<>
              <Field label="E-mail ou usuário"><input autoFocus autoComplete="username" value={f.usuario} onChange={(e) => setF({ ...f, usuario: e.target.value })} /></Field>
              <Field label="Senha"><input type="password" autoComplete="current-password" value={f.senha} onChange={(e) => setF({ ...f, senha: e.target.value })} /></Field>
            </>) : (
              <Field label={mfa.mfa === 'email' ? 'Código enviado ao seu e-mail' : 'Código do aplicativo autenticador'}>
                <input autoFocus inputMode="numeric" value={codigo} onChange={(e) => setCodigo(e.target.value)} />
              </Field>
            )}
            {erro && <div className="alerta err">{erro}</div>}
            <button className="btn primary" disabled={enviando}>{mfa ? 'Confirmar código' : 'Entrar'}</button>
            {!mfa && <button type="button" className="btn link" onClick={() => { setModo('recuperar'); setErro(''); }}>Esqueci minha senha</button>}
            {mfa && <button type="button" className="btn link" onClick={() => { setMfa(null); setCodigo(''); }}>Voltar</button>}
          </form>
        ) : (
          <form onSubmit={recuperar}>
            <Field label="E-mail cadastrado"><input autoFocus type="email" value={f.usuario} onChange={(e) => setF({ ...f, usuario: e.target.value })} /></Field>
            {erro && <div className="alerta err">{erro}</div>}
            {msg && <div className="alerta ok">{msg}</div>}
            <button className="btn primary">Enviar instruções</button>
            <button type="button" className="btn link" onClick={() => { setModo('login'); setMsg(''); }}>Voltar ao login</button>
          </form>
        )}
        <p className="mute small" style={{ marginTop: 18 }}>Acesso individual e intransferível. Use apenas redes e dispositivos confiáveis.</p>
      </div>
    </div>
  );
}

function RegrasSenha() {
  const [p, setP] = useState(null);
  useEffect(() => { api.get('/auth/politica-senha').then(setP).catch(() => {}); }, []);
  if (!p) return null;
  const r = [`mínimo de ${p.senha_tamanho_minimo} caracteres`];
  if (p.senha_exigir_maiuscula) r.push('uma letra maiúscula');
  if (p.senha_exigir_numero) r.push('um número');
  if (p.senha_exigir_simbolo) r.push('um símbolo');
  if (p.senha_historico) r.push(`diferente das últimas ${p.senha_historico}`);
  return <small className="hint">A senha deve ter: {r.join(', ')}.</small>;
}

export function TrocarSenhaObrigatoria() {
  const { carregar, sair } = useAuth();
  const [f, setF] = useState({ senha_atual: '', nova_senha: '', confirmar: '' });
  const [erro, setErro] = useState('');
  const enviar = async (e) => {
    e.preventDefault(); setErro('');
    if (f.nova_senha !== f.confirmar) return setErro('A confirmação não confere.');
    try { await api.post('/auth/trocar-senha', f); await carregar(); } catch (e2) { setErro(e2.message); }
  };
  return (
    <div className="login-bg">
      <div className="login-box">
        <img className="login-logo" src="/logo-dopet.png" alt="DoPet" style={{ width: 140 }} />
        <h1>Trocar senha</h1>
        <div className="mute">É necessário definir uma nova senha para continuar.</div>
        <form onSubmit={enviar}>
          <Field label="Senha atual"><input type="password" value={f.senha_atual} onChange={(e) => setF({ ...f, senha_atual: e.target.value })} /></Field>
          <Field label="Nova senha"><input type="password" value={f.nova_senha} onChange={(e) => setF({ ...f, nova_senha: e.target.value })} /><RegrasSenha /></Field>
          <Field label="Confirmar nova senha"><input type="password" value={f.confirmar} onChange={(e) => setF({ ...f, confirmar: e.target.value })} /></Field>
          {erro && <div className="alerta err">{erro}</div>}
          <button className="btn primary">Salvar nova senha</button>
          <button type="button" className="btn link" onClick={sair}>Sair</button>
        </form>
      </div>
    </div>
  );
}

export function RedefinirSenha() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const [f, setF] = useState({ senha: '', confirmar: '' });
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState(false);
  const enviar = async (e) => {
    e.preventDefault(); setErro('');
    if (f.senha !== f.confirmar) return setErro('A confirmação não confere.');
    try { await api.post('/auth/redefinir-senha', { token: sp.get('token'), senha: f.senha }); setOk(true); } catch (e2) { setErro(e2.message); }
  };
  return (
    <div className="login-bg">
      <div className="login-box">
        <img className="login-logo" src="/logo-dopet.png" alt="DoPet" style={{ width: 140 }} />
        <h1>Redefinir senha</h1>
        {ok ? (<><div className="alerta ok" style={{ marginTop: 12 }}>Senha redefinida.</div><button className="btn primary" onClick={() => nav('/')}>Ir para o login</button></>) : (
          <form onSubmit={enviar}>
            <Field label="Nova senha"><input type="password" value={f.senha} onChange={(e) => setF({ ...f, senha: e.target.value })} /><RegrasSenha /></Field>
            <Field label="Confirmar"><input type="password" value={f.confirmar} onChange={(e) => setF({ ...f, confirmar: e.target.value })} /></Field>
            {erro && <div className="alerta err">{erro}</div>}
            <button className="btn primary">Redefinir</button>
          </form>
        )}
      </div>
    </div>
  );
}

export { RegrasSenha };

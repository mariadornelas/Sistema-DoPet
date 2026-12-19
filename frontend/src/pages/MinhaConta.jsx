import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Card, Field, Input, Page, useAcao, useForm } from '../components/ui';
import { RegrasSenha } from './Login';

export default function MinhaConta() {
  const { user, carregar } = useAuth();
  const acao = useAcao();
  const [f, set, setF] = useForm({ senha_atual: '', nova_senha: '', confirmar: '' });
  const [totp, setTotp] = useState(null);
  const [codigo, setCodigo] = useState('');

  const trocar = async (e) => {
    e.preventDefault();
    if (f.nova_senha !== f.confirmar) return acao(() => Promise.reject(new Error('A confirmação não confere.')));
    if (await acao(() => api.post('/auth/trocar-senha', f), 'Senha alterada.')) setF({ senha_atual: '', nova_senha: '', confirmar: '' });
  };
  const iniciarApp = async () => setTotp(await api.post('/auth/mfa/iniciar', { tipo: 'app' }));
  const confirmarApp = async () => { if (await acao(() => api.post('/auth/mfa/confirmar', { codigo }), '2º fator por aplicativo ativado.')) { setTotp(null); carregar(); } };

  return (
    <Page titulo="Minha conta" sub={`${user.nome} · ${user.email}${user.registro_profissional ? ' · ' + user.registro_profissional : ''}`}>
      <Card titulo="Perfis e acesso">
        <div className="small">Perfis: {user.perfis.map((p) => p.nome).join(', ') || 'nenhum'} · Escopo de prontuários: {{ todos: 'todos', unidade: 'próprios e da unidade', proprios: 'somente os próprios' }[user.escopo]}</div>
      </Card>
      <Card titulo="Trocar senha">
        <form onSubmit={trocar} className="grid g3">
          <Field label="Senha atual"><Input type="password" value={f.senha_atual} onChange={set('senha_atual')} autoComplete="current-password" /></Field>
          <Field label="Nova senha"><Input type="password" value={f.nova_senha} onChange={set('nova_senha')} autoComplete="new-password" /><RegrasSenha /></Field>
          <Field label="Confirmar"><Input type="password" value={f.confirmar} onChange={set('confirmar')} autoComplete="new-password" /></Field>
          <div><button className="btn primary">Salvar</button></div>
        </form>
      </Card>
      <Card titulo="Segundo fator de autenticação">
        <p className="small">Situação: <strong>{{ app: 'Aplicativo autenticador', email: 'Código por e-mail' }[user.mfa_tipo] || 'Desativado'}</strong>{user.mfa_obrigatorio && ' · obrigatório nesta clínica'}</p>
        <div className="acoes">
          <button className="btn" onClick={iniciarApp}>Usar aplicativo autenticador</button>
          <button className="btn" onClick={() => acao(() => api.post('/auth/mfa/iniciar', { tipo: 'email' }), '2º fator por e-mail ativado.').then(carregar)}>Usar código por e-mail</button>
          {user.mfa_tipo && !user.mfa_obrigatorio && <button className="btn danger" onClick={() => acao(() => api.post('/auth/mfa/desativar'), '2º fator desativado.').then(carregar)}>Desativar</button>}
        </div>
        {totp && (
          <div className="alerta" style={{ marginTop: 12 }}>
            <p>No aplicativo autenticador (Google Authenticator, Microsoft Authenticator, Authy etc.), adicione uma conta com a chave abaixo:</p>
            <p><code style={{ fontSize: 16, userSelect: 'all' }}>{totp.secret}</code></p>
            <p className="small">Ou use o link: <code style={{ userSelect: 'all', wordBreak: 'break-all' }}>{totp.uri}</code></p>
            <div className="acoes"><input style={{ maxWidth: 160 }} placeholder="Código de 6 dígitos" value={codigo} onChange={(e) => setCodigo(e.target.value)} inputMode="numeric" /><button className="btn primary" onClick={confirmarApp}>Confirmar</button></div>
          </div>
        )}
      </Card>
      <Card titulo="Orientações de segurança">
        <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
          <li>Seu login é individual e intransferível; não compartilhe sua senha.</li>
          <li>Ao acessar fora do estabelecimento, use redes e dispositivos confiáveis; evite redes Wi-Fi públicas.</li>
          <li>Encerre a sessão (Sair) ao terminar, principalmente em dispositivos compartilhados.</li>
          <li>Em celular/tablet, mantenha bloqueio de tela ativo.</li>
        </ul>
      </Card>
    </Page>
  );
}

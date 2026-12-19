import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { Badge, Card, Carregando, Check, Erro, Field, fmtDataHora, Input, Modal, Page, Select, useAcao, useApi, useApoio, useDialog, useForm, Vazio, invalidarApoio } from '../components/ui';
import { RegrasSenha } from './Login';

function UsuarioModal({ u, perfis, unidades, onClose }) {
  const acao = useAcao();
  const [f, set] = useForm({ ...u, perfis: (u.perfis || []).map((p) => p.id) });
  const toggle = (id) => set('perfis', f.perfis.includes(id) ? f.perfis.filter((x) => x !== id) : [...f.perfis, id]);
  const salvar = async () => {
    const r = await acao(() => (f.id ? api.put(`/usuarios/${f.id}`, f) : api.post('/usuarios', f)), 'Usuário salvo.');
    if (r) { invalidarApoio(); onClose(true); }
  };
  return (
    <Modal titulo={f.id ? 'Editar usuário' : 'Novo usuário'} largo onClose={() => onClose(false)} acoes={<><button className="btn" onClick={() => onClose(false)}>Cancelar</button><button className="btn primary" onClick={salvar}>Salvar</button></>}>
      <div className="grid">
        <Field label="Nome" span={2}><Input value={f.nome} onChange={set('nome')} /></Field>
        <Field label="E-mail (login)"><Input type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="Usuário" opcional><Input value={f.login} onChange={set('login')} /></Field>
        <Field label="Telefone" opcional><Input value={f.telefone} onChange={set('telefone')} /></Field>
        <Field label="Registro profissional" opcional hint="Ex.: CRMV/UF — exibido no prontuário, não editável por ele."><Input value={f.registro_profissional} onChange={set('registro_profissional')} /></Field>
        <Field label="Unidade" opcional><Select value={f.unidade_id} onChange={set('unidade_id')} options={unidades} /></Field>
        {!f.id && <Field label="Senha provisória"><Input type="text" value={f.senha} onChange={set('senha')} autoComplete="new-password" /><RegrasSenha /></Field>}
        <Field label="Perfis (permissões somadas)" span={4}>
          <div className="chips">{perfis.filter((p) => p.ativo || f.perfis.includes(p.id)).map((p) => <button type="button" key={p.id} className={`chip ${f.perfis.includes(p.id) ? 'on' : ''}`} onClick={() => toggle(p.id)}>{p.nome}</button>)}</div>
        </Field>
      </div>
      {!f.id && <p className="small mute">O usuário deverá trocar a senha no primeiro acesso.</p>}
    </Modal>
  );
}

export function UsuariosLista() {
  const { pode } = useAuth();
  const nav = useNavigate();
  const { data, loading, reload } = useApi('/usuarios');
  const { data: perfis } = useApi('/perfis');
  const { data: unidades } = useApi('/unidades');
  const [edit, setEdit] = useState(null);
  return (
    <Page titulo="Usuários" sub="Login individual e intransferível para cada profissional." acoes={pode('usuarios', 'criar') && <button className="btn primary" onClick={() => setEdit({})}>+ Novo usuário</button>}>
      <Card>
        {loading ? <Carregando /> : !data.length ? <Vazio /> : (
          <div className="tabela-wrap"><table>
            <thead><tr><th>Nome</th><th>E-mail</th><th>Registro</th><th>Perfis</th><th>Situação</th><th>Criado em</th></tr></thead>
            <tbody>{data.map((u) => (
              <tr key={u.id} className="click" onClick={() => nav(`/usuarios/${u.id}`)}>
                <td><strong>{u.nome}</strong>{u.mfa_tipo && <div className="mute small">2º fator: {u.mfa_tipo === 'app' ? 'aplicativo' : 'e-mail'}</div>}</td><td>{u.email}</td><td>{u.registro_profissional || '—'}</td>
                <td className="small">{u.perfis.map((p) => p.nome).join(', ') || <span className="mute">nenhum</span>}</td>
                <td>{u.ativo ? <Badge v="Ativo" tom="ok" /> : <Badge v="Inativo" tom="mute" />} {u.bloqueado_ate && <Badge v="Bloqueado" tom="err" />}</td>
                <td className="small">{fmtDataHora(u.criado_em)}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </Card>
      <AcessosTemporarios usuarios={data || []} />
      {edit && perfis && <UsuarioModal u={edit} perfis={perfis} unidades={unidades || []} onClose={(ok) => { setEdit(null); if (ok) reload(); }} />}
    </Page>
  );
}

function AcessosTemporarios({ usuarios }) {
  const { pode } = useAuth();
  const acao = useAcao();
  const { data, reload } = useApi('/acessos-temporarios');
  const [novo, setNovo] = useState(null);
  const salvar = async () => { if (await acao(() => api.post('/acessos-temporarios', novo), 'Acesso temporário concedido.')) { setNovo(null); reload(); } };
  return (
    <Card titulo="Acessos temporários a prontuários" acoes={pode('usuarios', 'editar') && <button className="btn sm" onClick={() => setNovo({})}>+ Conceder</button>}>
      <p className="small mute">Para cobertura de férias ou urgência: amplia temporariamente o escopo de acesso, com prazo e registro.</p>
      {!data?.length ? <Vazio>Nenhum acesso temporário.</Vazio> : (
        <table><thead><tr><th>Usuário</th><th>Prontuários de</th><th>Período</th><th>Motivo</th><th>Concedido por</th><th></th></tr></thead>
          <tbody>{data.map((a) => (
            <tr key={a.id} className={a.revogado_em ? 'riscado' : ''}><td>{a.usuario}</td><td>{a.profissional_alvo || 'Todos os profissionais'}</td><td className="small">{fmtDataHora(a.inicio)} → {fmtDataHora(a.fim)} {a.vigente ? <Badge v="Vigente" tom="ok" /> : null}</td>
              <td className="small">{a.motivo}</td><td className="small">{a.concedido_por_nome}</td>
              <td>{!a.revogado_em && a.vigente && pode('usuarios', 'editar') ? <button className="btn sm danger" onClick={() => acao(() => api.post(`/acessos-temporarios/${a.id}/revogar`), 'Revogado.').then(reload)}>Revogar</button> : null}</td></tr>))}</tbody></table>
      )}
      {novo && (
        <Modal titulo="Conceder acesso temporário" onClose={() => setNovo(null)} acoes={<><button className="btn" onClick={() => setNovo(null)}>Cancelar</button><button className="btn primary" onClick={salvar}>Conceder</button></>}>
          <div className="grid g2">
            <Field label="Usuário" span={2}><Select value={novo.usuario_id} onChange={(v) => setNovo({ ...novo, usuario_id: v })} options={usuarios.filter((u) => u.ativo)} /></Field>
            <Field label="Prontuários de" span={2}><Select value={novo.profissional_alvo_id} onChange={(v) => setNovo({ ...novo, profissional_alvo_id: v })} options={usuarios} vazio="Todos os profissionais" /></Field>
            <Field label="Início"><Input type="datetime-local" value={novo.inicio} onChange={(v) => setNovo({ ...novo, inicio: v })} /></Field>
            <Field label="Fim"><Input type="datetime-local" value={novo.fim} onChange={(v) => setNovo({ ...novo, fim: v })} /></Field>
            <Field label="Motivo" span={2}><Input value={novo.motivo} onChange={(v) => setNovo({ ...novo, motivo: v })} /></Field>
          </div>
        </Modal>
      )}
    </Card>
  );
}

export function UsuarioDetalhe() {
  const { id } = useParams();
  const { pode, user } = useAuth();
  const acao = useAcao();
  const dlg = useDialog();
  const { data: u, loading, error, reload } = useApi(`/usuarios/${id}`);
  const { data: perfis } = useApi('/perfis');
  const { data: unidades } = useApi('/unidades');
  const [edit, setEdit] = useState(false);
  if (loading) return <Page titulo="Usuário"><Carregando /></Page>;
  if (error) return <Page titulo="Usuário"><Erro msg={error} /></Page>;
  const redefinir = async () => {
    const s = await dlg.prompt('Redefinir senha', { label: 'Nova senha provisória', multiline: false, texto: 'O usuário deverá trocá-la no próximo acesso. Sessões ativas serão encerradas.' });
    if (s) { await acao(() => api.post(`/usuarios/${id}/redefinir-senha`, { senha: s }), 'Senha redefinida.'); reload(); }
  };
  const situacao = async () => {
    const motivo = u.ativo ? await dlg.prompt('Inativar usuário', { label: 'Motivo', texto: 'O acesso será bloqueado; o histórico dos registros criados é preservado.' }) : true;
    if (motivo) { await acao(() => api.post(`/usuarios/${id}/situacao`, { ativo: !u.ativo, motivo }), 'Situação alterada.'); invalidarApoio(); reload(); }
  };
  return (
    <Page titulo={u.nome} sub={<>{u.email} · {u.ativo ? <Badge v="Ativo" tom="ok" /> : <Badge v="Inativo" tom="mute" />}</>}
      acoes={<>
        {pode('usuarios', 'editar') && <button className="btn" onClick={() => setEdit(true)}>Editar</button>}
        {pode('usuarios', 'editar') && <button className="btn" onClick={redefinir}>Redefinir senha</button>}
        {pode('usuarios', 'editar') && u.bloqueado_ate && <button className="btn" onClick={() => acao(() => api.post(`/usuarios/${id}/desbloquear`), 'Bloqueio liberado.').then(reload)}>Liberar bloqueio</button>}
        {pode('usuarios', 'editar') && u.mfa_tipo && <button className="btn" onClick={() => acao(() => api.post(`/usuarios/${id}/mfa-reset`), '2º fator removido.').then(reload)}>Remover 2º fator</button>}
        {pode('usuarios', 'excluir') && u.id !== user.id && <button className={`btn ${u.ativo ? 'danger' : ''}`} onClick={situacao}>{u.ativo ? 'Inativar' : 'Reativar'}</button>}
      </>}>
      {u.bloqueado_ate && <div className="alerta err">Login bloqueado temporariamente até {fmtDataHora(u.bloqueado_ate)} ({u.tentativas_falhas} tentativas).</div>}
      <Card titulo="Cadastro">
        <div className="grid">
          <Field label="Usuário"><div>{u.login || '—'}</div></Field>
          <Field label="Telefone"><div>{u.telefone || '—'}</div></Field>
          <Field label="Registro profissional"><div>{u.registro_profissional || '—'}</div></Field>
          <Field label="Criado em"><div>{fmtDataHora(u.criado_em)}</div></Field>
          <Field label="Perfis" span={2}><div>{u.perfis.map((p) => p.nome).join(', ') || '—'}</div></Field>
          <Field label="2º fator"><div>{{ app: 'Aplicativo', email: 'E-mail' }[u.mfa_tipo] || 'Desativado'}</div></Field>
          {u.inativado_em && <Field label="Inativado em"><div>{fmtDataHora(u.inativado_em)}</div></Field>}
        </div>
      </Card>
      <Card titulo="Sessões recentes">
        {!u.sessoes.length ? <Vazio /> : <table><thead><tr><th>Início</th><th>Último uso</th><th>IP</th><th>Encerramento</th></tr></thead>
          <tbody>{u.sessoes.map((s, i) => <tr key={i}><td className="small">{fmtDataHora(s.criado_em)}</td><td className="small">{fmtDataHora(s.ultimo_uso)}</td><td className="small">{s.ip}</td><td className="small">{s.encerrada_em ? `${fmtDataHora(s.encerrada_em)} (${s.motivo_encerramento})` : <Badge v="Ativa" tom="ok" />}</td></tr>)}</tbody></table>}
      </Card>
      <Card titulo="Histórico de alterações e acessos">
        {!u.historico.length ? <Vazio /> : <div className="tabela-wrap"><table><thead><tr><th>Data</th><th>Por</th><th>Ação</th><th>Detalhes</th></tr></thead>
          <tbody>{u.historico.map((h) => <tr key={h.id}><td className="small">{fmtDataHora(h.data_hora)}</td><td className="small">{h.usuario_nome}</td><td><Badge v={h.acao} /></td><td className="small">{h.detalhes} {h.campos && <code style={{ fontSize: 11 }}>{h.campos}</code>}</td></tr>)}</tbody></table></div>}
      </Card>
      {edit && perfis && <UsuarioModal u={u} perfis={perfis} unidades={unidades || []} onClose={(ok) => { setEdit(false); if (ok) reload(); }} />}
    </Page>
  );
}



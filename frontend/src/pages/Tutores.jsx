import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useAuth } from '../auth';
import { Badge, Card, Carregando, Check, Erro, Field, fmtData, Input, Page, rotuloTipo, Select, TextArea, useAcao, useApi, useApoio, useForm, Vazio } from '../components/ui';

export function TutoresLista() {
  const { pode } = useAuth();
  const [q, setQ] = useState('');
  const [busca, setBusca] = useState('');
  useEffect(() => { const t = setTimeout(() => setBusca(q), 300); return () => clearTimeout(t); }, [q]);
  const { data, loading, error } = useApi('/tutores' + qs({ q: busca }));
  const nav = useNavigate();
  return (
    <Page titulo="Responsáveis" acoes={pode('cadastro', 'criar') && <Link className="btn primary" to="/tutores/novo">+ Novo responsável</Link>}>
      <Card>
        <div className="filtros"><Field label="Buscar"><input placeholder="Nome, CPF, telefone, e-mail ou nome do animal" value={q} onChange={(e) => setQ(e.target.value)} /></Field></div>
        {error && <Erro msg={error} />}
        {loading ? <Carregando /> : !data?.length ? <Vazio /> : (
          <div className="tabela-wrap"><table>
            <thead><tr><th>Nome</th><th>CPF</th><th>Telefone</th><th>Animais</th></tr></thead>
            <tbody>{data.map((t) => (
              <tr key={t.id} className="click" onClick={() => nav(`/tutores/${t.id}`)}>
                <td><strong>{t.nome}</strong></td><td>{t.cpf || (t.cpf_nao_informado ? <span className="mute">não informado</span> : '—')}</td>
                <td>{t.telefone || '—'}</td><td>{t.animais || '—'}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </Card>
    </Page>
  );
}

const vazioTutor = { nome: '', telefones: [{ numero: '', tipo: 'Celular', recado: false }] };
const fmtCPF = (c) => (c && /^\d{11}$/.test(c) ? c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : c);

export function TutorForm() {
  const { id } = useParams();
  const nav = useNavigate();
  const acao = useAcao();
  const apoio = useApoio();
  const [f, set, setF] = useForm(vazioTutor);
  const [avisos, setAvisos] = useState({});

  useEffect(() => {
    if (id) api.get(`/tutores/${id}`).then((t) => setF({ ...t, telefones: t.telefones?.length ? t.telefones : vazioTutor.telefones }));
  }, [id, setF]);

  // Validações neutras: avisam sem bloquear; o campo pode ser marcado como não informado
  useEffect(() => {
    const a = {};
    const cpf = (f.cpf || '').replace(/\D/g, '');
    if (f.cpf && f.cpf !== '•••' && cpf.length !== 11) a.cpf = 'O CPF deve conter 11 dígitos.';
    if (f.email && f.email !== '•••' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) a.email = 'Verifique o formato do e-mail.';
    setAvisos(a);
  }, [f.cpf, f.email]);

  const setTel = (i, k, v) => set('telefones', f.telefones.map((t, j) => (j === i ? { ...t, [k]: v } : t)));

  const salvar = async (e) => {
    e.preventDefault();
    const r = await acao(() => (id ? api.put(`/tutores/${id}`, f) : api.post('/tutores', f)), 'Responsável salvo.');
    if (r) nav(`/tutores/${id || r.id}`);
  };

  const masc = f._mascarado;
  return (
    <Page titulo={id ? 'Editar responsável' : 'Novo responsável'}>
      <form onSubmit={salvar}>
        {masc && <div className="alerta warn">Seu perfil não tem acesso aos dados sensíveis (CPF, endereço, contato). Esses campos não serão alterados.</div>}
        <Card titulo="Identificação">
          <div className="grid">
            <Field label="Nome completo" span={2}><Input value={f.nome} onChange={set('nome')} required /></Field>
            <Field label="CPF" hint={avisos.cpf}>
              <Input value={fmtCPF(f.cpf)} onChange={set('cpf')} disabled={f.cpf_nao_informado || masc} inputMode="numeric" placeholder="000.000.000-00" />
              <Check label="Não informado" checked={f.cpf_nao_informado} onChange={(v) => set({ cpf_nao_informado: v, cpf: v ? '' : f.cpf })} disabled={masc} />
            </Field>
            <Field label="Data de nascimento" opcional><Input type="date" value={f.data_nascimento} onChange={set('data_nascimento')} /></Field>
            <Field label="E-mail" span={2} hint={avisos.email}>
              <Input type="email" value={f.email} onChange={set('email')} disabled={f.email_nao_informado || masc} />
              <Check label="Não informado" checked={f.email_nao_informado} onChange={(v) => set({ email_nao_informado: v, email: v ? '' : f.email })} disabled={masc} />
            </Field>
          </div>
        </Card>
        {!masc && (
          <Card titulo="Telefones" acoes={<button type="button" className="btn sm" onClick={() => set('telefones', [...f.telefones, { numero: '', tipo: 'Celular' }])}>+ Telefone</button>}>
            <div className="lista-itens">
              {f.telefones.map((t, i) => (
                <div className="item-linha" key={i}>
                  <Field label="Número"><Input value={t.numero} onChange={(v) => setTel(i, 'numero', v)} inputMode="tel" placeholder="(00) 00000-0000" /></Field>
                  <Field label="Tipo"><Select value={t.tipo} onChange={(v) => setTel(i, 'tipo', v)} options={apoio.lista('tipo_telefone')} /></Field>
                  <Field label="Recado"><Check label="Aceita recado" checked={t.recado} onChange={(v) => setTel(i, 'recado', v)} /></Field>
                  {t.recado ? <Field label="Falar com" opcional><Input value={t.contato_recado} onChange={(v) => setTel(i, 'contato_recado', v)} /></Field> : <span />}
                  <button type="button" className="btn sm danger" onClick={() => set('telefones', f.telefones.filter((_, j) => j !== i))}>Remover</button>
                </div>
              ))}
            </div>
          </Card>
        )}
        {!masc && (
          <Card titulo="Endereço">
            <div className="grid">
              <Field label="CEP"><Input value={f.cep} onChange={set('cep')} inputMode="numeric" /></Field>
              <Field label="Logradouro" span={2}><Input value={f.logradouro} onChange={set('logradouro')} /></Field>
              <Field label="Número"><Input value={f.numero} onChange={set('numero')} /></Field>
              <Field label="Complemento" opcional><Input value={f.complemento} onChange={set('complemento')} /></Field>
              <Field label="Bairro"><Input value={f.bairro} onChange={set('bairro')} /></Field>
              <Field label="Cidade"><Input value={f.cidade} onChange={set('cidade')} /></Field>
              <Field label="UF"><Input value={f.uf} onChange={set('uf')} maxLength={2} /></Field>
            </div>
          </Card>
        )}
        <Card titulo="Segundo contato / acompanhante autorizado (opcional)">
          <div className="grid g3">
            <Field label="Nome" opcional><Input value={f.contato2_nome} onChange={set('contato2_nome')} /></Field>
            <Field label="Telefone" opcional><Input value={f.contato2_telefone} onChange={set('contato2_telefone')} disabled={masc} /></Field>
            <Field label="Relação" opcional><Input value={f.contato2_relacao} onChange={set('contato2_relacao')} /></Field>
            <Field label="Observações" opcional span={3}><TextArea value={f.observacoes} onChange={set('observacoes')} /></Field>
          </div>
        </Card>
        <div className="acoes"><button className="btn primary">Salvar</button><button type="button" className="btn" onClick={() => nav(-1)}>Cancelar</button></div>
      </form>
    </Page>
  );
}

export function TutorDetalhe() {
  const { id } = useParams();
  const { pode } = useAuth();
  const nav = useNavigate();
  const { data: t, loading, error } = useApi(`/tutores/${id}`);
  if (loading) return <Page titulo="Responsável"><Carregando /></Page>;
  if (error) return <Page titulo="Responsável"><Erro msg={error} /></Page>;
  const end = [t.logradouro, t.numero, t.complemento, t.bairro, t.cidade, t.uf].filter(Boolean).join(', ');
  return (
    <Page titulo={t.nome} sub="Responsável"
      acoes={<>
        {pode('cadastro', 'editar') && <Link className="btn" to={`/tutores/${id}/editar`}>Editar</Link>}
        {pode('cadastro', 'criar') && <Link className="btn primary" to={`/animais/novo?tutor=${id}`}>+ Animal</Link>}
      </>}>
      <Card titulo="Dados">
        <div className="grid">
          <Field label="CPF"><div>{fmtCPF(t.cpf) || (t.cpf_nao_informado ? 'Não informado' : '—')}</div></Field>
          <Field label="E-mail"><div>{t.email || (t.email_nao_informado ? 'Não informado' : '—')}</div></Field>
          <Field label="Nascimento"><div>{fmtData(t.data_nascimento)}</div></Field>
          <Field label="Telefones"><div>{t.telefones.map((f, i) => <div key={i}>{f.numero} <span className="mute small">{f.tipo}{f.recado ? ` · recado${f.contato_recado ? ': ' + f.contato_recado : ''}` : ''}</span></div>)}</div></Field>
          <Field label="Endereço" span={2}><div>{end || '—'}{t.cep ? ` · CEP ${t.cep}` : ''}</div></Field>
          {t.contato2_nome && <Field label="Segundo contato" span={2}><div>{t.contato2_nome} {t.contato2_relacao && `(${t.contato2_relacao})`} {t.contato2_telefone}</div></Field>}
          {t.observacoes && <Field label="Observações" span={4}><div>{t.observacoes}</div></Field>}
        </div>
      </Card>
      <Card titulo="Animais">
        {!t.animais.length ? <Vazio>Nenhum animal cadastrado.</Vazio> : (
          <table><thead><tr><th>Nome</th><th>Espécie / raça</th><th>Sexo</th><th></th></tr></thead>
            <tbody>{t.animais.map((a) => (
              <tr key={a.id} className="click" onClick={() => nav(`/animais/${a.id}`)}>
                <td><strong>{a.nome}</strong> {!a.ativo && <Badge v="inativo" tom="mute" />}</td><td>{[a.especie, a.raca].filter(Boolean).join(' · ') || '—'}</td>
                <td>{{ macho: 'Macho', femea: 'Fêmea' }[a.sexo] || '—'}</td>
                <td>{pode('clinico', 'criar') && a.ativo ? <Link className="btn sm" onClick={(e) => e.stopPropagation()} to={`/atendimentos/novo?animal=${a.id}`}>Atender</Link> : null}</td>
              </tr>))}</tbody></table>
        )}
      </Card>
      {t.atendimentos && (
        <Card titulo="Atendimentos">
          {!t.atendimentos.length ? <Vazio /> : (
            <table><thead><tr><th>Nº</th><th>Data</th><th>Animal</th><th>Tipo</th><th>Profissional</th><th>Status</th></tr></thead>
              <tbody>{t.atendimentos.map((a) => (
                <tr key={a.id} className="click" onClick={() => nav(`/atendimentos/${a.id}`)}>
                  <td>{a.numero}</td><td>{fmtData(a.data)}</td><td>{a.animal}</td><td>{rotuloTipo(a.tipo)}</td><td>{a.veterinario}</td><td><Badge v={a.status} /></td>
                </tr>))}</tbody></table>
          )}
        </Card>
      )}
    </Page>
  );
}

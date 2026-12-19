import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { useAuth } from '../auth';
import { Busca } from '../components/extras';
import { Badge, Card, Carregando, Check, Erro, Field, fmtData, fmtDataHora, idade, Input, Page, rotuloTipo, Select, Tabs, TextArea, useAcao, useApi, useApoio, useForm, Vazio } from '../components/ui';

const SEXO = [{ value: 'macho', label: 'Macho' }, { value: 'femea', label: 'Fêmea' }, { value: 'nao_informado', label: 'Não informado' }];
const CASTRADO = [{ value: 'sim', label: 'Castrado' }, { value: 'nao', label: 'Não castrado' }, { value: 'nao_informado', label: 'Não informado' }];

export function AnimaisLista() {
  const { pode } = useAuth();
  const [q, setQ] = useState('');
  const [busca, setBusca] = useState('');
  useEffect(() => { const t = setTimeout(() => setBusca(q), 300); return () => clearTimeout(t); }, [q]);
  const { data, loading } = useApi('/animais' + qs({ q: busca }));
  const nav = useNavigate();
  return (
    <Page titulo="Animais" acoes={pode('cadastro', 'criar') && <Link className="btn primary" to="/animais/novo">+ Novo animal</Link>}>
      <Card>
        <div className="filtros"><Field label="Buscar"><input placeholder="Nome do animal, responsável ou identificação" value={q} onChange={(e) => setQ(e.target.value)} /></Field></div>
        {loading ? <Carregando /> : !data?.length ? <Vazio /> : (
          <div className="tabela-wrap"><table>
            <thead><tr><th>Nome</th><th>Espécie / raça</th><th>Idade</th><th>Responsável</th></tr></thead>
            <tbody>{data.map((a) => (
              <tr key={a.id} className="click" onClick={() => nav(`/animais/${a.id}`)}>
                <td><strong>{a.nome}</strong></td><td>{[a.especie, a.raca].filter(Boolean).join(' · ') || '—'}</td>
                <td>{idade(a.data_nascimento) || a.idade_informada || '—'}</td><td>{a.tutor}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </Card>
    </Page>
  );
}

export function AnimalForm() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const acao = useAcao();
  const apoio = useApoio();
  const [f, set, setF] = useForm({ castrado: 'nao_informado', sexo: '', tutor_id: sp.get('tutor') || '' });
  const [tutor, setTutor] = useState(null);

  useEffect(() => {
    if (id) api.get(`/animais/${id}`).then((a) => { setF(a); setTutor({ id: a.tutor_id, nome: a.tutor }); });
    else if (sp.get('tutor')) api.get(`/tutores/${sp.get('tutor')}`).then(setTutor);
  }, [id, sp, setF]);

  const salvar = async (e) => {
    e.preventDefault();
    const r = await acao(() => (id ? api.put(`/animais/${id}`, f) : api.post('/animais', f)), 'Animal salvo.');
    if (r) nav(`/animais/${id || r.id}`);
  };

  return (
    <Page titulo={id ? 'Editar animal' : 'Novo animal'}>
      <form onSubmit={salvar}>
        <Card titulo="Responsável">
          {tutor ? (
            <div className="acoes"><strong>{tutor.nome}</strong><button type="button" className="btn sm" onClick={() => { setTutor(null); set('tutor_id', ''); }}>Trocar</button></div>
          ) : (
            <div className="grid g2">
              <Field label="Buscar responsável"><Busca url="/tutores" placeholder="Nome, CPF ou telefone" render={(t) => <>{t.nome} <span className="mute small">{t.telefone}</span></>} onSelect={(t) => { setTutor(t); set('tutor_id', t.id); }} /></Field>
              <Field label=" "><Link className="btn" to="/tutores/novo">+ Cadastrar responsável</Link></Field>
            </div>
          )}
        </Card>
        <Card titulo="Identificação do animal">
          <div className="grid">
            <Field label="Nome"><Input value={f.nome} onChange={set('nome')} required /></Field>
            <Field label="Espécie"><Select value={f.especie} onChange={set('especie')} options={apoio.lista('especie')} /></Field>
            <Field label="Raça" opcional><Input value={f.raca} onChange={set('raca')} /></Field>
            <Field label="Sexo"><Select value={f.sexo} onChange={set('sexo')} options={SEXO} /></Field>
            <Field label="Data de nascimento" opcional hint={f.data_nascimento ? `Idade (informativa): ${idade(f.data_nascimento) || '—'}` : null}><Input type="date" value={f.data_nascimento} onChange={set('data_nascimento')} /></Field>
            <Field label="Idade informada" opcional hint="Quando não houver data de nascimento"><Input value={f.idade_informada} onChange={set('idade_informada')} /></Field>
            <Field label="Cor / pelagem" opcional><Input value={f.cor} onChange={set('cor')} /></Field>
            <Field label="Porte" opcional><Select value={f.porte} onChange={set('porte')} options={apoio.lista('porte')} /></Field>
            <Field label="Peso (kg)" opcional><Input type="number" step="0.01" value={f.peso_atual} onChange={set('peso_atual')} /></Field>
            <Field label="Identificação" opcional><Select value={f.identificacao_tipo} onChange={set('identificacao_tipo')} options={['Microchip', 'Tatuagem', 'Outra']} vazio="Nenhuma" /></Field>
            <Field label="Nº da identificação" opcional><Input value={f.identificacao_numero} onChange={set('identificacao_numero')} disabled={!f.identificacao_tipo} /></Field>
            <Field label="Status reprodutivo"><Select value={f.castrado} onChange={set('castrado')} options={CASTRADO} vazio={false} /></Field>
          </div>
        </Card>
        <Card titulo="Prevenção e temperamento">
          <div className="grid">
            <Field label="Última vacinação" opcional><Input type="date" value={f.ultima_vacinacao_data} onChange={set('ultima_vacinacao_data')} /></Field>
            <Field label="Observação (vacinação)" opcional><Input value={f.ultima_vacinacao_obs} onChange={set('ultima_vacinacao_obs')} /></Field>
            <Field label="Último antiparasitário" opcional><Input type="date" value={f.ultimo_antiparasitario_data} onChange={set('ultimo_antiparasitario_data')} /></Field>
            <Field label="Observação (antiparasitário)" opcional><Input value={f.ultimo_antiparasitario_obs} onChange={set('ultimo_antiparasitario_obs')} /></Field>
            <Field label="Temperamento" opcional><Select value={f.temperamento} onChange={set('temperamento')} options={apoio.lista('temperamento')} /></Field>
            <Field label="Observação (temperamento)" opcional span={3}><Input value={f.temperamento_obs} onChange={set('temperamento_obs')} /></Field>
            <Field label="Observações gerais" opcional span={4}><TextArea value={f.observacoes} onChange={set('observacoes')} /></Field>
            {id && <Field label="Situação"><Check label="Cadastro ativo" checked={f.ativo} onChange={set('ativo')} /></Field>}
          </div>
        </Card>
        <div className="acoes"><button className="btn primary" disabled={!f.tutor_id}>Salvar</button><button type="button" className="btn" onClick={() => nav(-1)}>Cancelar</button></div>
      </form>
    </Page>
  );
}

/** Ficha única do animal, com evolução ao longo dos atendimentos (item 2.3). */
export function AnimalFicha() {
  const { id } = useParams();
  const { pode } = useAuth();
  const nav = useNavigate();
  const [aba, setAba] = useState('atendimentos');
  const { data: a, loading, error } = useApi(`/animais/${id}`);

  const evolucao = useMemo(() => {
    const porNome = {};
    (a?.parametros || []).forEach((p) => (porNome[p.nome] ||= []).push(p));
    return porNome;
  }, [a]);

  if (loading) return <Page titulo="Animal"><Carregando /></Page>;
  if (error) return <Page titulo="Animal"><Erro msg={error} /></Page>;
  const info = [
    ['Espécie', a.especie], ['Raça', a.raca], ['Sexo', { macho: 'Macho', femea: 'Fêmea', nao_informado: 'Não informado' }[a.sexo]],
    ['Idade', idade(a.data_nascimento) || a.idade_informada], ['Nascimento', a.data_nascimento && fmtData(a.data_nascimento)],
    ['Cor', a.cor], ['Porte', a.porte], ['Peso (cadastro)', a.peso_atual && `${a.peso_atual} kg`],
    ['Identificação', a.identificacao_tipo && `${a.identificacao_tipo} ${a.identificacao_numero || ''}`],
    ['Status reprodutivo', { sim: 'Castrado', nao: 'Não castrado', nao_informado: 'Não informado' }[a.castrado]],
    ['Última vacinação', a.ultima_vacinacao_data && `${fmtData(a.ultima_vacinacao_data)} ${a.ultima_vacinacao_obs || ''}`],
    ['Último antiparasitário', a.ultimo_antiparasitario_data && `${fmtData(a.ultimo_antiparasitario_data)} ${a.ultimo_antiparasitario_obs || ''}`],
    ['Temperamento', a.temperamento && `${a.temperamento}${a.temperamento_obs ? ' — ' + a.temperamento_obs : ''}`],
  ];
  return (
    <Page titulo={a.nome} sub={<>Responsável: <Link to={`/tutores/${a.tutor_id}`}>{a.tutor}</Link> {!a.ativo && <Badge v="Inativo" tom="mute" />}</>}
      acoes={<>
        {pode('cadastro', 'editar') && <Link className="btn" to={`/animais/${id}/editar`}>Editar</Link>}
        {pode('clinico', 'criar') && a.ativo ? <Link className="btn primary" to={`/atendimentos/novo?animal=${id}`}>+ Novo atendimento</Link> : null}
      </>}>
      <Card titulo="Ficha do animal">
        <div className="grid">{info.map(([l, v]) => <Field key={l} label={l}><div>{v || '—'}</div></Field>)}</div>
        {a.observacoes && <p className="small" style={{ marginTop: 10 }}>{a.observacoes}</p>}
      </Card>
      {a.atendimentos && (<>
        <Tabs ativa={aba} onChange={setAba} abas={[['atendimentos', `Atendimentos (${a.atendimentos.length})`], ['evolucao', 'Peso e parâmetros'], ['exames', `Exames (${a.exames.length})`], ['anexos', `Anexos (${a.anexos.length})`]]} />
        {aba === 'atendimentos' && (
          <Card>{!a.atendimentos.length ? <Vazio /> : (
            <div className="tabela-wrap"><table><thead><tr><th>Nº</th><th>Data</th><th>Tipo</th><th>Queixa</th><th>Diagnóstico</th><th>Profissional</th><th>Status</th></tr></thead>
              <tbody>{a.atendimentos.map((x) => (
                <tr key={x.id} className="click" onClick={() => nav(`/atendimentos/${x.id}`)}>
                  <td>{x.numero}</td><td>{fmtData(x.data)}</td><td>{rotuloTipo(x.tipo)}</td><td>{x.queixa || '—'}</td><td>{x.diagnostico || '—'}</td><td>{x.veterinario}</td><td><Badge v={x.status} /></td>
                </tr>))}</tbody></table></div>
          )}</Card>
        )}
        {aba === 'evolucao' && (
          <Card titulo="Evolução (somente histórico, sem interpretação automática)">
            {!Object.keys(evolucao).length ? <Vazio>Nenhum parâmetro registrado.</Vazio> : (
              <div className="grid g2">{Object.entries(evolucao).map(([nome, vals]) => (
                <div key={nome}><h3 style={{ fontSize: 15, marginBottom: 6 }}>{nome}</h3>
                  <table><tbody>{vals.map((v, i) => <tr key={i}><td>{fmtData(v.data)}</td><td className="num"><strong>{v.valor}</strong> {v.unidade}</td><td className="mute small">{v.numero}</td></tr>)}</tbody></table>
                </div>))}</div>
            )}
          </Card>
        )}
        {aba === 'exames' && (
          <Card>{!a.exames.length ? <Vazio /> : (
            <table><thead><tr><th>Tipo</th><th>Solicitação</th><th>Status</th><th>Resultado / conclusão</th></tr></thead>
              <tbody>{a.exames.map((e) => (
                <tr key={e.id} className={e.atendimento_id ? 'click' : ''} onClick={() => e.atendimento_id && nav(`/atendimentos/${e.atendimento_id}#exames`)}>
                  <td>{e.tipo}<div className="mute small">{e.laboratorio}</div></td><td>{fmtData(e.data_solicitacao)}<div className="mute small">{e.solicitante}</div></td>
                  <td><Badge v={e.status} /></td><td className="small">{e.resultado_texto}{e.conclusao && <div><strong>Conclusão:</strong> {e.conclusao}</div>}</td>
                </tr>))}</tbody></table>
          )}</Card>
        )}
        {aba === 'anexos' && (
          <Card>{!a.anexos.length ? <Vazio /> : (
            <table><thead><tr><th>Arquivo</th><th>Descrição</th><th>Enviado</th></tr></thead>
              <tbody>{a.anexos.map((x) => (
                <tr key={x.id}><td><a href={`/api/anexos/${x.id}/arquivo`} target="_blank" rel="noreferrer">{x.nome_original}</a></td><td>{x.descricao || '—'}</td><td className="small">{fmtDataHora(x.enviado_em)} · {x.enviado_por_nome}</td></tr>))}</tbody></table>
          )}</Card>
        )}
      </>)}
    </Page>
  );
}

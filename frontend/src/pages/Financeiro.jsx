import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, baixar, qs } from '../api';
import { useAuth } from '../auth';
import { Busca } from '../components/extras';
import {
  Badge, Card, Carregando, Check, Erro, Field, fmtData, fmtDataHora, fmtMoeda, hojeISO, Input, Modal, Page, ResumoFinanceiro, rotuloTipo,
  Select, Tabs, TextArea, useAcao, useApi, useApoio, useDialog, useForm, Vazio,
} from '../components/ui';

const SITUACOES = [['faturado', 'Faturado'], ['recebido', 'Com recebimento'], ['pendente', 'Pendente'], ['baixado', 'Baixado'], ['cancelado', 'Cancelado']].map(([value, label]) => ({ value, label }));
const inicioMes = () => hojeISO().slice(0, 8) + '01';

function Filtros({ f, set, apoio, extra = true }) {
  return (
    <div className="filtros">
      <Field label="De"><Input type="date" value={f.de} onChange={set('de')} /></Field>
      <Field label="Até"><Input type="date" value={f.ate} onChange={set('ate')} /></Field>
      <Field label="Profissional"><Select value={f.profissional_id} onChange={set('profissional_id')} options={apoio.profissionais || []} vazio="Todos" /></Field>
      {extra && <>
        <Field label="Tipo de atendimento"><Select value={f.tipo_atendimento} onChange={set('tipo_atendimento')} options={apoio.listaCod('tipo_atendimento')} vazio="Todos" /></Field>
        <Field label="Particular / convênio"><Select value={f.forma} onChange={set('forma')} options={[{ value: 'particular', label: 'Particular' }, { value: 'convenio', label: 'Convênio' }]} vazio="Todos" /></Field>
        <Field label="Forma de pagamento"><Select value={f.forma_pagamento_id} onChange={set('forma_pagamento_id')} options={apoio.formas || []} vazio="Todas" /></Field>
        <Field label="Situação"><Select value={f.situacao} onChange={set('situacao')} options={SITUACOES} vazio="Todas" /></Field>
        <Field label="Responsável / animal / nº"><Input value={f.q} onChange={set('q')} /></Field>
      </>}
    </div>
  );
}

export default function Financeiro() {
  const { pode } = useAuth();
  const [aba, setAba] = useState('lancamentos');
  const abas = [['lancamentos', 'Lançamentos'], pode('relatorios') && ['relatorios', 'Relatórios'], ['catalogo', 'Catálogo de serviços e produtos'], ['comissoes', 'Comissões e repasses']].filter(Boolean);
  return (
    <Page titulo="Financeiro" acoes={pode('financeiro', 'criar') && <Link className="btn primary" to="/financeiro/novo">+ Lançamento avulso</Link>}>
      <Tabs abas={abas} ativa={aba} onChange={setAba} />
      {aba === 'lancamentos' && <Lancamentos />}
      {aba === 'relatorios' && <Relatorios />}
      {aba === 'catalogo' && <Catalogo />}
      {aba === 'comissoes' && <Comissoes />}
    </Page>
  );
}

function Lancamentos() {
  const apoio = useApoio();
  const nav = useNavigate();
  const [f, set] = useForm({ de: inicioMes(), ate: hojeISO() });
  const [filtro, setFiltro] = useState(f);
  useEffect(() => { const t = setTimeout(() => setFiltro(f), 300); return () => clearTimeout(t); }, [f]);
  const { data, loading, error } = useApi('/financeiro/lancamentos' + qs(filtro));
  return (<>
    <Card><Filtros f={f} set={set} apoio={apoio} /></Card>
    {error && <Erro msg={error} />}
    {data && <ResumoFinanceiro r={data.resumo} />}
    <Card>
      {loading ? <Carregando /> : !data?.rows.length ? <Vazio /> : (
        <div className="tabela-wrap"><table>
          <thead><tr><th>Nº</th><th>Data</th><th>Responsável / animal</th><th>Profissional</th><th>Tipo</th><th className="num">Faturado</th><th className="num">Recebido</th><th className="num">Pendente</th><th>Situação</th></tr></thead>
          <tbody>{data.rows.map((l) => (
            <tr key={l.id} className={`click ${l.status === 'cancelado' ? 'riscado' : ''}`} onClick={() => nav(`/financeiro/${l.id}`)}>
              <td className="small">{l.numero}</td><td>{fmtData(l.data)}</td><td>{l.tutor || '—'}<div className="mute small">{l.animal}</div></td>
              <td>{l.profissional || '—'}</td><td className="small">{rotuloTipo(l.tipo_atendimento)}<div className="mute">{l.forma === 'convenio' ? `Convênio ${l.convenio || ''}` : 'Particular'}</div></td>
              <td className="num">{fmtMoeda(l.status === 'cancelado' ? l.total : l.faturado)}</td><td className="num">{fmtMoeda(l.recebido)}</td><td className="num">{fmtMoeda(l.pendente)}</td>
              <td><Badge v={l.status} /></td>
            </tr>))}</tbody>
        </table></div>
      )}
    </Card>
  </>);
}

function Relatorios() {
  const apoio = useApoio();
  const acao = useAcao();
  const { pode } = useAuth();
  const [tipo, setTipo] = useState('profissional');
  const [f, set] = useForm({ de: inicioMes(), ate: hojeISO() });
  const url = `/financeiro/relatorios/${tipo}` + qs(f);
  const { data, loading, error } = useApi(url);
  const exportar = () => acao(() => baixar(url + (url.includes('?') ? '&' : '?') + 'formato=csv', `${tipo}-${f.de || ''}-${f.ate || ''}.csv`), 'Exportação gerada (registrada em auditoria).');
  return (<>
    <Card titulo="Relatório" acoes={(pode('relatorios', 'exportar') || pode('financeiro', 'exportar')) && <button className="btn" onClick={exportar}>Exportar planilha (CSV)</button>}>
      <div className="filtros">
        <Field label="Relatório"><Select value={tipo} onChange={setTipo} vazio={false} options={[
          { value: 'profissional', label: 'Faturamento por profissional' }, { value: 'recebimentos', label: 'Recebimentos por forma de pagamento' },
          { value: 'pendencias', label: 'Pendências' }, { value: 'lancamentos', label: 'Lançamentos detalhados' }]} /></Field>
      </div>
      <Filtros f={f} set={set} apoio={apoio} extra={tipo === 'lancamentos'} />
    </Card>
    {error && <Erro msg={error} />}
    {loading ? <Carregando /> : data && (<>
      {tipo === 'profissional' && (data.length ? data.map((p) => (
        <Card key={p.profissional_id} titulo={`${p.profissional} — ${p.atendimentos} atendimento(s), ${p.qtd_lancamentos} lançamento(s)`}>
          <ResumoFinanceiro r={p} />
          <table><thead><tr><th>Item</th><th>Tipo</th><th className="num">Qtd.</th><th className="num">Total faturado</th></tr></thead>
            <tbody>{p.itens.map((i, k) => <tr key={k}><td>{i.descricao}</td><td>{i.tipo === 'servico' ? 'Serviço' : 'Produto'}</td><td className="num">{i.quantidade}</td><td className="num">{fmtMoeda(i.total)}</td></tr>)}</tbody></table>
        </Card>)) : <Card><Vazio /></Card>)}
      {tipo === 'recebimentos' && (<>
        <div className="kpis">{Object.entries(data.por_forma).map(([k, v]) => <div key={k} className="kpi ok"><span>{k}</span><strong>{fmtMoeda(v)}</strong></div>)}<div className="kpi ok"><span>Total recebido</span><strong>{fmtMoeda(data.total)}</strong></div></div>
        <Card>{!data.rows.length ? <Vazio /> : <div className="tabela-wrap"><table><thead><tr><th>Data</th><th>Lançamento</th><th>Responsável</th><th>Forma</th><th>Registrado por</th><th className="num">Valor</th></tr></thead>
          <tbody>{data.rows.map((r) => <tr key={r.id}><td>{fmtData(r.data)}</td><td>{r.numero}</td><td>{r.tutor}<div className="mute small">{r.animal}</div></td><td>{r.forma}</td><td>{r.registrado_por}</td><td className="num">{fmtMoeda(r.valor)}</td></tr>)}</tbody></table></div>}</Card>
      </>)}
      {tipo === 'pendencias' && (<>
        <div className="kpis"><div className="kpi warn"><span>Total pendente</span><strong>{fmtMoeda(data.total)}</strong><small>{data.rows.length} lançamento(s)</small></div></div>
        <Card titulo="Por responsável"><table><tbody>{Object.entries(data.por_tutor).map(([k, v]) => <tr key={k}><td>{k}</td><td className="num">{fmtMoeda(v)}</td></tr>)}</tbody></table></Card>
        <Card titulo="Detalhamento"><div className="tabela-wrap"><table><thead><tr><th>Nº</th><th>Data</th><th>Responsável</th><th className="num">Faturado</th><th className="num">Recebido</th><th className="num">Pendente</th></tr></thead>
          <tbody>{data.rows.map((l) => <tr key={l.id}><td><Link to={`/financeiro/${l.id}`}>{l.numero}</Link></td><td>{fmtData(l.data)}</td><td>{l.tutor}<div className="mute small">{l.animal}</div></td><td className="num">{fmtMoeda(l.faturado)}</td><td className="num">{fmtMoeda(l.recebido)}</td><td className="num">{fmtMoeda(l.pendente)}</td></tr>)}</tbody></table></div></Card>
      </>)}
      {tipo === 'lancamentos' && (<>
        <ResumoFinanceiro r={data.resumo} />
        <Card><div className="tabela-wrap"><table><thead><tr><th>Nº</th><th>Data</th><th>Responsável</th><th>Profissional</th><th>Situação</th><th className="num">Faturado</th><th className="num">Recebido</th><th className="num">Pendente</th></tr></thead>
          <tbody>{data.rows.map((l) => <tr key={l.id}><td><Link to={`/financeiro/${l.id}`}>{l.numero}</Link></td><td>{fmtData(l.data)}</td><td>{l.tutor}</td><td>{l.profissional}</td><td><Badge v={l.status} /></td><td className="num">{fmtMoeda(l.faturado)}</td><td className="num">{fmtMoeda(l.recebido)}</td><td className="num">{fmtMoeda(l.pendente)}</td></tr>)}</tbody></table></div></Card>
      </>)}
    </>)}
  </>);
}

function Catalogo() {
  const { pode } = useAuth();
  const acao = useAcao();
  const { data, loading, reload } = useApi('/financeiro/catalogo');
  const [edit, setEdit] = useState(null);
  const salvar = async () => {
    if (await acao(() => (edit.id ? api.put(`/financeiro/catalogo/${edit.id}`, edit) : api.post('/financeiro/catalogo', edit)), 'Item salvo.')) { setEdit(null); reload(); }
  };
  return (
    <Card titulo="Catálogo" acoes={pode('financeiro', 'criar') && <button className="btn" onClick={() => setEdit({ tipo: 'servico', ativo: 1 })}>+ Item</button>}>
      <p className="small mute">Valores cadastrados pela clínica. No lançamento, o valor do catálogo pode ser alterado; a alteração fica registrada.</p>
      {loading ? <Carregando /> : !data.length ? <Vazio>Nenhum item cadastrado.</Vazio> : (
        <table><thead><tr><th>Tipo</th><th>Nome</th><th>Código</th><th className="num">Valor de tabela</th><th>Situação</th></tr></thead>
          <tbody>{data.map((c) => (
            <tr key={c.id} className={pode('financeiro', 'editar') ? 'click' : ''} onClick={() => pode('financeiro', 'editar') && setEdit(c)}>
              <td>{c.tipo === 'servico' ? 'Serviço' : 'Produto'}</td><td>{c.nome}{c.produto_nome && <div className="mute small">Estoque: {c.produto_nome}</div>}</td><td>{c.codigo || '—'}</td><td className="num">{fmtMoeda(c.valor)}</td><td>{c.ativo ? 'Ativo' : <Badge v="Inativo" tom="mute" />}</td>
            </tr>))}</tbody></table>
      )}
      {edit && (
        <Modal titulo={edit.id ? 'Editar item' : 'Novo item'} onClose={() => setEdit(null)} acoes={<><button className="btn" onClick={() => setEdit(null)}>Cancelar</button><button className="btn primary" onClick={salvar}>Salvar</button></>}>
          <div className="grid g2">
            <Field label="Tipo"><Select value={edit.tipo} onChange={(v) => setEdit({ ...edit, tipo: v })} vazio={false} options={[{ value: 'servico', label: 'Serviço' }, { value: 'produto', label: 'Produto' }]} /></Field>
            <Field label="Código" opcional><Input value={edit.codigo} onChange={(v) => setEdit({ ...edit, codigo: v })} /></Field>
            <Field label="Nome" span={2}><Input value={edit.nome} onChange={(v) => setEdit({ ...edit, nome: v })} /></Field>
            <Field label="Valor de tabela (R$)" opcional><Input type="number" step="0.01" value={edit.valor} onChange={(v) => setEdit({ ...edit, valor: v })} /></Field>
            <Field label="Situação"><Check label="Ativo" checked={edit.ativo} onChange={(v) => setEdit({ ...edit, ativo: v })} /></Field>
          </div>
        </Modal>
      )}
    </Card>
  );
}

function Comissoes() {
  const { pode } = useAuth();
  const apoio = useApoio();
  const acao = useAcao();
  const { data, loading, reload } = useApi('/financeiro/comissoes');
  const [edit, setEdit] = useState(null);
  const [rep, setRep] = useState(null);
  if (loading) return <Carregando />;
  const salvar = async (url, obj, fechar) => { if (await acao(() => (obj.id ? api.put(`${url}/${obj.id}`, obj) : api.post(url, obj)), 'Salvo.')) { fechar(null); reload(); } };
  return (<>
    <div className="alerta warn"><strong>Decisão pendente da responsável.</strong> Este módulo apenas guarda a estrutura e os parâmetros das regras. Nenhum valor de comissão ou repasse é calculado ou gerado pelo sistema até que as regras sejam definidas e a funcionalidade de cálculo seja liberada.</div>
    <Card titulo="Regras de comissão por profissional" acoes={pode('comissoes', 'criar') && <button className="btn" onClick={() => setEdit({ ativo: 1 })}>+ Regra</button>}>
      {!data.regras.length ? <Vazio>Nenhuma regra cadastrada.</Vazio> : (
        <div className="tabela-wrap"><table><thead><tr><th>Profissional</th><th>Modalidade</th><th>Base</th><th>Aplicação</th><th>Reconhecimento</th><th>Vigência</th></tr></thead>
          <tbody>{data.regras.map((r) => (
            <tr key={r.id} className={pode('comissoes', 'editar') ? 'click' : ''} onClick={() => pode('comissoes', 'editar') && setEdit(r)}>
              <td>{r.profissional}</td><td>{r.modalidade ? `${r.modalidade}: ${r.valor ?? '—'}` : '—'}</td><td>{r.base || '—'}</td><td>{r.catalogo || r.catalogo_tipo || 'Todos'}</td><td>{r.momento || '—'}</td><td>{fmtData(r.vigencia_inicio)} – {fmtData(r.vigencia_fim)}</td>
            </tr>))}</tbody></table></div>
      )}
    </Card>
    {pode('comissoes') && <Card titulo="Repasses para terceiros / parceiros" acoes={pode('comissoes', 'criar') && <button className="btn" onClick={() => setRep({ ativo: 1 })}>+ Repasse</button>}>
      {!data.repasses.length ? <Vazio>Nenhum repasse cadastrado.</Vazio> : (
        <table><thead><tr><th>Parceiro</th><th>Modalidade</th><th>Base</th><th>Vigência</th></tr></thead>
          <tbody>{data.repasses.map((r) => <tr key={r.id} className="click" onClick={() => pode('comissoes', 'editar') && setRep(r)}><td>{r.parceiro}</td><td>{r.modalidade ? `${r.modalidade}: ${r.valor ?? '—'}` : '—'}</td><td>{r.base || '—'}</td><td>{fmtData(r.vigencia_inicio)} – {fmtData(r.vigencia_fim)}</td></tr>)}</tbody></table>
      )}
    </Card>}
    {edit && (
      <Modal titulo="Regra de comissão (somente parâmetros)" largo onClose={() => setEdit(null)} acoes={<><button className="btn" onClick={() => setEdit(null)}>Cancelar</button><button className="btn primary" onClick={() => salvar('/financeiro/comissoes', edit, setEdit)}>Salvar</button></>}>
        <div className="grid">
          <Field label="Profissional" span={2}><Select value={edit.profissional_id} onChange={(v) => setEdit({ ...edit, profissional_id: v })} options={apoio.profissionais || []} /></Field>
          <Field label="Modalidade"><Select value={edit.modalidade} onChange={(v) => setEdit({ ...edit, modalidade: v })} options={[{ value: 'percentual', label: 'Percentual' }, { value: 'valor', label: 'Valor fixo' }]} vazio="A definir" /></Field>
          <Field label="Percentual ou valor" opcional><Input type="number" step="0.01" value={edit.valor} onChange={(v) => setEdit({ ...edit, valor: v })} /></Field>
          <Field label="Aplicado sobre"><Select value={edit.base} onChange={(v) => setEdit({ ...edit, base: v })} options={[{ value: 'faturado', label: 'Faturado' }, { value: 'recebido', label: 'Recebido' }, { value: 'item', label: 'Item' }]} vazio="A definir" /></Field>
          <Field label="Tipo de item"><Select value={edit.catalogo_tipo} onChange={(v) => setEdit({ ...edit, catalogo_tipo: v })} options={[{ value: 'servico', label: 'Serviços' }, { value: 'produto', label: 'Produtos' }]} vazio="Todos" /></Field>
          <Field label="Momento do reconhecimento"><Select value={edit.momento} onChange={(v) => setEdit({ ...edit, momento: v })} options={[{ value: 'lancamento', label: 'No lançamento' }, { value: 'recebimento', label: 'No recebimento' }, { value: 'fechamento', label: 'No fechamento do período' }]} vazio="A definir" /></Field>
          <Field label="Vigência — início"><Input type="date" value={edit.vigencia_inicio} onChange={(v) => setEdit({ ...edit, vigencia_inicio: v })} /></Field>
          <Field label="Vigência — fim" opcional><Input type="date" value={edit.vigencia_fim} onChange={(v) => setEdit({ ...edit, vigencia_fim: v })} /></Field>
          <Field label="Tratamento de descontos" span={2}><TextArea rows={2} value={edit.tratamento_descontos} onChange={(v) => setEdit({ ...edit, tratamento_descontos: v })} /></Field>
          <Field label="Tratamento de cancelamentos e estornos" span={2}><TextArea rows={2} value={edit.tratamento_cancelamentos} onChange={(v) => setEdit({ ...edit, tratamento_cancelamentos: v })} /></Field>
          <Field label="Situação"><Check label="Ativa" checked={edit.ativo} onChange={(v) => setEdit({ ...edit, ativo: v })} /></Field>
        </div>
      </Modal>
    )}
    {rep && (
      <Modal titulo="Repasse (somente parâmetros)" onClose={() => setRep(null)} acoes={<><button className="btn" onClick={() => setRep(null)}>Cancelar</button><button className="btn primary" onClick={() => salvar('/financeiro/repasses', rep, setRep)}>Salvar</button></>}>
        <div className="grid g2">
          <Field label="Parceiro" span={2}><Input value={rep.parceiro} onChange={(v) => setRep({ ...rep, parceiro: v })} /></Field>
          <Field label="Modalidade"><Select value={rep.modalidade} onChange={(v) => setRep({ ...rep, modalidade: v })} options={[{ value: 'percentual', label: 'Percentual' }, { value: 'valor', label: 'Valor fixo' }]} vazio="A definir" /></Field>
          <Field label="Percentual ou valor" opcional><Input type="number" step="0.01" value={rep.valor} onChange={(v) => setRep({ ...rep, valor: v })} /></Field>
          <Field label="Base" opcional><Input value={rep.base} onChange={(v) => setRep({ ...rep, base: v })} /></Field>
          <Field label="Momento" opcional><Input value={rep.momento} onChange={(v) => setRep({ ...rep, momento: v })} /></Field>
          <Field label="Vigência — início"><Input type="date" value={rep.vigencia_inicio} onChange={(v) => setRep({ ...rep, vigencia_inicio: v })} /></Field>
          <Field label="Vigência — fim" opcional><Input type="date" value={rep.vigencia_fim} onChange={(v) => setRep({ ...rep, vigencia_fim: v })} /></Field>
          <Field label="Observações" span={2}><TextArea rows={2} value={rep.observacoes} onChange={(v) => setRep({ ...rep, observacoes: v })} /></Field>
        </div>
      </Modal>
    )}
  </>);
}

/* ======================= Formulário de lançamento ======================= */
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const desconto = (base, tipo, v) => (!tipo || !v ? 0 : Math.min(round2(tipo === 'percentual' ? base * (Number(v) / 100) : Number(v)), base));

export function LancamentoForm() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const acao = useAcao();
  const dlg = useDialog();
  const apoio = useApoio();
  const { user } = useAuth();
  const [vinculo, setVinculo] = useState(null);
  const [f, set, setF] = useForm({ data: hojeISO(), forma: 'particular', itens: [] });
  const [aut, setAut] = useState(null);
  const { data: catalogo } = useApi('/financeiro/catalogo?ativos=1');

  useEffect(() => {
    if (id) api.get(`/financeiro/lancamentos/${id}`).then((l) => { setF(l); setVinculo({ atendimento: l.atendimento_numero, animal: l.animal, tutor: l.tutor }); });
    else if (sp.get('atendimento')) api.get(`/atendimentos/${sp.get('atendimento')}`).then((a) => {
      set({ atendimento_id: a.id, forma: a.forma, convenio_id: a.convenio_id, profissional_id: a.veterinario_id });
      setVinculo({ atendimento: a.numero, animal: a.animal_nome, tutor: a.tutor_nome });
    });
  }, [id, sp, set, setF]);

  const calc = useMemo(() => {
    let bruto = 0;
    const itens = f.itens.map((i) => { const base = round2((Number(i.quantidade) || 0) * (Number(i.valor_unitario) || 0)); bruto += base; return round2(base - desconto(base, i.desconto_tipo, i.desconto_valor)); });
    const subtotal = round2(itens.reduce((s, v) => s + v, 0));
    const total = round2(subtotal - desconto(subtotal, f.desconto_tipo, f.desconto_valor));
    return { itens, subtotal, total, bruto, pct: bruto ? round2(((bruto - total) / bruto) * 100) : 0 };
  }, [f]);

  const setItem = (i, k, v) => set('itens', f.itens.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const addCatalogo = (cid) => {
    const c = catalogo.find((x) => String(x.id) === String(cid));
    if (c) set('itens', [...f.itens, { catalogo_id: c.id, tipo: c.tipo, descricao: c.nome, quantidade: 1, valor_unitario: c.valor ?? 0, valor_catalogo: c.valor }]);
  };

  const enviar = async (autorizador) => {
    const body = { ...f, autorizador };
    try {
      const r = id ? await api.put(`/financeiro/lancamentos/${id}`, body) : await api.post('/financeiro/lancamentos', body);
      dlg.toast('Lançamento salvo.');
      nav(`/financeiro/${id || r.id}`, { replace: true });
    } catch (e) {
      if (e.data?.requer_autorizacao) setAut({ msg: e.message, usuario: '', senha: '' });
      else dlg.toast(e.message, 'err');
    }
  };

  return (
    <Page titulo={id ? `Editar lançamento ${f.numero || ''}` : 'Novo lançamento'} sub="Valores informados pelo usuário ou vindos do catálogo da clínica.">
      <Card titulo="Vínculo">
        {vinculo ? <div>{vinculo.atendimento && <>Atendimento <strong>{vinculo.atendimento}</strong> · </>}{vinculo.animal} · {vinculo.tutor}</div> : (
          <div className="grid g2">
            <Field label="Animal" opcional hint="Lançamento avulso: vincule a um animal/responsável, se houver.">
              <Busca url="/animais" placeholder="Buscar animal" render={(a) => <>{a.nome} <span className="mute small">{a.tutor}</span></>} onSelect={(a) => { set({ animal_id: a.id, tutor_id: a.tutor_id }); setVinculo({ animal: a.nome, tutor: a.tutor }); }} />
            </Field>
          </div>
        )}
        <div className="grid" style={{ marginTop: 12 }}>
          <Field label="Data"><Input type="date" value={f.data} onChange={set('data')} /></Field>
          <Field label="Profissional"><Select value={f.profissional_id} onChange={set('profissional_id')} options={(apoio.profissionais || []).filter((p) => p.ativo)} /></Field>
          <Field label="Particular / convênio"><Select value={f.forma} onChange={set('forma')} vazio={false} options={[{ value: 'particular', label: 'Particular' }, { value: 'convenio', label: 'Convênio' }]} /></Field>
          {f.forma === 'convenio' && <Field label="Convênio"><Select value={f.convenio_id} onChange={set('convenio_id')} options={apoio.convenios || []} /></Field>}
        </div>
      </Card>
      <Card titulo="Itens" acoes={<>
        <Select value="" onChange={addCatalogo} options={(catalogo || []).map((c) => ({ value: c.id, label: `${c.nome} (${fmtMoeda(c.valor)})` }))} vazio="+ Do catálogo…" style={{ width: 240 }} />
        <button className="btn sm" onClick={() => set('itens', [...f.itens, { tipo: 'servico', descricao: '', quantidade: 1, valor_unitario: '' }])}>+ Item livre</button>
      </>}>
        {!f.itens.length ? <Vazio>Inclua serviços ou produtos.</Vazio> : <div className="lista-itens">{f.itens.map((it, i) => (
          <div key={i} className="item-linha">
            <Field label="Tipo"><Select value={it.tipo} onChange={(v) => setItem(i, 'tipo', v)} vazio={false} options={[{ value: 'servico', label: 'Serviço' }, { value: 'produto', label: 'Produto' }]} /></Field>
            <Field label="Descrição"><Input value={it.descricao} onChange={(v) => setItem(i, 'descricao', v)} /></Field>
            <Field label="Qtd."><Input type="number" step="any" value={it.quantidade} onChange={(v) => setItem(i, 'quantidade', v)} /></Field>
            <Field label="Valor unit." hint={it.valor_catalogo != null && Number(it.valor_catalogo) !== Number(it.valor_unitario) ? `Tabela: ${fmtMoeda(it.valor_catalogo)} (alteração registrada)` : null}><Input type="number" step="0.01" value={it.valor_unitario} onChange={(v) => setItem(i, 'valor_unitario', v)} /></Field>
            <Field label="Desconto no item" opcional>
              <div style={{ display: 'flex', gap: 4 }}>
                <Select value={it.desconto_tipo} onChange={(v) => setItem(i, 'desconto_tipo', v)} vazio="—" options={[{ value: 'valor', label: 'R$' }, { value: 'percentual', label: '%' }]} style={{ width: 70 }} />
                <Input type="number" step="0.01" value={it.desconto_valor} onChange={(v) => setItem(i, 'desconto_valor', v)} disabled={!it.desconto_tipo} />
              </div>
            </Field>
            {it.desconto_tipo && Number(it.desconto_valor) > 0 ? <Field label="Justificativa do desconto"><Input value={it.desconto_justificativa} onChange={(v) => setItem(i, 'desconto_justificativa', v)} /></Field> : <span />}
            <Field label="Total"><div style={{ padding: '9px 0', fontWeight: 700 }}>{fmtMoeda(calc.itens[i])}</div></Field>
            <button className="btn sm danger" onClick={() => set('itens', f.itens.filter((_, j) => j !== i))}>Remover</button>
          </div>))}</div>}
      </Card>
      <Card titulo="Desconto sobre o total e observações">
        <div className="grid">
          <Field label="Tipo de desconto" opcional><Select value={f.desconto_tipo} onChange={set('desconto_tipo')} vazio="Sem desconto" options={[{ value: 'valor', label: 'Valor (R$)' }, { value: 'percentual', label: 'Percentual (%)' }]} /></Field>
          <Field label="Desconto"><Input type="number" step="0.01" value={f.desconto_valor} onChange={set('desconto_valor')} disabled={!f.desconto_tipo} /></Field>
          <Field label="Justificativa do desconto" span={2} hint={user.limiteDesconto != null ? `Limite do seu perfil: ${user.limiteDesconto}% — acima disso, exige autorização.` : null}><Input value={f.desconto_justificativa} onChange={set('desconto_justificativa')} /></Field>
          <Field label="Observações" opcional span={4}><TextArea rows={2} value={f.observacoes} onChange={set('observacoes')} /></Field>
        </div>
        <div className="kpis" style={{ marginTop: 12 }}>
          <div className="kpi"><span>Soma dos itens</span><strong>{fmtMoeda(calc.subtotal)}</strong></div>
          <div className="kpi"><span>Total a faturar</span><strong>{fmtMoeda(calc.total)}</strong>{calc.pct > 0 && <small>desconto total de {calc.pct}%</small>}</div>
        </div>
      </Card>
      <div className="acoes"><button className="btn primary" disabled={!f.itens.length} onClick={() => enviar()}>Salvar lançamento</button><button className="btn" onClick={() => nav(-1)}>Cancelar</button></div>
      {aut && (
        <Modal titulo="Autorização de desconto" onClose={() => setAut(null)} acoes={<><button className="btn" onClick={() => setAut(null)}>Cancelar</button><button className="btn primary" onClick={() => { enviar({ usuario: aut.usuario, senha: aut.senha }); setAut(null); }}>Autorizar</button></>}>
          <div className="alerta warn">{aut.msg}</div>
          <Field label="E-mail ou usuário do autorizador"><Input value={aut.usuario} onChange={(v) => setAut({ ...aut, usuario: v })} autoComplete="off" /></Field>
          <Field label="Senha do autorizador"><Input type="password" value={aut.senha} onChange={(v) => setAut({ ...aut, senha: v })} autoComplete="new-password" /></Field>
        </Modal>
      )}
    </Page>
  );
}

/* ======================= Detalhe do lançamento ======================= */
export function LancamentoDetalhe() {
  const { id } = useParams();
  const { pode } = useAuth();
  const apoio = useApoio();
  const acao = useAcao();
  const dlg = useDialog();
  const { data: l, loading, error, reload } = useApi(`/financeiro/lancamentos/${id}`);
  const [pg, setPg] = useState(null);
  if (loading) return <Page titulo="Lançamento"><Carregando /></Page>;
  if (error) return <Page titulo="Lançamento"><Erro msg={error} /></Page>;

  const registrarPg = async () => { if (await acao(() => api.post(`/financeiro/lancamentos/${id}/pagamentos`, pg), 'Pagamento registrado.')) { setPg(null); reload(); } };
  const comMotivo = async (titulo, url, campo = 'motivo') => {
    const m = await dlg.prompt(titulo, { label: campo === 'motivo' ? 'Motivo' : 'Justificativa' });
    if (m && await acao(() => api.post(url, { [campo]: m }), 'Registrado.')) reload();
  };
  const semPagamentos = !l.pagamentos.some((p) => !p.estornado_em);

  return (
    <Page titulo={`Lançamento ${l.numero}`} sub={<>{fmtData(l.data)} · {l.tutor || 'Sem responsável'} {l.animal && `· ${l.animal}`} {l.atendimento_numero && <>· Atendimento <Link to={`/atendimentos/${l.atendimento_id}`}>{l.atendimento_numero}</Link></>}</>}
      acoes={<>
        {l.status === 'aberto' && pode('financeiro', 'criar') && <button className="btn primary" onClick={() => setPg({ valor: l.pendente, data: hojeISO() })}>Registrar pagamento</button>}
        {l.status === 'aberto' && semPagamentos && pode('financeiro', 'editar') && <Link className="btn" to={`/financeiro/${id}/editar`}>Editar</Link>}
        {l.status === 'aberto' && pode('financeiro', 'corrigir') && <button className="btn" onClick={() => comMotivo('Baixa manual de pendência (sem pagamento)', `/financeiro/lancamentos/${id}/baixa`, 'justificativa')}>Baixa manual</button>}
        {l.status !== 'cancelado' && pode('financeiro', 'excluir') && <button className="btn danger" onClick={() => comMotivo('Cancelar lançamento', `/financeiro/lancamentos/${id}/cancelar`)}>Cancelar lançamento</button>}
      </>}>
      {l.status === 'cancelado' && <div className="alerta err">Cancelado em {fmtDataHora(l.cancelado_em)} por {l.cancelado_por_nome}. Motivo: {l.cancelado_motivo}. Não compõe o faturamento, mas permanece consultável.</div>}
      {l.status === 'baixado' && <div className="alerta warn">Baixa manual em {fmtDataHora(l.baixa_em)} por {l.baixa_por_nome}. Justificativa: {l.baixa_justificativa}</div>}
      <div className="kpis">
        <div className="kpi"><span>Faturado</span><strong>{fmtMoeda(l.status === 'cancelado' ? 0 : l.total)}</strong>{l.status === 'cancelado' && <small>original: {fmtMoeda(l.total)}</small>}</div>
        <div className="kpi ok"><span>Recebido</span><strong>{fmtMoeda(l.recebido)}</strong></div>
        <div className="kpi warn"><span>Pendente</span><strong>{fmtMoeda(l.pendente)}</strong></div>
        <div className="kpi mute"><span>Situação</span><strong><Badge v={l.status} /></strong></div>
      </div>
      <Card titulo="Itens">
        <div className="tabela-wrap"><table>
          <thead><tr><th>Item</th><th className="num">Qtd.</th><th className="num">Valor unit.</th><th>Desconto</th><th className="num">Total</th></tr></thead>
          <tbody>{l.itens.map((i) => (
            <tr key={i.id}><td>{i.descricao}<div className="mute small">{i.tipo === 'servico' ? 'Serviço' : 'Produto'}{i.observacoes && ` · ${i.observacoes}`}</div></td>
              <td className="num">{i.quantidade}</td>
              <td className="num">{fmtMoeda(i.valor_unitario)}{i.valor_alterado_por_nome && <div className="mute small">tabela {fmtMoeda(i.valor_catalogo)} · alterado por {i.valor_alterado_por_nome}</div>}</td>
              <td className="small">{i.desconto_tipo ? `${i.desconto_tipo === 'percentual' ? i.desconto_valor + '%' : fmtMoeda(i.desconto_valor)} — ${i.desconto_justificativa || ''} (${i.desconto_por_nome})` : '—'}</td>
              <td className="num">{fmtMoeda(i.total)}</td></tr>))}</tbody>
          <tfoot>
            <tr><td colSpan={4} className="num">Soma dos itens</td><td className="num">{fmtMoeda(l.subtotal)}</td></tr>
            {l.desconto_tipo && <tr><td colSpan={4} className="num small">Desconto sobre o total ({l.desconto_tipo === 'percentual' ? l.desconto_valor + '%' : fmtMoeda(l.desconto_valor)}) — {l.desconto_justificativa} · por {l.desconto_por_nome}{l.desconto_autorizado_por_nome && `, autorizado por ${l.desconto_autorizado_por_nome}`}</td><td className="num">−{fmtMoeda(l.subtotal - l.total)}</td></tr>}
            <tr><td colSpan={4} className="num"><strong>Total faturado</strong></td><td className="num"><strong>{fmtMoeda(l.total)}</strong></td></tr>
          </tfoot>
        </table></div>
        {l.observacoes && <p className="small">{l.observacoes}</p>}
      </Card>
      <Card titulo="Pagamentos">
        {!l.pagamentos.length ? <Vazio>Nenhum pagamento registrado.</Vazio> : (
          <table><thead><tr><th>Data</th><th>Forma</th><th className="num">Valor</th><th>Registrado por</th><th></th></tr></thead>
            <tbody>{l.pagamentos.map((p) => (
              <tr key={p.id} className={p.estornado_em ? 'riscado' : ''}>
                <td>{fmtData(p.data)}</td><td>{p.forma}{p.observacao && <div className="mute small">{p.observacao}</div>}</td><td className="num">{fmtMoeda(p.valor)}</td>
                <td className="small">{p.registrado_por_nome} · {fmtDataHora(p.registrado_em)}{p.estornado_em && <div style={{ textDecoration: 'none' }}>Estornado por {p.estornado_por_nome}: {p.estorno_motivo}</div>}</td>
                <td>{!p.estornado_em && pode('financeiro', 'corrigir') && l.status !== 'cancelado' && <button className="btn sm danger" onClick={() => comMotivo('Estornar pagamento', `/financeiro/pagamentos/${p.id}/estornar`)}>Estornar</button>}</td>
              </tr>))}</tbody></table>
        )}
      </Card>
      <Card titulo="Histórico">
        <div className="small">Criado por {l.criado_por_nome} em {fmtDataHora(l.criado_em)}</div>
        {l.historico.map((h) => <div key={h.id} className="small" style={{ borderTop: '1px solid #eef2f0', padding: '4px 0' }}>{fmtDataHora(h.data_hora)} · {h.usuario_nome} · {h.acao} {h.entidade} {h.justificativa && `— ${h.justificativa}`} {h.detalhes && <span className="mute">{h.detalhes}</span>}</div>)}
      </Card>
      {pg && (
        <Modal titulo="Registrar pagamento" onClose={() => setPg(null)} acoes={<><button className="btn" onClick={() => setPg(null)}>Cancelar</button><button className="btn primary" onClick={registrarPg}>Registrar</button></>}>
          <p className="small mute">Para mais de uma forma de pagamento, registre um pagamento para cada forma. Pagamento parcial mantém o saldo pendente.</p>
          <div className="grid g2">
            <Field label="Valor" hint={`Saldo pendente: ${fmtMoeda(l.pendente)}`}><Input type="number" step="0.01" value={pg.valor} onChange={(v) => setPg({ ...pg, valor: v })} /></Field>
            <Field label="Data"><Input type="date" value={pg.data} onChange={(v) => setPg({ ...pg, data: v })} /></Field>
            <Field label="Forma de pagamento" span={2}><Select value={pg.forma_pagamento_id} onChange={(v) => setPg({ ...pg, forma_pagamento_id: v })} options={apoio.formas || []} /></Field>
            <Field label="Observação" opcional span={2}><Input value={pg.observacao} onChange={(v) => setPg({ ...pg, observacao: v })} /></Field>
          </div>
        </Modal>
      )}
    </Page>
  );
}

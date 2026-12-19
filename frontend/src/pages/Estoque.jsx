import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, baixar, qs } from '../api';
import { useAuth } from '../auth';
import {
  Badge, Card, Carregando, Check, Erro, Field, fmtData, fmtDataHora, fmtMoeda, fmtNum, hojeISO, Input, Modal, Page, ROTULOS, Select, Tabs, TextArea,
  useAcao, useApi, useApoio, useDialog, useForm, Vazio,
} from '../components/ui';

const MOTIVOS = {
  entrada: ['compra', 'doação', 'devolução', 'outro'],
  saida: ['consumo em atendimento', 'uso interno', 'transferência', 'outro'],
  perda: ['vencimento', 'quebra', 'avaria', 'outro'],
  ajuste: ['correção de saldo'],
};

export default function Estoque() {
  const { pode } = useAuth();
  const [aba, setAba] = useState('produtos');
  const [prod, setProd] = useState(null);
  const [mov, setMov] = useState(null);
  const [k, setK] = useState(0);
  const abas = [['produtos', 'Produtos e saldos'], ['alertas', 'Alertas'], pode('estoque_ajustes') && ['inventarios', 'Inventários'], ['relatorio', 'Movimentações']].filter(Boolean);
  return (
    <Page titulo="Estoque" sub="O estoque registra consumo; qualquer cobrança é lançamento explícito no financeiro."
      acoes={<>
        {pode('estoque', 'criar') && <button className="btn" onClick={() => setMov({ tipo: 'entrada' })}>Movimentar</button>}
        {pode('estoque', 'criar') && <button className="btn primary" onClick={() => setProd({ ativo: 1 })}>+ Produto</button>}
      </>}>
      <Tabs abas={abas} ativa={aba} onChange={setAba} />
      {aba === 'produtos' && <Produtos key={k} />}
      {aba === 'alertas' && <AlertasPagina />}
      {aba === 'inventarios' && <Inventarios />}
      {aba === 'relatorio' && <RelatorioMov />}
      {prod && <ProdutoModal p={prod} onClose={(ok) => { setProd(null); if (ok) setK(k + 1); }} />}
      {mov && <MovModal inicial={mov} onClose={(ok) => { setMov(null); if (ok) setK(k + 1); }} />}
    </Page>
  );
}

function AlertaBadges({ lista }) {
  return lista?.length ? lista.map((a) => <Badge key={a} v={a} map={ROTULOS.alerta} />) : null;
}

function Produtos() {
  const nav = useNavigate();
  const [f, set] = useForm({ q: '', alerta: '', inativos: '' });
  const { data, loading } = useApi('/estoque/produtos' + qs(f));
  return (
    <Card>
      <div className="filtros">
        <Field label="Buscar"><Input value={f.q} onChange={set('q')} placeholder="Nome ou código" /></Field>
        <Field label="Alerta"><Select value={f.alerta} onChange={set('alerta')} vazio="Todos" options={Object.entries(ROTULOS.alerta).map(([value, label]) => ({ value, label }))} /></Field>
        <Field label=" "><Check label="Incluir inativos" checked={f.inativos} onChange={set('inativos')} /></Field>
      </div>
      {loading ? <Carregando /> : !data.length ? <Vazio /> : (
        <div className="tabela-wrap"><table>
          <thead><tr><th>Produto</th><th>Categoria</th><th className="num">Saldo</th><th className="num">Mínimo</th><th>Próx. validade</th><th>Alertas</th></tr></thead>
          <tbody>{data.map((p) => (
            <tr key={p.id} className="click" onClick={() => nav(`/estoque/produtos/${p.id}`)}>
              <td><strong>{p.nome}</strong> {p.controlado ? <Badge v="Controlado" tom="err" /> : null} {p.kit_visita ? <Badge v="Kit visita" tom="info" /> : null} {!p.ativo && <Badge v="Inativo" tom="mute" />}<div className="mute small">{p.codigo} {p.apresentacao}</div></td>
              <td>{p.categoria || '—'}</td><td className="num"><strong>{fmtNum(p.saldo)}</strong> {p.unidade_medida}</td><td className="num">{fmtNum(p.estoque_minimo)}</td>
              <td>{fmtData(p.proxima_validade)}</td><td><AlertaBadges lista={p.alertas} /></td>
            </tr>))}</tbody>
        </table></div>
      )}
    </Card>
  );
}

function ProdutoModal({ p, onClose }) {
  const apoio = useApoio();
  const acao = useAcao();
  const { pode } = useAuth();
  const [f, set] = useForm(p);
  const salvar = async () => { if (await acao(() => (f.id ? api.put(`/estoque/produtos/${f.id}`, f) : api.post('/estoque/produtos', f)), 'Produto salvo.')) onClose(true); };
  return (
    <Modal titulo={f.id ? 'Editar produto' : 'Novo produto'} largo onClose={() => onClose(false)} acoes={<><button className="btn" onClick={() => onClose(false)}>Cancelar</button><button className="btn primary" onClick={salvar}>Salvar</button></>}>
      <div className="grid">
        <Field label="Nome" span={2}><Input value={f.nome} onChange={set('nome')} /></Field>
        <Field label="Código / referência" opcional><Input value={f.codigo} onChange={set('codigo')} /></Field>
        <Field label="Categoria"><Select value={f.categoria} onChange={set('categoria')} options={apoio.lista('categoria_produto')} /></Field>
        <Field label="Unidade de medida"><Select value={f.unidade_medida} onChange={set('unidade_medida')} options={apoio.lista('unidade_medida')} /></Field>
        <Field label="Apresentação" opcional><Input value={f.apresentacao} onChange={set('apresentacao')} /></Field>
        <Field label="Estoque mínimo" opcional><Input type="number" step="any" value={f.estoque_minimo} onChange={set('estoque_minimo')} /></Field>
        <Field label="Estoque desejado" opcional><Input type="number" step="any" value={f.estoque_desejado} onChange={set('estoque_desejado')} /></Field>
        {(pode('estoque', 'editar') || !f.id) && <>
          <Field label="Fornecedor" opcional><Input value={f.fornecedor} onChange={set('fornecedor')} /></Field>
          <Field label="Custo (R$)" opcional><Input type="number" step="0.01" value={f.custo} onChange={set('custo')} /></Field>
        </>}
        <Field label="Indicações" span={2}>
          <Check label="Produto controlado / de uso restrito (informativo)" checked={f.controlado} onChange={set('controlado')} />
          <Check label="Acompanha visitas domiciliares (kit de visita)" checked={f.kit_visita} onChange={set('kit_visita')} />
          {f.id && <Check label="Produto ativo" checked={f.ativo} onChange={set('ativo')} />}
        </Field>
        <Field label="Observações" opcional span={4}><TextArea rows={2} value={f.observacoes} onChange={set('observacoes')} /></Field>
      </div>
    </Modal>
  );
}

export function MovModal({ inicial, onClose }) {
  const dlg = useDialog();
  const { pode } = useAuth();
  const [f, set] = useForm({ data: hojeISO(), sentido: 'positivo', ...inicial });
  const [produtos, setProdutos] = useState([]);
  const [lotes, setLotes] = useState([]);
  useEffect(() => { api.get('/estoque/produtos').then(setProdutos); }, []);
  useEffect(() => { if (f.produto_id) api.get(`/estoque/produtos/${f.produto_id}`).then((p) => setLotes(p.lotes)); else setLotes([]); }, [f.produto_id]);

  const salvar = async (confirmar) => {
    try {
      const r = await api.post('/estoque/movimentacoes', { ...f, confirmar_vencido: confirmar });
      dlg.toast(`Movimentação registrada. Saldo atual: ${fmtNum(r.saldo)}`);
      onClose(true);
    } catch (e) {
      if (e.data?.confirmar_vencido && await dlg.confirm('Lote vencido', e.message)) return salvar(true);
      dlg.toast(e.message, 'err');
    }
  };
  const tipos = [['entrada', 'Entrada'], ['saida', 'Saída'], ['perda', 'Perda'], pode('estoque_ajustes', 'criar') && ['ajuste', 'Ajuste de saldo']].filter(Boolean);
  const entrada = f.tipo === 'entrada';
  return (
    <Modal titulo="Registrar movimentação" largo onClose={() => onClose(false)} acoes={<><button className="btn" onClick={() => onClose(false)}>Cancelar</button><button className="btn primary" onClick={() => salvar(false)}>Registrar</button></>}>
      <p className="small mute">Movimentações não são editadas; erros são corrigidos por movimentação inversa com justificativa.</p>
      <div className="grid">
        <Field label="Tipo"><Select value={f.tipo} onChange={(v) => set({ tipo: v, motivo: '' })} vazio={false} options={tipos.map(([value, label]) => ({ value, label }))} /></Field>
        <Field label="Produto" span={2}><Select value={f.produto_id} onChange={set('produto_id')} options={produtos.map((p) => ({ value: p.id, label: `${p.nome} (saldo ${fmtNum(p.saldo)} ${p.unidade_medida || ''})` }))} /></Field>
        <Field label="Motivo"><Select value={f.motivo} onChange={set('motivo')} options={MOTIVOS[f.tipo] || []} /></Field>
        {f.tipo === 'ajuste' && <Field label="Sentido"><Select value={f.sentido} onChange={set('sentido')} vazio={false} options={[{ value: 'positivo', label: 'Acrescentar' }, { value: 'negativo', label: 'Reduzir' }]} /></Field>}
        <Field label="Quantidade"><Input type="number" min="0" step="any" value={f.quantidade} onChange={set('quantidade')} /></Field>
        <Field label="Data"><Input type="date" value={f.data} onChange={set('data')} /></Field>
        {entrada ? <>
          <Field label="Lote" opcional><Input value={f.lote} onChange={set('lote')} list="lotes-exist" /><datalist id="lotes-exist">{lotes.map((l) => <option key={l.id} value={l.lote} />)}</datalist></Field>
          <Field label="Validade" opcional><Input type="date" value={f.validade} onChange={set('validade')} /></Field>
          <Field label="Nota / referência" opcional><Input value={f.referencia} onChange={set('referencia')} /></Field>
        </> : (
          <Field label="Lote" opcional span={2}><Select value={f.lote_id} onChange={set('lote_id')} vazio="Sem lote específico" options={lotes.filter((l) => l.saldo > 0).map((l) => ({ value: l.id, label: `${l.lote} · val. ${fmtData(l.validade)} · saldo ${fmtNum(l.saldo)}` }))} /></Field>
        )}
        <Field label={['ajuste', 'perda'].includes(f.tipo) ? 'Justificativa (obrigatória)' : 'Observação'} span={4}><TextArea rows={2} value={f.justificativa} onChange={set('justificativa')} /></Field>
      </div>
    </Modal>
  );
}

export function ProdutoDetalhe() {
  const { id } = useParams();
  const { pode } = useAuth();
  const acao = useAcao();
  const dlg = useDialog();
  const { data: p, loading, error, reload } = useApi(`/estoque/produtos/${id}`);
  const [edit, setEdit] = useState(false);
  const [mov, setMov] = useState(null);
  if (loading) return <Page titulo="Produto"><Carregando /></Page>;
  if (error) return <Page titulo="Produto"><Erro msg={error} /></Page>;
  const corrigir = async (m) => {
    const j = await dlg.prompt('Corrigir movimentação', { label: 'Justificativa', texto: `Será registrada uma movimentação inversa de ${fmtNum(-m.quantidade)}.` });
    if (j && await acao(() => api.post(`/estoque/movimentacoes/${m.id}/corrigir`, { justificativa: j }), 'Correção registrada.')) reload();
  };
  return (
    <Page titulo={p.nome} sub={<>{p.codigo} {p.categoria && `· ${p.categoria}`} {p.apresentacao && `· ${p.apresentacao}`} <AlertaBadges lista={p.alertas} /></>}
      acoes={<>
        {pode('estoque', 'criar') && <button className="btn" onClick={() => setMov({ tipo: 'entrada', produto_id: p.id })}>Movimentar</button>}
        {pode('estoque', 'editar') && <button className="btn" onClick={() => setEdit(true)}>Editar</button>}
      </>}>
      <div className="kpis">
        <div className="kpi"><span>Saldo atual</span><strong>{fmtNum(p.saldo)} {p.unidade_medida}</strong><small>calculado a partir das movimentações</small></div>
        <div className="kpi warn"><span>Estoque mínimo</span><strong>{fmtNum(p.estoque_minimo)}</strong><small>desejado: {fmtNum(p.estoque_desejado)}</small></div>
        <div className="kpi mute"><span>Última movimentação</span><strong>{fmtData(p.ultima_movimentacao)}</strong><small>último inventário: {fmtData(p.ultimo_inventario)}</small></div>
        {p.custo !== undefined && <div className="kpi mute"><span>Fornecedor / custo</span><strong>{fmtMoeda(p.custo)}</strong><small>{p.fornecedor || '—'}</small></div>}
      </div>
      {p.controlado ? <div className="alerta err">Produto controlado / de uso restrito.</div> : null}
      <Card titulo="Lotes">
        {!p.lotes.length ? <Vazio>Sem lotes registrados.</Vazio> : (
          <table><thead><tr><th>Lote</th><th>Validade</th><th className="num">Saldo</th></tr></thead>
            <tbody>{p.lotes.map((l) => <tr key={l.id}><td>{l.lote}</td><td>{fmtData(l.validade)} {l.validade && l.validade < hojeISO() && l.saldo > 0 && <Badge v="vencido" map={ROTULOS.alerta} />}</td><td className="num">{fmtNum(l.saldo)}</td></tr>)}</tbody></table>
        )}
      </Card>
      <Card titulo="Histórico completo de movimentações">
        {!p.movimentacoes.length ? <Vazio /> : (
          <div className="tabela-wrap"><table>
            <thead><tr><th>Data</th><th>Tipo / motivo</th><th className="num">Qtd.</th><th className="num">Saldo após</th><th>Lote</th><th>Vínculo</th><th>Registrado por</th><th></th></tr></thead>
            <tbody>{p.movimentacoes.map((m) => (
              <tr key={m.id}>
                <td>{fmtData(m.data)}<div className="mute small">{fmtDataHora(m.criado_em)}</div></td>
                <td><Badge v={m.tipo} map={ROTULOS.mov} /> <span className="small">{m.motivo}</span>{m.justificativa && <div className="mute small">{m.justificativa}</div>}{m.referencia && <div className="mute small">Ref.: {m.referencia}</div>}</td>
                <td className="num" style={{ color: m.quantidade < 0 ? 'var(--err)' : 'var(--ok)' }}>{m.quantidade > 0 ? '+' : ''}{fmtNum(m.quantidade)}</td>
                <td className="num">{fmtNum(m.saldo_apos)}</td><td>{m.lote || '—'}</td>
                <td className="small">{m.atendimento_numero ? <Link to={`/atendimentos/${m.atendimento_id}`}>{m.atendimento_numero}</Link> : m.tipo === 'saida' ? 'Uso interno / sem vínculo' : '—'}{m.animal && <div className="mute">{m.animal}</div>}</td>
                <td className="small">{m.usuario}</td>
                <td>{m.corrigida_por_id ? <span className="mute small">corrigida</span> : m.tipo !== 'correcao' && pode('estoque', 'corrigir') && <button className="btn sm" onClick={() => corrigir(m)}>Corrigir</button>}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </Card>
      {edit && <ProdutoModal p={p} onClose={(ok) => { setEdit(false); if (ok) reload(); }} />}
      {mov && <MovModal inicial={mov} onClose={(ok) => { setMov(null); if (ok) reload(); }} />}
    </Page>
  );
}

function Inventarios() {
  const { pode } = useAuth();
  const acao = useAcao();
  const nav = useNavigate();
  const { data, loading } = useApi('/estoque/inventarios');
  const novo = async () => { const r = await acao(() => api.post('/estoque/inventarios', {})); if (r) nav(`/estoque/inventarios/${r.id}`); };
  return (
    <Card titulo="Inventários" acoes={pode('estoque_ajustes', 'criar') && <button className="btn" onClick={novo}>+ Iniciar inventário</button>}>
      {loading ? <Carregando /> : !data.length ? <Vazio /> : (
        <table><thead><tr><th>#</th><th>Data</th><th>Status</th><th>Contagem</th><th>Criado por</th><th>Aprovação</th></tr></thead>
          <tbody>{data.map((i) => (
            <tr key={i.id} className="click" onClick={() => nav(`/estoque/inventarios/${i.id}`)}>
              <td>{i.id}</td><td>{fmtData(i.data)}</td><td><Badge v={i.status} /></td><td>{i.contados}/{i.itens}</td><td>{i.criado_por_nome}</td><td className="small">{i.aprovado_por_nome ? `${i.aprovado_por_nome} · ${fmtDataHora(i.aprovado_em)}` : '—'}</td>
            </tr>))}</tbody></table>
      )}
    </Card>
  );
}

export function InventarioDetalhe() {
  const { id } = useParams();
  const { pode } = useAuth();
  const acao = useAcao();
  const dlg = useDialog();
  const { data: inv, loading, reload } = useApi(`/estoque/inventarios/${id}`);
  const [cont, setCont] = useState({});
  useEffect(() => { if (inv) setCont(Object.fromEntries(inv.itens.map((i) => [i.id, i.quantidade_contada ?? '']))); }, [inv]);
  if (loading) return <Page titulo="Inventário"><Carregando /></Page>;
  const aberto = inv.status === 'aberto';
  const salvar = () => acao(() => api.put(`/estoque/inventarios/${id}/itens`, { itens: Object.entries(cont).map(([iid, q]) => ({ id: Number(iid), quantidade_contada: q })) }), 'Contagem salva.').then(reload);
  const aprovar = async () => {
    await salvar();
    if (!(await dlg.confirm('Aprovar inventário', 'As diferenças apuradas gerarão movimentações de ajuste. Esta ação não pode ser desfeita (apenas corrigida por nova movimentação).'))) return;
    const r = await acao(() => api.post(`/estoque/inventarios/${id}/aprovar`));
    if (r) { dlg.toast(`Inventário aprovado: ${r.ajustes} ajuste(s).`); reload(); }
  };
  const cancelar = async () => { const m = await dlg.prompt('Cancelar inventário', { label: 'Motivo' }); if (m && await acao(() => api.post(`/estoque/inventarios/${id}/cancelar`, { motivo: m }))) reload(); };
  return (
    <Page titulo={`Inventário #${inv.id}`} sub={<>{fmtData(inv.data)} · <Badge v={inv.status} /> · criado por {inv.criado_por_nome}{inv.aprovado_por_nome && ` · aprovado por ${inv.aprovado_por_nome} em ${fmtDataHora(inv.aprovado_em)}`}</>}
      acoes={aberto && <>
        {pode('estoque_ajustes', 'criar') && <button className="btn" onClick={salvar}>Salvar contagem</button>}
        {pode('estoque_ajustes', 'editar') && <button className="btn primary" onClick={aprovar}>Aprovar ajustes</button>}
        {pode('estoque_ajustes', 'editar') && <button className="btn danger" onClick={cancelar}>Cancelar</button>}
      </>}>
      <Card>
        <div className="tabela-wrap"><table>
          <thead><tr><th>Produto</th><th className="num">Saldo no sistema (início)</th><th className="num">Quantidade contada</th><th className="num">Diferença</th><th>Contado por</th></tr></thead>
          <tbody>{inv.itens.map((i) => {
            const c = cont[i.id];
            const dif = c === '' || c === undefined ? null : Number(c) - i.saldo_sistema;
            return (
              <tr key={i.id}>
                <td>{i.produto}<div className="mute small">{i.codigo} {i.unidade_medida}</div></td>
                <td className="num">{fmtNum(i.saldo_sistema)}</td>
                <td className="num" style={{ width: 160 }}>{aberto ? <Input type="number" step="any" value={c} onChange={(v) => setCont({ ...cont, [i.id]: v })} /> : fmtNum(i.quantidade_contada)}</td>
                <td className="num" style={{ color: dif ? (dif < 0 ? 'var(--err)' : 'var(--ok)') : undefined }}>{dif === null ? '—' : (dif > 0 ? '+' : '') + fmtNum(dif)}</td>
                <td className="small">{i.contado_por_nome ? `${i.contado_por_nome} · ${fmtDataHora(i.contado_em)}` : '—'}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
      </Card>
    </Page>
  );
}

function AlertasPagina() {
  const { data, loading } = useApi('/estoque/alertas');
  if (loading) return <Carregando />;
  return (<>
    <Card titulo="Produtos com alerta">
      {!data.produtos.length ? <Vazio>Nenhum alerta.</Vazio> : (
        <table><thead><tr><th>Produto</th><th className="num">Saldo</th><th className="num">Mínimo</th><th>Alertas</th></tr></thead>
          <tbody>{data.produtos.map((p) => <tr key={p.id}><td><Link to={`/estoque/produtos/${p.id}`}>{p.nome}</Link></td><td className="num">{fmtNum(p.saldo)}</td><td className="num">{fmtNum(p.estoque_minimo)}</td><td><AlertaBadges lista={p.alertas} /></td></tr>)}</tbody></table>
      )}
    </Card>
    <Card titulo={`Lotes vencidos ou vencendo em até ${data.config.alerta_vencimento_dias} dias`}>
      {!data.lotes.length ? <Vazio>Nenhum lote.</Vazio> : (
        <table><thead><tr><th>Produto</th><th>Lote</th><th>Validade</th><th className="num">Saldo</th></tr></thead>
          <tbody>{data.lotes.map((l) => <tr key={l.id}><td>{l.produto}</td><td>{l.lote}</td><td>{fmtData(l.validade)} {l.vencido ? <Badge v="vencido" map={ROTULOS.alerta} /> : <Badge v="vencendo" map={ROTULOS.alerta} />}</td><td className="num">{fmtNum(l.saldo)}</td></tr>)}</tbody></table>
      )}
    </Card>
  </>);
}

function RelatorioMov() {
  const { pode } = useAuth();
  const apoio = useApoio();
  const acao = useAcao();
  const [f, set] = useForm({ de: hojeISO().slice(0, 8) + '01', ate: hojeISO(), tipo: '', usuario_id: '' });
  const url = '/estoque/relatorios/movimentacoes' + qs(f);
  const { data, loading } = useApi(url);
  return (
    <Card titulo="Relatório de movimentações" acoes={pode('estoque', 'exportar') && <button className="btn" onClick={() => acao(() => baixar(url + (url.includes('?') ? '&' : '?') + 'formato=csv', 'movimentacoes.csv'))}>Exportar CSV</button>}>
      <div className="filtros">
        <Field label="De"><Input type="date" value={f.de} onChange={set('de')} /></Field>
        <Field label="Até"><Input type="date" value={f.ate} onChange={set('ate')} /></Field>
        <Field label="Tipo" hint="Use “Perda” para o relatório de perdas e “Inventário” para ajustes de inventário."><Select value={f.tipo} onChange={set('tipo')} vazio="Todos" options={Object.entries(ROTULOS.mov).map(([value, label]) => ({ value, label }))} /></Field>
        <Field label="Usuário"><Select value={f.usuario_id} onChange={set('usuario_id')} vazio="Todos" options={apoio.profissionais || []} /></Field>
      </div>
      {loading ? <Carregando /> : !data.length ? <Vazio /> : (
        <div className="tabela-wrap"><table>
          <thead><tr><th>Data</th><th>Produto</th><th>Tipo</th><th className="num">Qtd.</th><th className="num">Saldo após</th><th>Usuário</th><th>Vínculo / justificativa</th></tr></thead>
          <tbody>{data.map((m) => (
            <tr key={m.id}><td>{fmtData(m.data)}</td><td>{m.produto}{m.lote && <div className="mute small">lote {m.lote}</div>}</td><td><Badge v={m.tipo} map={ROTULOS.mov} /> <span className="small">{m.motivo}</span></td>
              <td className="num">{fmtNum(m.quantidade)}</td><td className="num">{fmtNum(m.saldo_apos)}</td><td className="small">{m.usuario}</td>
              <td className="small">{m.atendimento && `${m.atendimento} · ${m.animal || ''}`} {m.justificativa}</td></tr>))}</tbody>
        </table></div>
      )}
    </Card>
  );
}


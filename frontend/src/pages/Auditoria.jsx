import { useEffect, useState } from 'react';
import { baixar, qs } from '../api';
import { useAuth } from '../auth';
import { Badge, Card, Carregando, Field, fmtDataHora, Input, Modal, Page, Select, useAcao, useApi, useApoio, useForm, Vazio } from '../components/ui';

export default function Auditoria() {
  const { pode } = useAuth();
  const apoio = useApoio();
  const acao = useAcao();
  const [f, set] = useForm({ usuario_id: '', modulo: '', acao: '', de: '', ate: '', texto: '' });
  const [filtro, setFiltro] = useState(f);
  const [offset, setOffset] = useState(0);
  const [det, setDet] = useState(null);
  useEffect(() => { const t = setTimeout(() => { setFiltro(f); setOffset(0); }, 300); return () => clearTimeout(t); }, [f]);
  const { data, loading } = useApi('/auditoria' + qs({ ...filtro, offset, limite: 100 }));
  return (
    <Page titulo="Trilha de auditoria" sub="Registro automático e imutável: nenhum perfil pode editar ou excluir — apenas consultar e exportar."
      acoes={pode('auditoria', 'exportar') && <button className="btn" onClick={() => acao(() => baixar('/auditoria/exportar' + qs(filtro), 'auditoria.csv'), 'Exportação gerada.')}>Exportar CSV</button>}>
      <Card>
        <div className="filtros">
          <Field label="Usuário"><Select value={f.usuario_id} onChange={set('usuario_id')} options={apoio.profissionais || []} vazio="Todos" /></Field>
          <Field label="Módulo"><Select value={f.modulo} onChange={set('modulo')} options={data?.modulos || []} vazio="Todos" /></Field>
          <Field label="Ação"><Select value={f.acao} onChange={set('acao')} options={data?.acoes || []} vazio="Todas" /></Field>
          <Field label="De"><Input type="date" value={f.de} onChange={set('de')} /></Field>
          <Field label="Até"><Input type="date" value={f.ate} onChange={set('ate')} /></Field>
          <Field label="Texto"><Input value={f.texto} onChange={set('texto')} placeholder="Detalhes, campos, justificativa" /></Field>
        </div>
        {loading ? <Carregando /> : !data.rows.length ? <Vazio /> : (<>
          <div className="tabela-wrap"><table>
            <thead><tr><th>Data/hora</th><th>Usuário</th><th>Ação</th><th>Módulo</th><th>Registro</th><th>Justificativa / detalhes</th></tr></thead>
            <tbody>{data.rows.map((r) => (
              <tr key={r.id} className="click" onClick={() => setDet(r)}>
                <td className="small" style={{ whiteSpace: 'nowrap' }}>{fmtDataHora(r.data_hora)}</td><td className="small">{r.usuario_nome || '—'}</td>
                <td><Badge v={r.acao} tom={r.acao.includes('negado') || r.acao.includes('falha') || r.acao === 'bloqueio' ? 'err' : r.acao === 'corrigir' ? 'warn' : ''} /></td>
                <td className="small">{r.modulo}</td><td className="small">{r.entidade} {r.entidade_id && `#${r.entidade_id}`}</td>
                <td className="small" style={{ maxWidth: 420 }}>{r.justificativa && <div><strong>Justificativa:</strong> {r.justificativa}</div>}<div className="mute" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.detalhes || r.campos}</div></td>
              </tr>))}</tbody>
          </table></div>
          <div className="acoes" style={{ marginTop: 10 }}>
            <span className="mute small">{offset + 1}–{Math.min(offset + 100, data.total)} de {data.total}</span>
            <button className="btn sm" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 100))}>Anteriores</button>
            <button className="btn sm" disabled={offset + 100 >= data.total} onClick={() => setOffset(offset + 100)}>Próximos</button>
          </div>
        </>)}
      </Card>
      {det && (
        <Modal titulo={`Evento #${det.id}`} largo onClose={() => setDet(null)}>
          <div className="grid g2 small">
            <Field label="Data/hora"><div>{fmtDataHora(det.data_hora)}</div></Field><Field label="Usuário"><div>{det.usuario_nome || '—'} {det.ip && <span className="mute">({det.ip})</span>}</div></Field>
            <Field label="Ação"><div>{det.acao}</div></Field><Field label="Módulo / registro"><div>{det.modulo} · {det.entidade} {det.entidade_id}</div></Field>
            {det.justificativa && <Field label="Justificativa" span={2}><div>{det.justificativa}</div></Field>}
            {det.detalhes && <Field label="Detalhes" span={2}><div style={{ whiteSpace: 'pre-wrap' }}>{det.detalhes}</div></Field>}
          </div>
          {det.campos && <>
            <h3 style={{ fontSize: 15, margin: '14px 0 6px' }}>Campos alterados</h3>
            <table className="small"><thead><tr><th>Campo</th><th>De</th><th>Para</th></tr></thead>
              <tbody>{Object.entries(JSON.parse(det.campos)).map(([k, v]) => {
                const dePara = v && typeof v === 'object' && ('de' in v || 'para' in v);
                const s = (x) => (x === null || x === undefined ? '—' : typeof x === 'object' ? JSON.stringify(x) : String(x));
                return <tr key={k}><td><strong>{k}</strong></td><td style={{ whiteSpace: 'pre-wrap' }}>{dePara ? s(v.de) : ''}</td><td style={{ whiteSpace: 'pre-wrap' }}>{dePara ? s(v.para) : s(v)}</td></tr>;
              })}</tbody></table>
          </>}
        </Modal>
      )}
    </Page>
  );
}

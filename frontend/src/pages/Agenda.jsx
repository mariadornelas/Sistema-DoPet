import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, qs } from '../api';
import { useAuth } from '../auth';
import { Busca } from '../components/extras';
import { Badge, Card, Carregando, Field, fmtData, hojeISO, Input, Modal, Page, rotuloTipo, Select, TextArea, useAcao, useApi, useApoio, useDialog, Vazio } from '../components/ui';

const addDias = (iso, n) => { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

export default function Agenda() {
  const { pode } = useAuth();
  const apoio = useApoio();
  const acao = useAcao();
  const dlg = useDialog();
  const nav = useNavigate();
  const [dia, setDia] = useState(hojeISO());
  const [dias, setDias] = useState(1);
  const [vet, setVet] = useState('');
  const [edit, setEdit] = useState(null);
  const { data, loading, reload } = useApi('/agenda' + qs({ de: dia, ate: addDias(dia, dias - 1), veterinario_id: vet }));

  const salvar = async () => {
    const r = await acao(() => (edit.id ? api.put(`/agenda/${edit.id}`, edit) : api.post('/agenda', edit)), edit.id ? 'Agendamento atualizado.' : 'Agendado.');
    if (r) { setEdit(null); reload(); }
  };
  const cancelar = async (g) => {
    const m = await dlg.prompt('Cancelar agendamento', { label: 'Motivo' });
    if (m && await acao(() => api.post(`/agenda/${g.id}/cancelar`, { motivo: m }), 'Agendamento cancelado.')) reload();
  };
  const mover = async (g, delta) => {
    await acao(() => api.put(`/agenda/${g.id}`, { ordem_visita: Math.max(1, (g.ordem_visita || 1) + delta) }));
    reload();
  };

  const porDia = {};
  (data || []).forEach((g) => (porDia[g.inicio.slice(0, 10)] ||= []).push(g));
  const vets = (apoio.profissionais || []).filter((p) => p.ativo);

  return (
    <Page titulo="Agenda" acoes={pode('agenda', 'criar') && <button className="btn primary" onClick={() => setEdit({ inicio: `${dia}T08:00`, tipo: 'domiciliar', veterinario_id: vet })}>+ Agendar</button>}>
      <Card>
        <div className="filtros">
          <Field label="Data"><Input type="date" value={dia} onChange={setDia} /></Field>
          <Field label="Período"><Select value={dias} onChange={(v) => setDias(Number(v))} vazio={false} options={[{ value: 1, label: 'Dia' }, { value: 7, label: '7 dias' }, { value: 30, label: '30 dias' }]} /></Field>
          <Field label="Profissional"><Select value={vet} onChange={setVet} options={vets} vazio="Todos" /></Field>
          <div className="acoes"><button className="btn" onClick={() => setDia(addDias(dia, -dias))}>‹</button><button className="btn" onClick={() => setDia(hojeISO())}>Hoje</button><button className="btn" onClick={() => setDia(addDias(dia, dias))}>›</button></div>
        </div>
        {loading ? <Carregando /> : !data?.length ? <Vazio>Nenhum agendamento no período.</Vazio> : Object.entries(porDia).map(([d, itens]) => (
          <div key={d} style={{ marginBottom: 16 }}>
            {dias > 1 && <h3 style={{ fontSize: 15, margin: '8px 0' }}>{fmtData(d)}</h3>}
            <div className="tabela-wrap"><table>
              <thead><tr><th>Ordem</th><th>Hora</th><th>Animal / responsável</th><th>Tipo e endereço</th><th>Profissional</th><th>Status</th><th></th></tr></thead>
              <tbody>{itens.map((g) => (
                <tr key={g.id} className={g.status === 'cancelado' ? 'riscado' : ''}>
                  <td style={{ whiteSpace: 'nowrap' }}>{g.ordem_visita ? `${g.ordem_visita}º` : '—'}
                    {pode('agenda', 'editar') && g.status === 'agendado' && <> <button className="btn sm" onClick={() => mover(g, -1)} title="Antes">↑</button><button className="btn sm" onClick={() => mover(g, 1)} title="Depois">↓</button></>}
                  </td>
                  <td>{g.inicio.slice(11, 16)}{g.duracao_min ? <div className="mute small">{g.duracao_min} min</div> : null}</td>
                  <td><strong>{g.animal || '—'}</strong><div className="mute small">{g.tutor} {g.telefone && `· ${g.telefone}`}</div></td>
                  <td>{rotuloTipo(g.tipo)}{g.endereco && <div className="small">{g.endereco}</div>}{g.deslocamento_min ? <div className="mute small">Deslocamento estimado: {g.deslocamento_min} min</div> : null}{g.observacoes && <div className="mute small">{g.observacoes}</div>}</td>
                  <td>{g.veterinario || '—'}</td>
                  <td><Badge v={g.status} />{g.cancelado_motivo && <div className="mute small">{g.cancelado_motivo}</div>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {g.atendimento_id ? <Link className="btn sm" to={`/atendimentos/${g.atendimento_id}`}>Prontuário</Link>
                      : g.status === 'agendado' && <>
                        {pode('clinico', 'criar') && g.animal_id && <button className="btn sm primary" onClick={() => nav(`/atendimentos/novo${qs({ animal: g.animal_id, agenda: g.id, tipo: g.tipo, vet: g.veterinario_id })}`)}>Iniciar</button>}
                        {pode('agenda', 'editar') && <button className="btn sm" onClick={() => setEdit({ ...g, inicio: g.inicio.replace(' ', 'T').slice(0, 16) })}>Reagendar</button>}
                        {pode('agenda', 'excluir') && <button className="btn sm danger" onClick={() => cancelar(g)}>Cancelar</button>}
                      </>}
                  </td>
                </tr>))}</tbody>
            </table></div>
          </div>
        ))}
      </Card>
      {edit && (
        <Modal titulo={edit.id ? 'Editar / reagendar' : 'Novo agendamento'} largo onClose={() => setEdit(null)} acoes={<><button className="btn" onClick={() => setEdit(null)}>Cancelar</button><button className="btn primary" onClick={salvar}>Salvar</button></>}>
          <div className="grid">
            <Field label="Animal" span={2}>
              {edit.animal_id ? <div className="acoes"><strong>{edit.animal}</strong> <span className="mute">{edit.tutor}</span><button className="btn sm" onClick={() => setEdit({ ...edit, animal_id: null, animal: null, tutor_id: null })}>Trocar</button></div>
                : <Busca url="/animais" placeholder="Buscar animal" render={(a) => <>{a.nome} <span className="mute small">{a.tutor}</span></>} onSelect={(a) => setEdit({ ...edit, animal_id: a.id, animal: a.nome, tutor_id: a.tutor_id, tutor: a.tutor })} />}
            </Field>
            <Field label="Data e hora"><Input type="datetime-local" value={edit.inicio} onChange={(v) => setEdit({ ...edit, inicio: v })} /></Field>
            <Field label="Duração (min)" opcional><Input type="number" value={edit.duracao_min} onChange={(v) => setEdit({ ...edit, duracao_min: v })} /></Field>
            <Field label="Tipo"><Select value={edit.tipo} onChange={(v) => setEdit({ ...edit, tipo: v })} options={apoio.listaCod('tipo_atendimento')} /></Field>
            <Field label="Profissional"><Select value={edit.veterinario_id} onChange={(v) => setEdit({ ...edit, veterinario_id: v })} options={vets} /></Field>
            <Field label="Ordem da visita no dia" opcional><Input type="number" min="1" value={edit.ordem_visita} onChange={(v) => setEdit({ ...edit, ordem_visita: v })} /></Field>
            <Field label="Deslocamento estimado (min)" opcional><Input type="number" value={edit.deslocamento_min} onChange={(v) => setEdit({ ...edit, deslocamento_min: v })} /></Field>
            <Field label="Endereço" opcional span={4} hint="Em visitas domiciliares, se vazio, usa o endereço do responsável."><Input value={edit.endereco} onChange={(v) => setEdit({ ...edit, endereco: v })} /></Field>
            <Field label="Observações" opcional span={4}><TextArea rows={2} value={edit.observacoes} onChange={(v) => setEdit({ ...edit, observacoes: v })} /></Field>
          </div>
        </Modal>
      )}
    </Page>
  );
}

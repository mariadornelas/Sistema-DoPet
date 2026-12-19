import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, qs } from '../api';
import { useAuth } from '../auth';
import { Busca } from '../components/extras';
import { Badge, Card, Carregando, Field, hojeISO, Input, Modal, Page, rotuloTipo, Select, TextArea, useAcao, useApi, useApoio, useDialog, Vazio } from '../components/ui';

/* ---------- Datas (sempre em horário local, ao meio-dia, para evitar saltos de fuso) ---------- */
const pad = (n) => String(n).padStart(2, '0');
const paraISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const deISO = (s) => new Date(s + 'T12:00');
const addDias = (iso, n) => { const d = deISO(iso); d.setDate(d.getDate() + n); return paraISO(d); };
const addMeses = (iso, n) => { const d = deISO(iso); d.setDate(1); d.setMonth(d.getMonth() + n); return paraISO(d); };
const inicioSemana = (iso) => addDias(iso, -deISO(iso).getDay()); // semana começa no domingo
const diasEntre = (de, ate) => { const r = []; for (let d = de; d <= ate; d = addDias(d, 1)) r.push(d); return r; };
const minutosDoDia = (inicio) => Number(inicio.slice(11, 13)) * 60 + Number(inicio.slice(14, 16));
const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const PX_HORA = 52;
const DURACAO_PADRAO = 30;

/** Intervalo de datas buscado para cada visão. */
function periodo(visao, ref) {
  if (visao === 'dia') return { de: ref, ate: ref };
  if (visao === 'semana') { const de = inicioSemana(ref); return { de, ate: addDias(de, 6) }; }
  const primeiro = ref.slice(0, 8) + '01';
  const ultimo = addDias(addMeses(primeiro, 1), -1);
  return { de: inicioSemana(primeiro), ate: addDias(inicioSemana(ultimo), 6) };
}

const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
function tituloPeriodo(visao, ref) { return maiuscula(textoPeriodo(visao, ref)); }
function textoPeriodo(visao, ref) {
  const d = deISO(ref);
  if (visao === 'mes') return d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  if (visao === 'dia') return d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const { de, ate } = periodo('semana', ref);
  const a = deISO(de); const b = deISO(ate);
  const fim = b.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' });
  return a.getMonth() === b.getMonth() ? `${a.getDate()} – ${fim}` : `${a.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })} – ${fim}`;
}

const rotuloEvento = (g) => g.animal || g.tutor || rotuloTipo(g.tipo) || 'Agendamento';

/**
 * Distribui eventos que se sobrepõem em colunas lado a lado (visão semanal).
 * Devolve [{ g, ini, fim, col, cols }].
 */
function distribuir(eventos) {
  const itens = eventos
    .map((g) => { const ini = minutosDoDia(g.inicio); return { g, ini, fim: ini + Math.max(Number(g.duracao_min) || DURACAO_PADRAO, 20) }; })
    .sort((a, b) => a.ini - b.ini || b.fim - a.fim);
  let grupo = []; let fimGrupo = -1;
  const fechar = () => { const cols = Math.max(...grupo.map((x) => x.col)) + 1; grupo.forEach((x) => (x.cols = cols)); grupo = []; };
  for (const it of itens) {
    if (grupo.length && it.ini >= fimGrupo) fechar();
    const ocupadas = new Set(grupo.filter((x) => x.fim > it.ini).map((x) => x.col));
    let c = 0; while (ocupadas.has(c)) c++;
    it.col = c; grupo.push(it); fimGrupo = Math.max(fimGrupo, it.fim);
  }
  if (grupo.length) fechar();
  return itens;
}

export default function Agenda() {
  const { pode } = useAuth();
  const apoio = useApoio();
  const acao = useAcao();
  const dlg = useDialog();
  const nav = useNavigate();
  const hoje = hojeISO();
  const [ref, setRef] = useState(hoje);
  const [visao, setVisaoState] = useState(() => localStorage.getItem('dopet_agenda_visao') || 'mes');
  const [vet, setVet] = useState('');
  const [edit, setEdit] = useState(null);
  const [detalhe, setDetalhe] = useState(null);
  const { de, ate } = periodo(visao, ref);
  const { data, loading, reload } = useApi('/agenda' + qs({ de, ate, veterinario_id: vet }));

  const setVisao = (v) => { setVisaoState(v); localStorage.setItem('dopet_agenda_visao', v); };
  const abrirDia = (d) => { setRef(d); setVisao('dia'); };
  const navegar = (n) => setRef(visao === 'mes' ? addMeses(ref, n) : addDias(ref, visao === 'semana' ? 7 * n : n));
  const novo = (inicio) => pode('agenda', 'criar') && setEdit({ inicio, tipo: 'domiciliar', veterinario_id: vet });

  const salvar = async () => {
    const r = await acao(() => (edit.id ? api.put(`/agenda/${edit.id}`, edit) : api.post('/agenda', edit)), edit.id ? 'Agendamento atualizado.' : 'Agendado.');
    if (r) { setEdit(null); reload(); }
  };
  const cancelar = async (g) => {
    const m = await dlg.prompt('Cancelar agendamento', { label: 'Motivo' });
    if (m && await acao(() => api.post(`/agenda/${g.id}/cancelar`, { motivo: m }), 'Agendamento cancelado.')) { setDetalhe(null); reload(); }
  };
  const mover = async (g, delta) => {
    await acao(() => api.put(`/agenda/${g.id}`, { ordem_visita: Math.max(1, (g.ordem_visita || 1) + delta) }));
    reload();
  };
  const reagendar = (g) => { setDetalhe(null); setEdit({ ...g, inicio: g.inicio.replace(' ', 'T').slice(0, 16) }); };

  const porDia = {};
  (data || []).forEach((g) => (porDia[g.inicio.slice(0, 10)] ||= []).push(g));
  const vets = (apoio.profissionais || []).filter((p) => p.ativo);

  /** Botões de ação de um agendamento (usados na lista do dia e no detalhe). */
  const Acoes = ({ g }) => (g.atendimento_id ? <Link className="btn sm" to={`/atendimentos/${g.atendimento_id}`}>Prontuário</Link>
    : g.status === 'agendado' && <>
      {pode('clinico', 'criar') && g.animal_id && <button className="btn sm primary" onClick={() => nav(`/atendimentos/novo${qs({ animal: g.animal_id, agenda: g.id, tipo: g.tipo, vet: g.veterinario_id })}`)}>Iniciar</button>}
      {pode('agenda', 'editar') && <button className="btn sm" onClick={() => reagendar(g)}>Reagendar</button>}
      {pode('agenda', 'excluir') && <button className="btn sm danger" onClick={() => cancelar(g)}>Cancelar</button>}
    </>);

  /* ---------------- Visão mensal ---------------- */
  const visaoMes = () => {
    const mesAtual = ref.slice(0, 7);
    return (
      <div className="cal-mes">
        {DIAS_SEMANA.map((d) => <div key={d} className="cal-dow">{d}</div>)}
        {diasEntre(de, ate).map((d) => {
          const itens = porDia[d] || [];
          const visiveis = itens.slice(0, 3);
          return (
            <div key={d} className={`cal-dia ${d.slice(0, 7) !== mesAtual ? 'fora' : ''} ${d === hoje ? 'hoje' : ''}`} onClick={() => abrirDia(d)}>
              <div className="cal-dia-topo">
                <span className="cal-num">{Number(d.slice(8))}</span>
                {pode('agenda', 'criar') && <button className="cal-add" title="Agendar neste dia" onClick={(e) => { e.stopPropagation(); novo(`${d}T08:00`); }}>+</button>}
              </div>
              {visiveis.map((g) => (
                <button key={g.id} className={`cal-ev st-${g.status}`} title={`${g.inicio.slice(11, 16)} · ${rotuloEvento(g)}${g.veterinario ? ' · ' + g.veterinario : ''}`}
                  onClick={(e) => { e.stopPropagation(); setDetalhe(g); }}>
                  <span className="cal-ev-hora">{g.status === 'realizado' && '✓ '}{g.inicio.slice(11, 16)}</span> <span className="cal-ev-txt">{rotuloEvento(g)}</span>
                </button>
              ))}
              {itens.length > 3 && <div className="cal-mais">+{itens.length - 3} mais</div>}
              {itens.length > 0 && <div className="cal-pontos">{itens.slice(0, 5).map((g) => <i key={g.id} className={`st-${g.status}`} />)}</div>}
            </div>
          );
        })}
      </div>
    );
  };

  /* ---------------- Visão semanal (grade de horários) ---------------- */
  const visaoSemana = () => {
    const dias = diasEntre(de, ate);
    const mins = (data || []).flatMap((g) => { const i = minutosDoDia(g.inicio); return [i, i + (Number(g.duracao_min) || DURACAO_PADRAO)]; });
    const hIni = Math.min(7, ...mins.map((m) => Math.floor(m / 60)));
    const hFim = Math.max(20, ...mins.map((m) => Math.ceil(m / 60)));
    const horas = Array.from({ length: hFim - hIni }, (_, i) => hIni + i);
    const altura = horas.length * PX_HORA;
    return (
      <div className="cal-semana-wrap">
        <div className="cal-semana">
          <div className="cal-sem-cab">
            <div />
            {dias.map((d, i) => (
              <button key={d} className={`cal-sem-dia ${d === hoje ? 'hoje' : ''}`} onClick={() => abrirDia(d)}>
                <small>{DIAS_SEMANA[i]}</small><strong>{Number(d.slice(8))}</strong>
              </button>
            ))}
          </div>
          <div className="cal-sem-corpo" style={{ height: altura }}>
            <div className="cal-horas">{horas.map((h) => <div key={h} style={{ height: PX_HORA }}>{pad(h)}:00</div>)}</div>
            {dias.map((d) => (
              <div key={d} className={`cal-col ${d === hoje ? 'hoje' : ''}`}>
                {horas.map((h) => (
                  <div key={h} className="cal-slot" style={{ height: PX_HORA }} title={pode('agenda', 'criar') ? `Agendar ${pad(h)}:00` : undefined}
                    onClick={() => novo(`${d}T${pad(h)}:00`)} />
                ))}
                {distribuir(porDia[d] || []).map(({ g, ini, fim, col, cols }) => (
                  <button key={g.id} className={`cal-bloco st-${g.status}`}
                    style={{ top: ((ini - hIni * 60) / 60) * PX_HORA, height: Math.max(((fim - ini) / 60) * PX_HORA - 2, 22), left: `calc(${(100 / cols) * col}% + 2px)`, width: `calc(${100 / cols}% - 4px)` }}
                    onClick={() => setDetalhe(g)} title={`${g.inicio.slice(11, 16)} · ${rotuloEvento(g)}`}>
                    <strong>{g.status === 'realizado' && '✓ '}{g.inicio.slice(11, 16)}</strong> {rotuloEvento(g)}
                    {fim - ini >= 45 && <div className="cal-bloco-sub">{[rotuloTipo(g.tipo), g.veterinario].filter(Boolean).join(' · ')}</div>}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  /* ---------------- Visão diária (lista detalhada, com ordem das visitas) ---------------- */
  const visaoDia = () => (!data?.length ? <Vazio>Nenhum agendamento neste dia.</Vazio> : (
    <div className="tabela-wrap"><table>
      <thead><tr><th>Ordem</th><th>Hora</th><th>Animal / responsável</th><th>Tipo e endereço</th><th>Profissional</th><th>Status</th><th></th></tr></thead>
      <tbody>{data.map((g) => (
        <tr key={g.id} className={g.status === 'cancelado' ? 'riscado' : ''}>
          <td style={{ whiteSpace: 'nowrap' }}>{g.ordem_visita ? `${g.ordem_visita}º` : '—'}
            {pode('agenda', 'editar') && g.status === 'agendado' && <> <button className="btn sm" onClick={() => mover(g, -1)} title="Antes">↑</button><button className="btn sm" onClick={() => mover(g, 1)} title="Depois">↓</button></>}
          </td>
          <td>{g.inicio.slice(11, 16)}{g.duracao_min ? <div className="mute small">{g.duracao_min} min</div> : null}</td>
          <td><strong>{g.animal || '—'}</strong><div className="mute small">{g.tutor} {g.telefone && `· ${g.telefone}`}</div></td>
          <td>{rotuloTipo(g.tipo)}{g.endereco && <div className="small">{g.endereco}</div>}{g.deslocamento_min ? <div className="mute small">Deslocamento estimado: {g.deslocamento_min} min</div> : null}{g.observacoes && <div className="mute small">{g.observacoes}</div>}</td>
          <td>{g.veterinario || '—'}</td>
          <td><Badge v={g.status} />{g.cancelado_motivo && <div className="mute small">{g.cancelado_motivo}</div>}</td>
          <td style={{ whiteSpace: 'nowrap' }}><Acoes g={g} /></td>
        </tr>))}</tbody>
    </table></div>
  ));

  return (
    <Page titulo="Agenda" acoes={pode('agenda', 'criar') && <button className="btn primary" onClick={() => novo(`${ref}T08:00`)}>+ Agendar</button>}>
      <Card>
        <div className="cal-toolbar">
          <div className="acoes">
            <button className="btn" onClick={() => navegar(-1)} aria-label="Anterior">‹</button>
            <button className="btn" onClick={() => setRef(hoje)}>Hoje</button>
            <button className="btn" onClick={() => navegar(1)} aria-label="Próximo">›</button>
            <h2 className="cal-titulo">{tituloPeriodo(visao, ref)}</h2>
          </div>
          <div className="acoes">
            <div className="cal-visoes" role="tablist">
              {[['mes', 'Mês'], ['semana', 'Semana'], ['dia', 'Dia']].map(([v, l]) => (
                <button key={v} role="tab" aria-selected={visao === v} className={visao === v ? 'on' : ''} onClick={() => setVisao(v)}>{l}</button>
              ))}
            </div>
            <Input type="date" value={ref} onChange={(v) => v && setRef(v)} aria-label="Ir para a data" style={{ width: 'auto' }} />
            <Select value={vet} onChange={setVet} options={vets} vazio="Todos os profissionais" style={{ width: 'auto' }} />
          </div>
        </div>
        <div className="cal-legenda">
          <span><i className="st-agendado" />Agendado</span><span><i className="st-realizado" />Realizado</span><span><i className="st-cancelado" />Cancelado</span>
          {visao !== 'dia' && pode('agenda', 'criar') && <small className="cal-dica mute">{visao === 'mes' ? <>Clique em um dia para ver os detalhes<span className="so-desktop">, ou no + para agendar</span>.</> : 'Clique em um horário livre para agendar.'}</small>}
        </div>
        {loading && !data ? <Carregando /> : visao === 'mes' ? visaoMes() : visao === 'semana' ? visaoSemana() : visaoDia()}
      </Card>

      {detalhe && (
        <Modal titulo={rotuloEvento(detalhe)} onClose={() => setDetalhe(null)} acoes={<><button className="btn" onClick={() => setDetalhe(null)}>Fechar</button><Acoes g={detalhe} /></>}>
          <dl className="cal-det">
            <dt>Data e hora</dt><dd>{deISO(detalhe.inicio.slice(0, 10)).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}, {detalhe.inicio.slice(11, 16)}{detalhe.duracao_min ? ` (${detalhe.duracao_min} min)` : ''}</dd>
            <dt>Status</dt><dd><Badge v={detalhe.status} />{detalhe.cancelado_motivo && <span className="mute small"> {detalhe.cancelado_motivo}</span>}</dd>
            <dt>Responsável</dt><dd>{detalhe.tutor || '—'}{detalhe.telefone && ` · ${detalhe.telefone}`}</dd>
            <dt>Tipo</dt><dd>{rotuloTipo(detalhe.tipo) || '—'}</dd>
            <dt>Profissional</dt><dd>{detalhe.veterinario || '—'}</dd>
            {detalhe.endereco && <><dt>Endereço</dt><dd>{detalhe.endereco}</dd></>}
            {detalhe.ordem_visita && <><dt>Ordem da visita</dt><dd>{detalhe.ordem_visita}º</dd></>}
            {detalhe.deslocamento_min && <><dt>Deslocamento</dt><dd>{detalhe.deslocamento_min} min</dd></>}
            {detalhe.observacoes && <><dt>Observações</dt><dd>{detalhe.observacoes}</dd></>}
          </dl>
        </Modal>
      )}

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

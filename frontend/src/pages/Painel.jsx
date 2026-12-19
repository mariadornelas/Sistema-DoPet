import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { Badge, Card, Carregando, fmtData, fmtMoeda, Page, rotuloTipo, useApi, Vazio } from '../components/ui';

export default function Painel() {
  const { user, pode } = useAuth();
  const { data, loading } = useApi('/painel');
  const nav = useNavigate();
  if (loading) return <Page titulo={`Olá, ${user.nome.split(' ')[0]}`}><Carregando /></Page>;
  return (
    <Page titulo={`Olá, ${user.nome.split(' ')[0]}`} sub={new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}
      acoes={pode('clinico', 'criar') && <Link className="btn primary" to="/atendimentos/novo">+ Novo atendimento</Link>}>
      <div className="kpis">
        {data.em_aberto && <div className="kpi"><span>Atendimentos em aberto</span><strong>{data.em_aberto.length}</strong><small>rascunhos e em andamento</small></div>}
        {data.agenda_hoje && <div className="kpi"><span>Agenda de hoje</span><strong>{data.agenda_hoje.length}</strong><small>agendamentos</small></div>}
        {data.estoque_baixo !== undefined && <Link to="/estoque" className="kpi warn" style={{ textDecoration: 'none', color: 'inherit' }}><span>Estoque abaixo do mínimo</span><strong>{data.estoque_baixo}</strong><small>produtos</small></Link>}
        {data.pendencias && <Link to="/financeiro" className="kpi warn" style={{ textDecoration: 'none', color: 'inherit' }}><span>Pendências financeiras</span><strong>{fmtMoeda(data.pendencias.s)}</strong><small>{data.pendencias.n} lançamento(s)</small></Link>}
      </div>
      <div className="grid g2">
        {data.agenda_hoje && (
          <Card titulo="Agenda de hoje" acoes={<Link to="/agenda" className="btn sm">Ver agenda</Link>}>
            {data.agenda_hoje.length ? (
              <table><tbody>{data.agenda_hoje.map((g) => (
                <tr key={g.id}>
                  <td>{g.ordem_visita ? `${g.ordem_visita}º · ` : ''}{g.inicio.slice(11, 16)}</td>
                  <td><strong>{g.animal || '—'}</strong><div className="mute small">{g.tutor} · {rotuloTipo(g.tipo)}</div>{g.endereco && <div className="small">{g.endereco}</div>}</td>
                  <td>{g.atendimento_id ? <Link to={`/atendimentos/${g.atendimento_id}`}>Abrir</Link> : <Badge v={g.status} />}</td>
                </tr>))}</tbody></table>
            ) : <Vazio>Nenhum agendamento para hoje.</Vazio>}
          </Card>
        )}
        {data.em_aberto && (
          <Card titulo="Atendimentos em aberto">
            {data.em_aberto.length ? (
              <table><tbody>{data.em_aberto.map((a) => (
                <tr key={a.id} className="click" onClick={() => nav(`/atendimentos/${a.id}`)}>
                  <td>{fmtData(a.data)}</td><td><strong>{a.animal}</strong><div className="mute small">{a.tutor} · {a.veterinario}</div></td><td><Badge v={a.status} /></td>
                </tr>))}</tbody></table>
            ) : <Vazio>Nenhum atendimento em aberto.</Vazio>}
          </Card>
        )}
      </div>
    </Page>
  );
}

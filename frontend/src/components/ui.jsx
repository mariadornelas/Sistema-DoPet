import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api } from '../api';

/* ======================= Formatação ======================= */
export const fmtMoeda = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
export const fmtData = (d) => {
  if (!d) return '—';
  const [a, m, dia] = String(d).slice(0, 10).split('-');
  return dia ? `${dia}/${m}/${a}` : d;
};
export const fmtDataHora = (d) => (d ? `${fmtData(d)} ${String(d).slice(11, 16)}` : '—');
export const fmtNum = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 3 }));
export const hojeISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
export const agoraLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

/** Idade informativa calculada a partir da data de nascimento. */
export function idade(dataNasc) {
  if (!dataNasc) return null;
  const n = new Date(dataNasc + 'T00:00'); const h = new Date();
  let anos = h.getFullYear() - n.getFullYear(); let meses = h.getMonth() - n.getMonth();
  if (h.getDate() < n.getDate()) meses--;
  if (meses < 0) { anos--; meses += 12; }
  if (anos < 0) return null;
  return anos > 0 ? `${anos} ano(s)${meses ? ` e ${meses} mês(es)` : ''}` : `${meses} mês(es)`;
}

export const ROTULOS = {
  status: { rascunho: 'Rascunho', em_andamento: 'Em andamento', concluido: 'Concluído', cancelado: 'Cancelado', aberto: 'Pendente', quitado: 'Quitado', baixado: 'Baixado', agendado: 'Agendado', realizado: 'Realizado', aprovado: 'Aprovado', solicitado: 'Solicitado', resultado_recebido: 'Resultado recebido' },
  tipo: { domiciliar: 'Domiciliar', clinica: 'Clínica', consultorio: 'Consultório', outro: 'Outro' },
  mov: { entrada: 'Entrada', saida: 'Saída', ajuste: 'Ajuste', perda: 'Perda', inventario: 'Inventário', correcao: 'Correção' },
  alerta: { zerado: 'Zerado', abaixo_minimo: 'Abaixo do mínimo', vencido: 'Vencido', vencendo: 'Vencimento próximo', sem_movimentacao: 'Sem movimentação', sem_inventario: 'Sem inventário no período' },
};
export const rotuloTipo = (t, outro) => (t === 'outro' && outro ? `Outro: ${outro}` : ROTULOS.tipo[t] || t || '—');

export function Badge({ v, map = ROTULOS.status, tom }) {
  const cores = { concluido: 'ok', quitado: 'ok', realizado: 'ok', aprovado: 'ok', resultado_recebido: 'ok', cancelado: 'mute', baixado: 'mute', rascunho: 'warn', em_andamento: 'info', aberto: 'warn', agendado: 'info', solicitado: 'info', zerado: 'err', vencido: 'err', abaixo_minimo: 'warn', vencendo: 'warn' };
  return <span className={`badge ${tom || cores[v] || ''}`}>{map[v] || v}</span>;
}

/* ======================= Formulários ======================= */
export function useForm(inicial = {}) {
  const [f, setF] = useState(inicial);
  const set = useCallback((k, v) => {
    if (typeof k === 'object') return setF((o) => ({ ...o, ...k }));
    if (v === undefined) return (val) => setF((o) => ({ ...o, [k]: val }));
    setF((o) => ({ ...o, [k]: v }));
  }, []);
  return [f, set, setF];
}

export function Field({ label, opcional, hint, children, span, className = '' }) {
  return (
    <label className={`field ${span ? 'span-' + span : ''} ${className}`}>
      {label && <span className="field-label">{label}{opcional && <em className="opcional"> (opcional)</em>}</span>}
      {children}
      {hint && <small className="hint">{hint}</small>}
    </label>
  );
}

export const Input = ({ value, onChange, type = 'text', ...p }) => (
  <input type={type} value={value ?? ''} onChange={(e) => onChange?.(type === 'checkbox' ? e.target.checked : e.target.value)} {...p} />
);

export const TextArea = ({ value, onChange, rows = 3, ...p }) => (
  <textarea rows={rows} value={value ?? ''} onChange={(e) => onChange?.(e.target.value)} {...p} />
);

export function Select({ value, onChange, options = [], vazio = 'Selecione…', ...p }) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange?.(e.target.value)} {...p}>
      {vazio !== false && <option value="">{vazio}</option>}
      {options.map((o) => {
        const [v, l] = typeof o === 'object' ? [o.value ?? o.id, o.label ?? o.nome ?? o.valor] : [o, o];
        return <option key={v} value={v}>{l}</option>;
      })}
    </select>
  );
}

export const Check = ({ checked, onChange, label, ...p }) => (
  <label className="check"><input type="checkbox" checked={!!checked} onChange={(e) => onChange?.(e.target.checked)} {...p} /> {label}</label>
);

/** Seleção por "chips" clicáveis (ex.: condições do ambiente). */
export function Chips({ opcoes = [], value = [], onChange, disabled }) {
  const sel = new Set(value || []);
  return (
    <div className="chips">
      {opcoes.map((o) => (
        <button type="button" key={o} disabled={disabled} className={`chip ${sel.has(o) ? 'on' : ''}`}
          onClick={() => { const s = new Set(sel); s.has(o) ? s.delete(o) : s.add(o); onChange([...s]); }}>{o}</button>
      ))}
    </div>
  );
}

/* ======================= Dados ======================= */
export function useApi(url, deps = []) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const reload = useCallback(async () => {
    if (!url) return setState({ data: null, loading: false, error: null });
    setState((s) => ({ ...s, loading: true }));
    try { setState({ data: await api.get(url), loading: false, error: null }); }
    catch (e) { setState({ data: null, loading: false, error: e.message }); }
  }, [url]); // eslint-disable-line
  useEffect(() => { reload(); }, [reload, ...deps]); // eslint-disable-line
  return { ...state, reload };
}

/** Listas configuráveis e tabelas de apoio (cache simples em memória). */
let cacheApoio = null;
export function invalidarApoio() { cacheApoio = null; }
export function useApoio() {
  const [d, setD] = useState(cacheApoio);
  useEffect(() => {
    if (cacheApoio) return;
    Promise.all([
      api.get('/listas?ativos=1'), api.get('/profissionais'), api.get('/convenios?ativos=1'),
      api.get('/formas-pagamento?ativos=1'), api.get('/parametros-clinicos?ativos=1'), api.get('/configuracoes'), api.get('/modelos-documento?ativos=1'),
    ]).then(([listas, profissionais, convenios, formas, parametros, config, modelos]) => {
      const porTipo = {};
      listas.forEach((l) => (porTipo[l.tipo] ||= []).push(l));
      cacheApoio = { listas: porTipo, profissionais, convenios, formas, parametros, config, modelos };
      setD(cacheApoio);
    }).catch(() => setD({ listas: {}, profissionais: [], convenios: [], formas: [], parametros: [], config: {}, modelos: [] }));
  }, []);
  const lista = (tipo) => (d?.listas?.[tipo] || []).map((l) => l.valor);
  const listaCod = (tipo) => (d?.listas?.[tipo] || []).map((l) => ({ value: l.codigo || l.valor, label: l.valor }));
  return { ...(d || {}), carregado: !!d, lista, listaCod };
}

/* ======================= Modal, diálogos e avisos ======================= */
export function Modal({ titulo, onClose, children, acoes, largo }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal ${largo ? 'largo' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-head"><h3>{titulo}</h3><button className="x" onClick={onClose} aria-label="Fechar">×</button></div>
        <div className="modal-body">{children}</div>
        {acoes && <div className="modal-foot">{acoes}</div>}
      </div>
    </div>
  );
}

const DlgCtx = createContext(null);
export const useDialog = () => useContext(DlgCtx);

export function DialogProvider({ children }) {
  const [dlg, setDlg] = useState(null);
  const [toasts, setToasts] = useState([]);
  const valor = useRef('');

  const prompt = (titulo, { label = 'Motivo / justificativa', obrigatorio = true, multiline = true, tipo = 'text', texto } = {}) =>
    new Promise((resolve) => { valor.current = ''; setDlg({ kind: 'prompt', titulo, label, obrigatorio, multiline, tipo, texto, resolve }); });
  const confirm = (titulo, texto) => new Promise((resolve) => setDlg({ kind: 'confirm', titulo, texto, resolve }));
  const toast = useCallback((msg, tom = 'ok') => {
    const id = Math.random();
    setToasts((t) => [...t, { id, msg, tom }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  const fechar = (v) => { dlg?.resolve(v); setDlg(null); };

  return (
    <DlgCtx.Provider value={{ prompt, confirm, toast }}>
      {children}
      {dlg && (
        <Modal titulo={dlg.titulo} onClose={() => fechar(null)} acoes={<>
          <button className="btn" onClick={() => fechar(null)}>Voltar</button>
          <button className="btn primary" onClick={() => {
            if (dlg.kind === 'confirm') return fechar(true);
            if (dlg.obrigatorio && !valor.current.trim()) return;
            fechar(valor.current);
          }}>Confirmar</button>
        </>}>
          {dlg.texto && <p>{dlg.texto}</p>}
          {dlg.kind === 'prompt' && (
            <Field label={dlg.label}>
              {dlg.multiline
                ? <textarea autoFocus rows={3} onChange={(e) => (valor.current = e.target.value)} />
                : <input autoFocus type={dlg.tipo} onChange={(e) => (valor.current = e.target.value)} />}
            </Field>
          )}
        </Modal>
      )}
      <div className="toasts">{toasts.map((t) => <div key={t.id} className={`toast ${t.tom}`}>{t.msg}</div>)}</div>
    </DlgCtx.Provider>
  );
}

/** Executa ação assíncrona mostrando erro/sucesso em toast. */
export function useAcao() {
  const { toast } = useDialog();
  return async (fn, sucesso) => {
    try {
      const r = await fn();
      if (sucesso) toast(sucesso);
      return r ?? true;
    } catch (e) {
      toast(e.message, 'err');
      return false;
    }
  };
}

/* ======================= Layout de página ======================= */
export function Page({ titulo, sub, acoes, children }) {
  return (
    <div className="page">
      <div className="page-head">
        <div><h1>{titulo}</h1>{sub && <div className="sub">{sub}</div>}</div>
        {acoes && <div className="acoes">{acoes}</div>}
      </div>
      {children}
    </div>
  );
}

export const Card = ({ titulo, acoes, children, className = '', id }) => (
  <section className={`card ${className}`} id={id}>
    {(titulo || acoes) && <div className="card-head"><h2>{titulo}</h2>{acoes && <div className="acoes">{acoes}</div>}</div>}
    {children}
  </section>
);

export const Vazio = ({ children = 'Nenhum registro encontrado.' }) => <div className="vazio">{children}</div>;
export const Carregando = () => <div className="vazio">Carregando…</div>;
export const Erro = ({ msg }) => <div className="alerta err">{msg}</div>;

export function Tabs({ abas, ativa, onChange }) {
  return (
    <div className="tabs">
      {abas.map(([k, l]) => <button key={k} className={ativa === k ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}
    </div>
  );
}

/** Resumo financeiro com os três números SEMPRE separados (item 5.5). */
export function ResumoFinanceiro({ r }) {
  if (!r) return null;
  return (
    <div className="kpis">
      <div className="kpi"><span>Faturado</span><strong>{fmtMoeda(r.faturado)}</strong><small>valor cobrado (após descontos)</small></div>
      <div className="kpi ok"><span>Recebido</span><strong>{fmtMoeda(r.recebido)}</strong><small>pagamentos registrados no período</small></div>
      <div className="kpi warn"><span>Pendente</span><strong>{fmtMoeda(r.pendente)}</strong><small>faturado − recebido, em aberto</small></div>
      {r.cancelado !== undefined && <div className="kpi mute"><span>Cancelado</span><strong>{fmtMoeda(r.cancelado)}</strong><small>fora do faturamento</small></div>}
    </div>
  );
}

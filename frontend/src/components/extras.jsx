import { useEffect, useRef, useState } from 'react';
import { api, qs } from '../api';

/** Campo de busca com sugestões (animais, responsáveis, produtos...). */
export function Busca({ url, placeholder, onSelect, render, valorInicial = '', autoFocus }) {
  const [q, setQ] = useState(valorInicial);
  const [itens, setItens] = useState([]);
  const [aberto, setAberto] = useState(false);
  const t = useRef();
  useEffect(() => {
    clearTimeout(t.current);
    if (!aberto) return;
    t.current = setTimeout(() => api.get(url + qs({ q })).then(setItens).catch(() => setItens([])), 250);
  }, [q, url, aberto]);
  return (
    <div className="busca">
      <input value={q} placeholder={placeholder} autoFocus={autoFocus}
        onFocus={() => setAberto(true)} onBlur={() => setTimeout(() => setAberto(false), 200)}
        onChange={(e) => { setQ(e.target.value); setAberto(true); }} />
      {aberto && itens.length > 0 && (
        <ul className="busca-lista">
          {itens.slice(0, 15).map((i) => (
            <li key={i.id} onMouseDown={() => { onSelect(i); setQ(''); setAberto(false); }}>{render(i)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Captura de assinatura em tela (mouse, caneta ou toque). */
export function SignaturePad({ onChange, height = 160 }) {
  const ref = useRef();
  const desenhando = useRef(false);
  const vazio = useRef(true);

  useEffect(() => {
    const c = ref.current;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * ratio; c.height = height * ratio;
    const ctx = c.getContext('2d');
    ctx.scale(ratio, ratio); ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.strokeStyle = '#111';
  }, [height]);

  const pos = (e) => { const r = ref.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const down = (e) => { e.preventDefault(); ref.current.setPointerCapture(e.pointerId); desenhando.current = true; const ctx = ref.current.getContext('2d'); ctx.beginPath(); ctx.moveTo(...pos(e)); };
  const move = (e) => { if (!desenhando.current) return; const ctx = ref.current.getContext('2d'); ctx.lineTo(...pos(e)); ctx.stroke(); vazio.current = false; };
  const up = () => { if (!desenhando.current) return; desenhando.current = false; onChange?.(vazio.current ? null : ref.current.toDataURL('image/png')); };
  const limpar = () => { const c = ref.current; c.getContext('2d').clearRect(0, 0, c.width, c.height); vazio.current = true; onChange?.(null); };

  return (
    <div className="sigpad">
      <canvas ref={ref} style={{ height, touchAction: 'none' }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} />
      <button type="button" className="btn sm" onClick={limpar}>Limpar</button>
    </div>
  );
}

/** Lê arquivo de imagem como data URL (assinatura digitalizada). */
export const lerImagem = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });

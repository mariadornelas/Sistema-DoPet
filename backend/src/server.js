const path = require('path');
const fs = require('fs');
const express = require('express');
const cookieParser = require('cookie-parser');
const db = require('./db');
const seed = require('./db/seed');
const { h, hoje } = require('./util');
const { autenticar, pode, escopoAtendimentos, HttpError } = require('./middleware/auth');

seed();

const app = express();
app.set('trust proxy', process.env.TRUST_PROXY === '1');
app.disable('x-powered-by');
app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());

// Cabeçalhos básicos de segurança
app.use((req, res, next) => {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

// Rotas públicas de autenticação (+ autenticadas de conta)
app.use('/api/auth', require('./routes/auth'));

// Demais rotas exigem sessão
app.use('/api', autenticar);
app.use('/api', require('./routes/usuarios'));
app.use('/api', require('./routes/config'));
app.use('/api', require('./routes/cadastro'));
app.use('/api', require('./routes/agenda'));
app.use('/api', require('./routes/atendimentos'));
app.use('/api/financeiro', require('./routes/financeiro'));
app.use('/api/estoque', require('./routes/estoque'));

// Painel inicial
app.get('/api/painel', h((req, res) => {
  const out = {};
  const d = hoje();
  if (pode(req.user, 'agenda', 'visualizar')) {
    out.agenda_hoje = db.all(`SELECT g.id, g.inicio, g.tipo, g.status, g.endereco, g.ordem_visita, an.nome animal, t.nome tutor, u.nome veterinario, g.atendimento_id
      FROM agenda g LEFT JOIN animais an ON an.id = g.animal_id LEFT JOIN tutores t ON t.id = g.tutor_id LEFT JOIN usuarios u ON u.id = g.veterinario_id
      WHERE date(g.inicio) = ? AND g.status <> 'cancelado' ORDER BY COALESCE(g.ordem_visita, 999), g.inicio`, d);
  }
  if (pode(req.user, 'clinico', 'visualizar')) {
    const esc = escopoAtendimentos(req.user, 'a');
    out.em_aberto = db.all(`SELECT a.id, a.numero, a.data, a.status, an.nome animal, t.nome tutor, u.nome veterinario
      FROM atendimentos a JOIN animais an ON an.id = a.animal_id JOIN tutores t ON t.id = a.tutor_id JOIN usuarios u ON u.id = a.veterinario_id
      WHERE a.status IN ('rascunho','em_andamento') AND ${esc.sql} ORDER BY a.data DESC LIMIT 20`, ...esc.params);
  }
  if (pode(req.user, 'estoque', 'visualizar')) {
    out.estoque_baixo = db.get(`SELECT COUNT(*) n FROM produtos p WHERE p.ativo = 1 AND p.estoque_minimo IS NOT NULL
      AND COALESCE((SELECT SUM(quantidade) FROM movimentacoes m WHERE m.produto_id = p.id),0) < p.estoque_minimo`).n;
  }
  if (pode(req.user, 'financeiro', 'visualizar')) {
    out.pendencias = db.get(`SELECT COUNT(*) n, COALESCE(SUM(l.total - COALESCE((SELECT SUM(valor) FROM pagamentos p WHERE p.lancamento_id = l.id AND p.estornado_em IS NULL),0)),0) s
      FROM lancamentos l WHERE l.status = 'aberto'`);
  }
  res.json(out);
}));

app.use('/api', (req, res) => res.status(404).json({ erro: 'Rota não encontrada.' }));

// Front-end compilado (produção)
const FRONT = path.join(__dirname, '..', '..', 'frontend', 'dist');
if (fs.existsSync(FRONT)) {
  app.use(express.static(FRONT));
  app.get(/^\/(?!api).*/, (req, res) => res.sendFile(path.join(FRONT, 'index.html')));
} else {
  console.warn('\n[aviso] Front-end não compilado (pasta frontend/dist não existe).');
  console.warn('        Pare o servidor (Ctrl+C), rode "npm run build" na pasta do projeto e depois "npm start".\n');
  app.get(/^\/(?!api).*/, (req, res) => res.status(503).type('html').send(
    '<meta charset="utf-8"><div style="font-family:sans-serif;max-width:560px;margin:60px auto;color:#2a2219">' +
    '<h2 style="color:#146167">O servidor está rodando, mas o front-end não foi compilado</h2>' +
    '<p>Pare o servidor (Ctrl+C) e rode, na pasta do projeto:</p>' +
    '<pre style="background:#faf8f2;padding:12px;border-radius:8px">npm run build\nnpm start</pre>' +
    '<p>Se o build der erro de "vite não reconhecido", rode antes <code>npm install</code> dentro da pasta <code>frontend</code>.</p></div>'));
}

// Tratamento de erros
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err instanceof HttpError) return res.status(err.status).json({ erro: err.message, ...(err.extra || {}) });
  if (err?.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ erro: 'Arquivo muito grande.' });
  if (String(err?.message).includes('RAISE') || err?.code === 'SQLITE_CONSTRAINT_TRIGGER' || err?.errcode === 1811) return res.status(409).json({ erro: err.message });
  console.error(err);
  res.status(500).json({ erro: 'Erro interno. Tente novamente.' });
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`DOPET Prontuário — API em http://localhost:${PORT}`));

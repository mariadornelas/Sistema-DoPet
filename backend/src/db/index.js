const fs = require('fs');
const path = require('path');
// SQLite embutido no Node.js (22.13+): não precisa compilar nada nem instalar Visual Studio.
// Silencia só o aviso "experimental" do módulo SQLite.
const emitirAviso = process.emitWarning;
process.emitWarning = (aviso, ...resto) => (String(aviso).includes('SQLite') ? undefined : emitirAviso.call(process, aviso, ...resto));
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_FILE = process.env.DB_FILE || path.join(DATA_DIR, 'dopet.db');

const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');
db.exec('PRAGMA busy_timeout = 5000');

/**
 * db.transaction(fn) devolve uma função que executa fn dentro de uma transação
 * (COMMIT se der certo, ROLLBACK se lançar erro). Suporta transações aninhadas via SAVEPOINT.
 */
let nivel = 0;
db.transaction = (fn) => (...args) => {
  const sp = `sp_${nivel}`;
  db.exec(nivel === 0 ? 'BEGIN' : `SAVEPOINT ${sp}`);
  nivel++;
  try {
    const r = fn(...args);
    nivel--;
    db.exec(nivel === 0 ? 'COMMIT' : `RELEASE ${sp}`);
    return r;
  } catch (e) {
    nivel--;
    if (nivel === 0) db.exec('ROLLBACK');
    else { db.exec(`ROLLBACK TO ${sp}`); db.exec(`RELEASE ${sp}`); }
    throw e;
  }
};

db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

/** Migrações: acrescenta colunas novas em bancos criados por versões anteriores. */
const garantirColuna = (tabela, coluna, definicao) => {
  if (!db.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === coluna)) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${definicao}`);
};
garantirColuna('agenda', 'origem', 'TEXT');
garantirColuna('agenda', 'origem_atendimento_id', 'INTEGER REFERENCES atendimentos(id)');
garantirColuna('procedimentos', 'agenda_id', 'INTEGER REFERENCES agenda(id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_agenda_origem ON agenda(origem_atendimento_id)');

/** Helpers */
db.all = (sql, ...p) => db.prepare(sql).all(...p);
db.get = (sql, ...p) => db.prepare(sql).get(...p);
db.run = (sql, ...p) => db.prepare(sql).run(...p);

/** Insere objeto em tabela, ignorando chaves undefined. */
db.insert = (table, obj) => {
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined);
  const sql = `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map((k) => '@' + k).join(',')})`;
  const data = {};
  keys.forEach((k) => (data[k] = normalize(obj[k])));
  return db.prepare(sql).run(data).lastInsertRowid;
};

/** Atualiza registro e devolve o diff {campo: {de, para}} para auditoria. */
db.update = (table, id, obj, idCol = 'id') => {
  const before = db.get(`SELECT * FROM ${table} WHERE ${idCol} = ?`, id);
  if (!before) return null;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined && k !== idCol);
  const diff = {};
  keys.forEach((k) => {
    const novo = normalize(obj[k]);
    if (String(before[k] ?? '') !== String(novo ?? '')) diff[k] = { de: before[k], para: novo };
  });
  if (!Object.keys(diff).length) return diff;
  const ks = Object.keys(diff);
  const data = { __id: id };
  ks.forEach((k) => (data[k] = normalize(obj[k])));
  db.prepare(`UPDATE ${table} SET ${ks.map((k) => `${k} = @${k}`).join(', ')} WHERE ${idCol} = @__id`).run(data);
  return diff;
};

function normalize(v) {
  if (v === '') return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v !== null && typeof v === 'object') return JSON.stringify(v);
  return v;
}

module.exports = db;

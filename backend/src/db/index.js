const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_FILE = process.env.DB_FILE || path.join(DATA_DIR, 'dopet.db');

const db = new Database(DB_FILE);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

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

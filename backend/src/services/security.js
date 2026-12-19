const crypto = require('crypto');
const db = require('../db');
const { getConfig } = require('./config');

/* ---------- Hash de senha (scrypt, nativo do Node) ---------- */
function hashSenha(senha) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(senha, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}
function verificarSenha(senha, armazenado) {
  if (!armazenado) return false;
  const [, salt, hash] = armazenado.split('$');
  const calc = crypto.scryptSync(senha, salt, 64);
  const ref = Buffer.from(hash, 'hex');
  return ref.length === calc.length && crypto.timingSafeEqual(ref, calc);
}

/* ---------- Política de senha configurável ---------- */
function validarPolitica(senha, usuarioId) {
  const p = getConfig('seguranca');
  const erros = [];
  if (!senha || senha.length < p.senha_tamanho_minimo) erros.push(`mínimo de ${p.senha_tamanho_minimo} caracteres`);
  if (p.senha_exigir_maiuscula && !/[A-Z]/.test(senha || '')) erros.push('ao menos uma letra maiúscula');
  if (p.senha_exigir_numero && !/[0-9]/.test(senha || '')) erros.push('ao menos um número');
  if (p.senha_exigir_simbolo && !/[^A-Za-z0-9]/.test(senha || '')) erros.push('ao menos um símbolo');
  if (usuarioId && p.senha_historico > 0) {
    const anteriores = db.all(
      'SELECT senha_hash FROM senhas_historico WHERE usuario_id = ? ORDER BY id DESC LIMIT ?',
      usuarioId, p.senha_historico
    );
    if (anteriores.some((a) => verificarSenha(senha, a.senha_hash))) erros.push(`diferente das últimas ${p.senha_historico} senhas`);
  }
  return erros;
}

function definirSenha(usuarioId, senha, deveTrocar = false) {
  const h = hashSenha(senha);
  db.run(
    `UPDATE usuarios SET senha_hash = ?, senha_alterada_em = datetime('now','localtime'), deve_trocar_senha = ?,
     tentativas_falhas = 0, bloqueado_ate = NULL WHERE id = ?`,
    h, deveTrocar ? 1 : 0, usuarioId
  );
  db.run('INSERT INTO senhas_historico (usuario_id, senha_hash) VALUES (?, ?)', usuarioId, h);
}

/* ---------- Tokens e códigos ---------- */
const token = (n = 32) => crypto.randomBytes(n).toString('hex');
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const codigoNumerico = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');

/* ---------- TOTP (RFC 6238) para 2º fator por aplicativo ---------- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const b of buf) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function base32Decode(str) {
  let bits = 0, value = 0; const out = [];
  for (const c of str.replace(/=+$/, '').toUpperCase()) {
    const i = B32.indexOf(c); if (i < 0) continue;
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
function gerarSegredoTotp() { return base32Encode(crypto.randomBytes(20)); }
function totp(secret, counter) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1e6).padStart(6, '0');
}
function verificarTotp(secret, code) {
  const c = Math.floor(Date.now() / 30000);
  return [-1, 0, 1].some((d) => totp(secret, c + d) === String(code).trim());
}

/* ---------- Envio de e-mail ----------
 * Sem servidor SMTP configurado, o conteúdo é exibido no console do servidor.
 * Para produção, integre aqui o provedor escolhido (SMTP, API de e-mail etc.). */
function enviarEmail(para, assunto, texto) {
  console.log(`\n[E-MAIL] Para: ${para}\nAssunto: ${assunto}\n${texto}\n`);
}

module.exports = {
  hashSenha, verificarSenha, validarPolitica, definirSenha,
  token, sha256, codigoNumerico, gerarSegredoTotp, verificarTotp, enviarEmail,
};

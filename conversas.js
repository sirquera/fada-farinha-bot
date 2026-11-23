// Conversas do atendimento: histórico por loja + telefone, pausa quando a atendente assume.
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const ARQ = path.join(DATA_DIR, 'conversas.json');
const MAX_MSGS = 40;

let estado = null;
function carregar() {
  if (estado) return estado;
  try { estado = JSON.parse(fs.readFileSync(ARQ, 'utf8')); } catch (e) { estado = {}; }
  return estado;
}
let salvando = null;
function salvar() {
  // grava no máximo a cada 300 ms
  if (salvando) return;
  salvando = setTimeout(() => {
    salvando = null;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = ARQ + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(estado));
    fs.renameSync(tmp, ARQ);
  }, 300);
}
function salvarAgora() {
  if (salvando) { clearTimeout(salvando); salvando = null; }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(ARQ, JSON.stringify(carregar()));
}

const chave = (loja, tel) => `${loja}|${tel}`;

function obter(loja, telefone, nome) {
  const e = carregar();
  const k = chave(loja, telefone);
  if (!e[k]) e[k] = { loja, telefone, nome: nome || '', mensagens: [], enviados: [], pausado_ate: null, criada_em: new Date().toISOString() };
  if (nome && !e[k].nome) e[k].nome = nome;
  return e[k];
}

// role: 'cliente' | 'fada' | 'atendente' | 'sistema'
function adicionar(c, role, texto, extra = {}) {
  c.mensagens.push({ role, texto, em: new Date().toISOString(), ...extra });
  if (c.mensagens.length > MAX_MSGS) c.mensagens = c.mensagens.slice(-MAX_MSGS);
  c.atualizada_em = new Date().toISOString();
  salvar();
}

function marcarEnviado(c, id) {
  if (!id) return;
  c.enviados.push(id);
  if (c.enviados.length > 50) c.enviados = c.enviados.slice(-50);
  salvar();
}

function pausada(c, agora = Date.now()) {
  return !!(c.pausado_ate && Date.parse(c.pausado_ate) > agora);
}
function pausar(c, horas, motivo) {
  c.pausado_ate = new Date(Date.now() + horas * 3600e3).toISOString();
  c.pausa_motivo = motivo || '';
  salvar();
}
function retomar(c) { c.pausado_ate = null; c.pausa_motivo = ''; salvar(); }

function listar({ loja, desde } = {}) {
  return Object.values(carregar())
    .filter((c) => !loja || c.loja.toLowerCase() === String(loja).toLowerCase())
    .filter((c) => !desde || (c.atualizada_em || '') >= desde)
    .sort((a, b) => ((a.atualizada_em || '') < (b.atualizada_em || '') ? 1 : -1));
}

function _reset() { estado = {}; }

module.exports = { obter, adicionar, marcarEnviado, pausada, pausar, retomar, listar, salvarAgora, _reset };

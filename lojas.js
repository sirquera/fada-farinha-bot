// Dados fixos de cada loja usados pelo atendimento da Fada.
const fs = require('fs');
const path = require('path');

const CARDAPIO_URL = 'https://claude.ai/artifact/4U1EqFDRc3EzDptcpHJExz';

const LOJAS = {
  Mogi: {
    chave: 'mogi',
    nome: 'Fada Farinha Mogi das Cruzes',
    endereco: 'Rua Dom Antônio Cândido de Alvarenga, 443 – Mogi das Cruzes',
    telefone: '(11) 97880-7578',
    horario: 'segunda a sábado das 11h às 18h; domingos e feriados das 11h às 17h',
    sinal: true,
  },
  Mooca: {
    chave: 'mooca',
    nome: 'Fada Farinha Mooca',
    endereco: 'Rua Desembargador Paulo Costa, 138 – Parque da Mooca, São Paulo – SP, CEP 03122-040',
    telefone: '(11) 96275-1687',
    horario: 'segunda a sábado das 11h às 19h; domingos e feriados das 11h às 17h',
    sinal: false,
  },
  Paulista: {
    chave: 'paulista',
    nome: 'Fada Farinha Paulista',
    endereco: 'Av. Paulista, 1499 – Lj 62, Galeria Matarazzo – São Paulo',
    telefone: '(11) 99452-8936',
    horario: 'segunda a sexta das 11h às 18h; fechada aos sábados, domingos e feriados (nesses dias os pedidos vão para a loja Mooca)',
    sinal: false,
  },
};

const PIX = { chave: '52.809.291/0001-67', tipo: 'CNPJ', favorecido: 'Fada Farinha Mogi das Cruzes' };

// Aceita "Mogi", "Mogi das Cruzes", "mooca"...
function nomeLoja(s) {
  const t = String(s || '').toLowerCase();
  if (t.includes('mogi')) return 'Mogi';
  if (t.includes('mooca')) return 'Mooca';
  if (t.includes('paulista')) return 'Paulista';
  return '';
}

const cache = {};
function cardapio(loja) {
  const l = LOJAS[loja];
  if (!l) return '';
  if (!cache[loja]) {
    try { cache[loja] = fs.readFileSync(path.join(__dirname, 'cardapio', `${l.chave}.txt`), 'utf8'); } catch (e) { cache[loja] = ''; }
  }
  return cache[loja];
}

function linkCardapio(loja) {
  const l = LOJAS[loja];
  return l ? `${CARDAPIO_URL}#${l.chave}` : CARDAPIO_URL;
}

module.exports = { LOJAS, PIX, nomeLoja, cardapio, linkCardapio };

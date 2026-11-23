// Central de Pedidos Fada Farinha
// Lê as mensagens que o cardápio digital gera ("✅ PEDIDO CONFIRMADO" / "🟡 SÓ ORÇAMENTO")
// e guarda numa lista única, com a loja, o cliente, os itens e a situação.

const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const ARQ = path.join(DATA_DIR, 'pedidos.json');

// Situações possíveis de um pedido na central
const SITUACOES = ['orcamento', 'pedido', 'sinal_pago', 'comanda_criada', 'impresso', 'entregue', 'cancelado'];

function carregar() {
  try { return JSON.parse(fs.readFileSync(ARQ, 'utf8')); } catch (e) { return []; }
}
function salvar(lista) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = ARQ + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(lista, null, 2));
  fs.renameSync(tmp, ARQ);
}

const limpa = (s) => String(s || '').replace(/\*/g, '').replace(/_/g, '').trim();
const reais = (s) => {
  const m = String(s || '').match(/R\$\s*([\d.]+,\d{2})/);
  return m ? parseFloat(m[1].replace(/\./g, '').replace(',', '.')) : null;
};

// A Mogi é a única loja que pede sinal de 50% via Pix
const ehMogi = (p) => /mogi/i.test(`${p.loja || ''} ${p.loja_instancia || ''}`);

// Reconhece uma mensagem do cardápio. Devolve null se não for uma.
function lerMensagemCardapio(texto) {
  const t = String(texto || '');
  const num = t.match(/(Pedido|Orçamento) Nº\s*(FF-[A-Z]+-\d{6}-[A-Z0-9-]+)/);
  if (!num) return null;
  // Só é pedido quando o cliente marcou "Pedido confirmado"; mensagens antigas sem a marca contam como orçamento
  const ehPedido = /PEDIDO CONFIRMADO/.test(t);
  const linhas = t.split('\n').map((l) => l.trim());
  const acha = (re) => { const l = linhas.find((x) => re.test(limpa(x))); return l ? limpa(l) : ''; };

  const cli = acha(/^Cliente:/);
  const cliM = cli.match(/^Cliente:\s*(.*?)(?:\s·\s(\(?\d[\d() -]+\d))?\s·\senviado em\s*(.*)$/);
  const loja = (acha(/^Loja:/).match(/Fada Farinha\s+(.*)$/) || [])[1] || '';
  const para = acha(/^Para:/).replace(/^Para:\s*/, '');
  const itens = linhas.filter((l) => /^•/.test(l)).map((l) => limpa(l.replace(/^•\s*/, '')));
  const total = reais(acha(/^Total estimado/));
  const entrega = /Entrega por Uber/.test(t);
  const end = entrega ? acha(/^Endereço:/).replace(/^Endereço:\s*/, '') : '';
  const obs = acha(/^Obs\.:/).replace(/^Obs\.:\s*/, '');
  const quem = acha(/^Quem vai (retirar|receber):/);

  return {
    numero: num[2],
    tipo: ehPedido ? 'pedido' : 'orcamento',
    loja: loja.trim(),
    cliente: cliM ? cliM[1].trim() : cli.replace(/^Cliente:\s*/, ''),
    telefone_informado: cliM && cliM[2] ? cliM[2].trim() : '',
    enviado_em: cliM ? cliM[3].trim() : '',
    para,
    retirada: entrega ? 'entrega' : 'retirada',
    endereco: end,
    quem,
    itens,
    total_estimado: total,
    sinal: reais((linhas.find((l) => /^Sinal:/.test(limpa(l))) || '')),
    obs,
  };
}

// Registra uma mensagem recebida. Devolve o pedido criado/atualizado, ou null.
function registrarMensagem({ loja_instancia, telefone, nome_whats, texto, imagem, quando }) {
  const lista = carregar();
  const agora = new Date(quando || Date.now()).toISOString();
  const lido = lerMensagemCardapio(texto);

  if (lido) {
    let p = lista.find((x) => x.numero === lido.numero);
    if (!p) {
      p = { id: lido.numero, criado_em: agora, historico: [] };
      lista.push(p);
    }
    Object.assign(p, lido, {
      loja: lido.loja || loja_instancia || '',
      loja_instancia: loja_instancia || '',
      telefone_whats: telefone,
      nome_whats: nome_whats || '',
      atualizado_em: agora,
      texto_original: texto,
    });
    if (!p.situacao || p.situacao === 'orcamento') p.situacao = lido.tipo;
    p.historico.push({ em: agora, evento: 'mensagem_cardapio', tipo: lido.tipo });
    salvar(lista);
    return p;
  }

  // Imagem de um cliente com pedido aberto: guarda como anexo (foto de inspiração ou comprovante).
  // Só a Mogi cobra sinal via Pix, então só lá a imagem fica marcada como comprovante a conferir.
  if (imagem) {
    const aberto = lista
      .filter((x) => x.telefone_whats === telefone && ['orcamento', 'pedido'].includes(x.situacao))
      .sort((a, b) => (a.atualizado_em < b.atualizado_em ? 1 : -1))[0];
    if (aberto) {
      aberto.anexos = aberto.anexos || [];
      aberto.anexos.push({ em: agora, url: imagem.url, legenda: imagem.legenda || '' });
      if (ehMogi(aberto)) aberto.comprovante_a_conferir = true;
      aberto.atualizado_em = agora;
      aberto.historico.push({ em: agora, evento: 'imagem_recebida' });
      salvar(lista);
      return aberto;
    }
  }
  return null;
}

// Pedido ou orçamento fechado pela Fada na conversa (sem passar pelo cardápio).
// Um pedido por cliente/loja enquanto estiver aberto: a Fada atualiza o mesmo registro.
function registrarDoBot(d) {
  const lista = carregar();
  const agora = new Date().toISOString();
  const lojaUp = (String(d.loja || 'LOJA').split(' ')[0]).toUpperCase().replace(/[^A-Z]/g, '');
  const aberto = lista.find((x) => x.origem === 'whatsapp_ia' && x.telefone_whats === d.telefone_whats
    && (x.loja || '') === (d.loja || '') && ['orcamento', 'pedido'].includes(x.situacao));
  let p = aberto;
  if (!p) {
    const dt = new Date();
    const ymd = `${String(dt.getFullYear()).slice(2)}${String(dt.getMonth() + 1).padStart(2, '0')}${String(dt.getDate()).padStart(2, '0')}`;
    const nome = String(d.cliente || 'CLIENTE').split(' ')[0].normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase() || 'CLIENTE';
    const sufixo = Math.random().toString(36).slice(2, 5).toUpperCase();
    p = { id: `FF-${lojaUp}-${ymd}-${nome}-${sufixo}`, criado_em: agora, historico: [], origem: 'whatsapp_ia' };
    p.numero = p.id;
    lista.push(p);
  }
  const itens = (d.itens || []).map((i) => {
    const total = i.total != null ? i.total : Math.round((Number(i.quantidade) || 0) * (Number(i.preco_unitario) || 0) * 100) / 100;
    return { ...i, total };
  });
  const total = Math.round(itens.reduce((s, i) => s + (Number(i.total) || 0), 0) * 100) / 100;
  Object.assign(p, {
    tipo: d.tipo === 'pedido' ? 'pedido' : 'orcamento',
    loja: d.loja || '',
    loja_instancia: d.loja || '',
    cliente: d.cliente || '',
    telefone_whats: d.telefone_whats,
    telefone_informado: d.telefone_informado || '',
    para: d.para || '',
    retirada: d.retirada === 'entrega' ? 'entrega' : 'retirada',
    endereco: d.endereco || '',
    quem: d.quem_retira || '',
    itens: itens.map((i) => `${i.descricao} — ${i.quantidade} ${i.unidade || ''} × R$ ${Number(i.preco_unitario || 0).toFixed(2).replace('.', ',')} = R$ ${Number(i.total).toFixed(2).replace('.', ',')}`.replace(/\s+/g, ' ')),
    itens_detalhe: itens,
    total_estimado: total,
    sinal: d.sinal != null ? d.sinal : null,
    obs: d.obs || '',
    atualizado_em: agora,
  });
  if (!p.situacao || ['orcamento', 'pedido'].includes(p.situacao)) p.situacao = p.tipo;
  p.historico.push({ em: agora, evento: aberto ? 'atualizado_pela_fada' : 'criado_pela_fada', tipo: p.tipo });
  salvar(lista);
  return p;
}

function listar({ loja, situacao, desde } = {}) {
  return carregar()
    .filter((p) => !loja || (p.loja || '').toLowerCase() === String(loja).toLowerCase())
    .filter((p) => !situacao || p.situacao === situacao)
    .filter((p) => !desde || (p.atualizado_em || '') >= desde)
    .sort((a, b) => (a.atualizado_em < b.atualizado_em ? 1 : -1));
}

function atualizar(id, mudancas) {
  const lista = carregar();
  const p = lista.find((x) => x.id === id);
  if (!p) return null;
  const permitidos = ['situacao', 'comanda', 'sinal_conferido', 'comprovante_a_conferir', 'observacao_loja', 'impresso_vias'];
  if (mudancas.situacao && !SITUACOES.includes(mudancas.situacao)) throw new Error('situacao invalida');
  const agora = new Date().toISOString();
  for (const k of permitidos) if (k in mudancas) p[k] = mudancas[k];
  p.atualizado_em = agora;
  p.historico.push({ em: agora, evento: 'atualizado', mudancas });
  salvar(lista);
  return p;
}

module.exports = { lerMensagemCardapio, registrarMensagem, registrarDoBot, listar, atualizar, SITUACOES };

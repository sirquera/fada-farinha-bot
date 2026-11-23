const express = require('express');
const axios = require('axios');
const Anthropic = require('@anthropic-ai/sdk');

const pedidos = require('./pedidos');
const conversas = require('./conversas');
const fada = require('./fada');
const { LOJAS, PIX, nomeLoja } = require('./lojas');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Headers', 'content-type, x-api-key');
  res.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// ---------- Configuração (variáveis do Railway) ----------
const json = (s, padrao) => { try { return JSON.parse(s || ''); } catch (e) { return padrao; } };

// Conexões Z-API por loja: {"ID_DA_INSTANCIA":{"loja":"Mogi","token":"TOKEN_DA_INSTANCIA"}, ...}
// Compatível com o formato antigo: INSTANCIAS_LOJAS={"ID":"Mogi"} + ZAPI_INSTANCE/ZAPI_TOKEN.
function lerInstancias() {
  const out = {};
  const novas = json(process.env.ZAPI_LOJAS, {});
  for (const [id, v] of Object.entries(novas)) out[id] = { loja: nomeLoja(v.loja), token: v.token };
  const antigas = json(process.env.INSTANCIAS_LOJAS, {});
  for (const [id, loja] of Object.entries(antigas)) if (!out[id]) out[id] = { loja: nomeLoja(loja), token: id === process.env.ZAPI_INSTANCE ? process.env.ZAPI_TOKEN : '' };
  if (process.env.ZAPI_INSTANCE && !out[process.env.ZAPI_INSTANCE]) out[process.env.ZAPI_INSTANCE] = { loja: 'Mogi', token: process.env.ZAPI_TOKEN };
  return out;
}
const INSTANCIAS = lerInstancias();
const ZAPI_CLIENT = process.env.ZAPI_CLIENT_TOKEN;

// BOT_IA: off (padrão) · teste (só responde os números de BOT_IA_TESTE_NUMEROS) · on (responde todos)
const BOT_IA = (process.env.BOT_IA || 'off').toLowerCase();
const BOT_IA_LOJAS = (process.env.BOT_IA_LOJAS || 'Mogi,Mooca,Paulista').split(',').map(nomeLoja).filter(Boolean);
const NUMEROS_TESTE = (process.env.BOT_IA_TESTE_NUMEROS || '').split(',').map((s) => s.replace(/\D/g, '')).filter(Boolean);
const PAUSA_ATENDENTE_H = Number(process.env.PAUSA_ATENDENTE_HORAS || 4);
const PAUSA_CHAMADO_H = Number(process.env.PAUSA_CHAMADO_HORAS || 24);
const ESPERA_MS = Number(process.env.ESPERA_MS || 7000); // junta mensagens seguidas do cliente
// Onde avisar a equipe quando a Fada passa a conversa: {"Mogi":"5511999999999" ou "ID-group", ...}
const ALERTAS = json(process.env.ALERTAS_LOJAS, {});

const CENTRAL_TOKEN = process.env.CENTRAL_TOKEN || '';
function autorizado(req, res, next) {
  if (!CENTRAL_TOKEN || req.get('x-api-key') !== CENTRAL_TOKEN) return res.status(401).json({ erro: 'não autorizado' });
  next();
}

let anthropic = process.env.ANTHROPIC_API_KEY ? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }) : null;
let enviarTexto = async (instanceId, phone, message) => {
  const inst = INSTANCIAS[instanceId];
  if (!inst || !inst.token) throw new Error(`sem token da Z-API para a instância da loja ${inst ? inst.loja : '?'}`);
  const r = await axios.post(
    `https://api.z-api.io/instances/${instanceId}/token/${inst.token}/send-text`,
    { phone, message, delayTyping: 3 },
    { headers: ZAPI_CLIENT ? { 'Client-Token': ZAPI_CLIENT } : {} },
  );
  return r.data && (r.data.messageId || r.data.id);
};

const so_digitos = (s) => String(s || '').replace(/\D/g, '');

function iaAtiva(loja, telefone) {
  if (!anthropic || !BOT_IA_LOJAS.includes(loja)) return false;
  if (BOT_IA === 'on') return true;
  if (BOT_IA === 'teste') return NUMEROS_TESTE.includes(so_digitos(telefone));
  return false;
}

// ---------- Fila por conversa: espera o cliente terminar de digitar e responde uma vez ----------
const timers = {};
const rodando = {};
const imagensPendentes = {};
function agendar(instanceId, loja, telefone) {
  const k = `${loja}|${telefone}`;
  clearTimeout(timers[k]);
  timers[k] = setTimeout(() => processar(instanceId, loja, telefone).catch((e) => console.error('Fada: erro', e.message)), ESPERA_MS);
}

async function processar(instanceId, loja, telefone, { enviar = enviarTexto, simulacao = false } = {}) {
  const k = `${loja}|${telefone}`;
  if (rodando[k]) { agendar(instanceId, loja, telefone); return null; }
  rodando[k] = true;
  try {
    const c = conversas.obter(loja, telefone);
    if (conversas.pausada(c)) return null;
    const imagens = imagensPendentes[k] || [];
    delete imagensPendentes[k];
    const acoes = {
      registrarPedido: async (d) => {
        if (simulacao) return { ok: true, numero: `FF-${loja.toUpperCase()}-SIMULACAO`, situacao: d.tipo, aviso: 'simulação: nada foi gravado' };
        const p = pedidos.registrarDoBot({
          loja: loja === 'Mogi' ? 'Mogi das Cruzes' : loja, telefone_whats: telefone, cliente: d.cliente, telefone_informado: d.telefone_contato,
          itens: d.itens, para: [d.data, d.horario].filter(Boolean).join(' às '), retirada: d.retirada,
          endereco: d.endereco, quem_retira: d.quem_retira, obs: d.observacoes, tipo: d.tipo,
        });
        if (LOJAS[loja].sinal) p.sinal = Math.round(p.total_estimado * 50) / 100;
        const out = { ok: true, numero: p.numero, situacao: p.situacao, total_estimado: p.total_estimado };
        if (LOJAS[loja].sinal) Object.assign(out, { sinal: p.sinal, pix: PIX });
        return out;
      },
      chamarAtendente: async (d) => {
        conversas.pausar(c, PAUSA_CHAMADO_H, d.motivo);
        c.precisa_atendente = { em: new Date().toISOString(), motivo: d.motivo, resumo: d.resumo || '' };
        const destino = ALERTAS[loja];
        if (destino && !simulacao) {
          const txt = `🧚 *Fada pediu ajuda* (${loja})\nCliente: ${c.nome || ''} · ${telefone}\nMotivo: ${d.motivo}${d.resumo ? `\nResumo: ${d.resumo}` : ''}\nA Fada parou de responder esse cliente. Para ela voltar, escreva #fada na conversa.`;
          try { await enviar(instanceId, destino, txt); } catch (e) { console.error('alerta', e.message); }
        }
        return { ok: true, instrucao: 'Avise o cliente que uma pessoa da equipe vai continuar o atendimento por aqui e encerre.' };
      },
    };
    const r = await fada.responder({ cliente: anthropic, loja, conversa: c, imagens, acoes });
    if (r.texto) {
      conversas.adicionar(c, 'fada', r.texto, r.ferramentas.length ? { ferramentas: r.ferramentas.map((f) => f.nome) } : {});
      const id = await enviar(instanceId, telefone, r.texto);
      conversas.marcarEnviado(c, id);
    }
    return r;
  } finally {
    delete rodando[k];
  }
}

// ---------- Webhook da Z-API ----------
app.post('/webhook', async (req, res) => {
  res.sendStatus(200);
  try { await receber(req.body || {}); } catch (e) { console.error('webhook', e.message); }
});

async function receber(body) {
  if (body.isGroup || body.isNewsletter || body.broadcast || body.type && body.type !== 'ReceivedCallback') return;
  const instanceId = body.instanceId;
  const loja = (INSTANCIAS[instanceId] || {}).loja || '';
  const telefone = body.phone;
  if (!telefone) return;
  const texto = (body.text && body.text.message) || '';
  const c = loja ? conversas.obter(loja, telefone, body.fromMe ? '' : (body.senderName || body.chatName || '')) : null;

  // Mensagem enviada pelo número da loja
  if (body.fromMe) {
    if (!c) return;
    if (body.fromApi || c.enviados.includes(body.messageId)) return; // foi a própria Fada
    if (/^#fada\b/i.test(texto.trim())) { // comando da atendente
      if (/off|pausa|para/i.test(texto)) conversas.pausar(c, 24 * 30, 'atendente desligou');
      else { conversas.retomar(c); c.precisa_atendente = null; }
      return;
    }
    if (texto) conversas.adicionar(c, 'atendente', texto);
    conversas.pausar(c, PAUSA_ATENDENTE_H, 'atendente respondeu');
    return;
  }

  // Central de Pedidos: mensagens do cardápio e imagens
  let p = null;
  try {
    p = pedidos.registrarMensagem({
      loja_instancia: loja, telefone, nome_whats: body.senderName || body.chatName || '', texto,
      imagem: body.image ? { url: body.image.imageUrl, legenda: body.image.caption } : null, quando: body.momment,
    });
    if (p) console.log(`Central: ${p.id} (${p.situacao}) · ${p.loja}`);
  } catch (err) { console.error('Central: erro ao registrar', err.message); }

  if (!c) return;
  // Guarda a mensagem do cliente no histórico
  if (texto) conversas.adicionar(c, 'cliente', texto);
  else if (body.image) {
    conversas.adicionar(c, 'cliente', `[o cliente enviou uma foto${body.image.caption ? `: "${body.image.caption}"` : ''}]`);
    const k = `${loja}|${telefone}`;
    (imagensPendentes[k] = imagensPendentes[k] || []).push(body.image.imageUrl);
  } else if (body.audio) conversas.adicionar(c, 'cliente', '[o cliente enviou um áudio, que você não consegue ouvir]');
  else if (body.document) conversas.adicionar(c, 'cliente', `[o cliente enviou um arquivo${body.document.fileName ? `: ${body.document.fileName}` : ''}]`);
  else if (body.location) conversas.adicionar(c, 'cliente', '[o cliente enviou uma localização]');
  else return; // figurinha, reação etc.
  if (p && texto) conversas.adicionar(c, 'sistema', `a mensagem acima foi registrada na Central como ${p.situacao === 'pedido' ? 'PEDIDO CONFIRMADO' : 'ORÇAMENTO'} nº ${p.numero}.`);
  if (p && !texto && p.comprovante_a_conferir) conversas.adicionar(c, 'sistema', `a imagem foi guardada no pedido ${p.numero} como possível comprovante do Pix, para a equipe conferir.`);

  if (iaAtiva(loja, telefone) && !conversas.pausada(c)) agendar(instanceId, loja, telefone);
}

// ---------- Central de Pedidos ----------
app.get('/pedidos', autorizado, (req, res) => {
  res.json(pedidos.listar({ loja: req.query.loja, situacao: req.query.situacao, desde: req.query.desde }));
});
app.patch('/pedidos/:id', autorizado, (req, res) => {
  try {
    const p = pedidos.atualizar(req.params.id, req.body || {});
    if (!p) return res.status(404).json({ erro: 'pedido não encontrado' });
    res.json(p);
  } catch (e) { res.status(400).json({ erro: e.message }); }
});

// ---------- Conversas ----------
app.get('/conversas', autorizado, (req, res) => {
  res.json(conversas.listar({ loja: req.query.loja, desde: req.query.desde }).map((c) => ({ ...c, pausada: conversas.pausada(c) })));
});
app.post('/conversas/:loja/:telefone/:acao', autorizado, (req, res) => {
  const loja = nomeLoja(req.params.loja);
  if (!loja) return res.status(400).json({ erro: 'loja inválida' });
  const c = conversas.obter(loja, req.params.telefone);
  if (req.params.acao === 'pausar') conversas.pausar(c, Number(req.body && req.body.horas) || 24, 'pausado pela central');
  else if (req.params.acao === 'retomar') { conversas.retomar(c); c.precisa_atendente = null; }
  else return res.status(400).json({ erro: 'ação inválida' });
  res.json({ ...c, pausada: conversas.pausada(c) });
});

// Testar a Fada sem mandar nada no WhatsApp: {"loja":"Mooca","telefone":"teste1","texto":"oi"}
app.post('/simular', autorizado, async (req, res) => {
  const loja = nomeLoja(req.body && req.body.loja);
  if (!loja || !req.body.texto) return res.status(400).json({ erro: 'informe loja e texto' });
  if (!anthropic) return res.status(500).json({ erro: 'sem ANTHROPIC_API_KEY' });
  const telefone = `sim-${req.body.telefone || 'teste'}`;
  const c = conversas.obter(loja, telefone, 'Simulação');
  if (req.body.reiniciar) { c.mensagens = []; conversas.retomar(c); }
  conversas.adicionar(c, 'cliente', req.body.texto);
  try {
    const r = await processar('', loja, telefone, { simulacao: true, enviar: async () => null });
    res.json({ resposta: r ? r.texto : '(pausada)', ferramentas: r ? r.ferramentas : [], pausada: conversas.pausada(c) });
  } catch (e) { res.status(500).json({ erro: e.message }); }
});

app.get('/status', autorizado, (req, res) => {
  res.json({
    bot_ia: BOT_IA, lojas_ia: BOT_IA_LOJAS, numeros_teste: NUMEROS_TESTE.length, modelo: fada.MODELO,
    conexoes: Object.values(INSTANCIAS).map((i) => ({ loja: i.loja, com_token: !!i.token })),
    alertas: Object.keys(ALERTAS),
  });
});

app.get('/', (req, res) => res.send('Fada Farinha Bot ativo! 🧚'));

if (require.main === module) {
  app.listen(process.env.PORT || 3000, () => console.log(`Servidor da Fada rodando na porta ${process.env.PORT || 3000} 🧁 · IA: ${BOT_IA} (${BOT_IA_LOJAS.join(', ')})`));
}

// Para os testes
module.exports = {
  app, receber, processar,
  _set: (o) => { if (o.anthropic) anthropic = o.anthropic; if (o.enviar) enviarTexto = o.enviar; },
  _instancias: INSTANCIAS,
};

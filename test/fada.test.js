// Testes do atendimento da Fada com a IA simulada (não chama a API de verdade).
const assert = require('assert'); const os = require('os'); const path = require('path'); const fs = require('fs');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fada-'));
process.env.ZAPI_LOJAS = JSON.stringify({ INST_MOGI: { loja: 'Mogi', token: 't1' }, INST_MOOCA: { loja: 'Mooca', token: 't2' }, INST_PAULISTA: { loja: 'Paulista', token: 't3' } });
process.env.BOT_IA = 'teste';
process.env.BOT_IA_TESTE_NUMEROS = '5511994838998';
process.env.ESPERA_MS = '10';
process.env.ALERTAS_LOJAS = JSON.stringify({ Mooca: '5511900000000' });
process.env.ANTHROPIC_API_KEY = 'x';

const fada = require('../fada');
const P = require('../pedidos');
const C = require('../conversas');
const bot = require('../index');
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // calcular: 20 pessoas = 2,6 kg; sinal só na Mogi
  const a = fada.calcular('Mogi', [{ descricao: 'Bolo Brigadeiro', pessoas: 20, unidade: 'kg', preco_unitario: 98 }]);
  assert.equal(a.linhas[0].quantidade, 2.6); assert.equal(a.total, 254.8); assert.equal(a.sinal, 127.4);
  const b = fada.calcular('Mooca', [{ descricao: 'Cento brigadeiro', quantidade: 2, unidade: 'cento', preco_unitario: 180 }]);
  assert.equal(b.total, 360); assert.equal(b.sinal, undefined);

  // regras: Mooca não pede Pix; Mogi pede; Paulista manda fim de semana para a Mooca; cardápio da loja entra no prompt
  assert.ok(/Nunca peça Pix/.test(fada.regras('Mooca')));
  assert.ok(/52\.809\.291\/0001-67/.test(fada.regras('Mogi')));
  assert.ok(/retirada na loja Mooca/.test(fada.regras('Paulista')));
  assert.ok(/#mooca/.test(fada.regras('Mooca')));

  // montarMensagens: começa com user, junta papéis repetidos, marca atendente
  const m = fada.montarMensagens([{ role: 'fada', texto: 'oi' }, { role: 'cliente', texto: 'a' }, { role: 'cliente', texto: 'b' }, { role: 'atendente', texto: 'pode deixar' }]);
  assert.equal(m[0].role, 'user'); assert.equal(m[0].content[0].text, 'a\nb'); assert.ok(/\[atendente da loja\]/.test(m[1].content[0].text)); assert.equal(m[m.length - 1].role, 'user');

  // IA simulada: 1ª chamada usa ferramenta registrar_pedido, 2ª responde texto
  const chamadas = [];
  let roteiro = [];
  const iaFalsa = { messages: { create: async (req) => { chamadas.push(req); return roteiro.shift(); } } };
  const enviados = [];
  bot._set({ anthropic: iaFalsa, enviar: async (inst, phone, msg) => { enviados.push({ inst, phone, msg }); return `MSG${enviados.length}`; } });

  // Número fora da lista de teste: guarda a conversa mas não responde
  await bot.receber({ instanceId: 'INST_MOOCA', phone: '5511911112222', text: { message: 'oi' }, senderName: 'Ana', type: 'ReceivedCallback' });
  await espera(50);
  assert.equal(enviados.length, 0); assert.equal(C.obter('Mooca', '5511911112222').mensagens.length, 1);

  // Número de teste na Mooca: Fada registra pedido e responde pela instância da Mooca
  roteiro = [
    { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu1', name: 'registrar_pedido', input: { tipo: 'pedido', cliente: 'Glaucia Sirquera', itens: [{ descricao: 'Bolo Brigadeiro (5C)', quantidade: 2, unidade: 'kg', preco_unitario: 98 }], data: '28/11/2026', horario: '15h00', retirada: 'retirada' } }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Prontinho! Pedido registrado ✨' }] },
  ];
  await bot.receber({ instanceId: 'INST_MOOCA', phone: '5511994838998', text: { message: 'quero 2kg de brigadeiro sábado 15h, pode confirmar' }, senderName: 'Glau', type: 'ReceivedCallback' });
  await bot.receber({ instanceId: 'INST_MOOCA', phone: '5511994838998', text: { message: 'meu nome é Glaucia Sirquera' }, type: 'ReceivedCallback' });
  await espera(80);
  assert.equal(chamadas.length, 2, 'duas mensagens seguidas = uma resposta');
  assert.ok(chamadas[0].system[1].text.includes('CARDÁPIO DA FADA FARINHA MOOCA'));
  assert.equal(chamadas[0].messages[0].content[0].text, 'quero 2kg de brigadeiro sábado 15h, pode confirmar\nmeu nome é Glaucia Sirquera');
  assert.equal(enviados.length, 1); assert.equal(enviados[0].inst, 'INST_MOOCA');
  const ped = P.listar({ loja: 'Mooca', situacao: 'pedido' });
  assert.equal(ped.length, 1); assert.equal(ped[0].total_estimado, 196); assert.equal(ped[0].para, '28/11/2026 às 15h00'); assert.ok(/^FF-MOOCA-\d{6}-GLAUCIA-/.test(ped[0].id));
  assert.equal(ped[0].origem, 'whatsapp_ia');

  // O eco da própria mensagem da Fada (fromMe) não pausa
  await bot.receber({ instanceId: 'INST_MOOCA', phone: '5511994838998', fromMe: true, messageId: 'MSG1', text: { message: 'Prontinho! Pedido registrado ✨' }, type: 'ReceivedCallback' });
  assert.equal(C.pausada(C.obter('Mooca', '5511994838998')), false);

  // A atendente responde pelo celular: Fada pausa e não responde a próxima mensagem
  await bot.receber({ instanceId: 'INST_MOOCA', phone: '5511994838998', fromMe: true, messageId: 'HUMANO1', text: { message: 'Oi Glau, aqui é a Lia, já anotei!' }, type: 'ReceivedCallback' });
  const conv = C.obter('Mooca', '5511994838998');
  assert.equal(C.pausada(conv), true); assert.equal(conv.mensagens.slice(-1)[0].role, 'atendente');
  await bot.receber({ instanceId: 'INST_MOOCA', phone: '5511994838998', text: { message: 'obrigada!' }, type: 'ReceivedCallback' });
  await espera(50);
  assert.equal(chamadas.length, 2);
  // #fada religa
  await bot.receber({ instanceId: 'INST_MOOCA', phone: '5511994838998', fromMe: true, messageId: 'H2', text: { message: '#fada' }, type: 'ReceivedCallback' });
  assert.equal(C.pausada(conv), false);

  // Chamar atendente: pausa e avisa o número de alerta da loja
  roteiro = [
    { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu2', name: 'chamar_atendente', input: { motivo: 'reclamação', resumo: 'bolo chegou amassado' } }] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Sinto muito! Uma pessoa da equipe já vai falar com você 💖' }] },
  ];
  await bot.receber({ instanceId: 'INST_MOOCA', phone: '5511994838998', text: { message: 'meu bolo chegou amassado' }, type: 'ReceivedCallback' });
  await espera(80);
  assert.ok(enviados.some((e) => e.phone === '5511900000000' && /Fada pediu ajuda/.test(e.msg)));
  assert.ok(enviados.some((e) => e.phone === '5511994838998' && /equipe/.test(e.msg)));
  assert.equal(C.pausada(conv), true);

  // Mensagem do cardápio na Mogi: registra na Central e a Fada recebe o aviso do sistema
  C.retomar(C.obter('Mogi', '5511994838998'));
  roteiro = [{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Recebi seu orçamento! Quer confirmar? 🧚' }] }];
  const msgCard = `*🟡 SÓ ORÇAMENTO · ainda não é pedido*\n*Orçamento Nº FF-MOGI-261123-GLAUCIA-ABC*\nCliente: Glaucia · (11) 99483-8998 · enviado em 23/11/2026 10h00\n*Loja: Fada Farinha Mogi das Cruzes*\n\n• Bolo Brigadeiro — 2 kg × R$ 98,00/kg = R$ 196,00\n\n*Total estimado: R$ 196,00*\n\nPara: 30/11/2026 às 14h00\nRetirada na loja`;
  await bot.receber({ instanceId: 'INST_MOGI', phone: '5511994838998', text: { message: msgCard }, type: 'ReceivedCallback' });
  await espera(80);
  assert.equal(P.listar({ loja: 'Mogi das Cruzes' }).length, 1);
  const ultima = chamadas[chamadas.length - 1];
  assert.ok(/registrada na Central como ORÇAMENTO nº FF-MOGI-261123-GLAUCIA-ABC/.test(JSON.stringify(ultima.messages)));
  assert.ok(ultima.system[0].text.includes('sinal de 50%'));

  // Grupos e status são ignorados
  const n = chamadas.length;
  await bot.receber({ instanceId: 'INST_MOGI', phone: '120363', isGroup: true, text: { message: 'oi' } });
  await espera(30); assert.equal(chamadas.length, n);

  // BOT_IA desligado para instância desconhecida
  await bot.receber({ instanceId: 'OUTRA', phone: '5511994838998', text: { message: 'oi' } });
  await espera(30); assert.equal(chamadas.length, n);

  console.log('ok: testes da Fada passaram');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

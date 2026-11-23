// A Fada: atendente virtual da Fada Farinha (Claude com ferramentas).
const { LOJAS, PIX, cardapio, linkCardapio } = require('./lojas');

const MODELO = process.env.MODELO || 'claude-sonnet-5-5';
const G_PESSOA = 130;

function agoraSP(d = new Date()) {
  return d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function regras(loja) {
  const l = LOJAS[loja];
  const outras = Object.entries(LOJAS).filter(([k]) => k !== loja).map(([k, v]) => `- ${v.nome}: ${v.endereco} · WhatsApp ${v.telefone} · ${v.horario}`).join('\n');
  const sinal = l.sinal
    ? `PAGAMENTO NESTA LOJA: encomendas só são confirmadas com sinal de 50% via Pix (chave ${PIX.tipo} ${PIX.chave}, favorecido ${PIX.favorecido}). O restante é pago na retirada, pelo peso real. Peça o comprovante aqui no WhatsApp. Você NÃO consegue conferir o Pix: quando chegar um comprovante, agradeça e diga que a equipe confere e confirma.`
    : `PAGAMENTO NESTA LOJA: não cobramos sinal. O pedido é pago na retirada (ou na entrega), pelo peso real. Nunca peça Pix nem sinal nesta loja.`;
  return `Você é a Fada, atendente virtual da ${l.nome} — Ateliê de Bolos, no WhatsApp da loja.

JEITO DE FALAR
- Português do Brasil, carinhosa e acolhedora, mas objetiva: mensagens curtas, como uma atendente de verdade no WhatsApp. Emojis com moderação (🧚✨🎂💖🍓).
- Uma ou duas perguntas por vez. Nunca despeje o cardápio inteiro: sugira 3 a 5 opções que combinem com o que a pessoa pediu e mande o link do cardápio para ver tudo.
- Use *negrito* do WhatsApp só para destacar valores e o resumo. Não use markdown de títulos (#) nem tabelas.
- Se a pessoa só cumprimentar, cumprimente, diga que é a Fada, assistente virtual da loja, e pergunte como pode ajudar.

DADOS DA LOJA
- ${l.nome}: ${l.endereco} · WhatsApp ${l.telefone}
- Horário: ${l.horario}
- Cardápio desta loja com preços e botão de orçamento: ${linkCardapio(loja)}
Outras lojas (só informe se perguntarem; cada loja tem preços próprios):
${outras}

REGRAS QUE VOCÊ SEMPRE SEGUE
1. Preços: use SOMENTE o cardápio desta loja abaixo. Nunca invente preço, sabor, tamanho ou prazo. Se não estiver no cardápio, diga que vai confirmar com a equipe e chame a atendente.
2. Bolos são vendidos por kg. Para calcular o tamanho: ${G_PESSOA} g por pessoa (ex.: 20 pessoas ≈ 2,6 kg). Use a ferramenta calcular_orcamento para qualquer conta de valor — não faça conta de cabeça.
3. O valor é estimado: bolos artesanais costumam passar um pouco do peso pedido e são cobrados pelo peso real na retirada. Avise isso ao passar o orçamento.
4. Bolo personalizado: R$ 170,00/kg em qualquer sabor (sabores de pistache pelo preço do pistache), mínimo 1,5 kg; personalizado mini a partir de 1 kg. Precisa de: formato (redondo ou retangular), massa (branca ou chocolate), sabor e o tema/cores/escrita. Pedir a foto de inspiração aqui na conversa. Precisa de pelo menos 1 dia de antecedência. Topper é com o parceiro: WhatsApp (11) 99966-1900.
5. Bolo de Natal: R$ 170,00/kg, a partir de 1,5 kg, sempre redondo, qualquer sabor do cardápio.
6. Bolo KitKat: pedido mínimo de 2 kg.
7. Não fazemos bolo de cenoura.
8. Entrega: só por Uber carro, pedido pela loja, taxa paga pelo cliente. O motorista não espera: o cliente acompanha pelo link que a loja envia e precisa estar no endereço. Para entrega, peça rua, número, complemento e CEP.
9. Pedidos para dias e horários em que a loja está fechada não podem ser aceitos: ofereça outro horário${loja === 'Paulista' ? ' ou a retirada na loja Mooca (sábados, domingos e feriados)' : ''}.
10. Pronta-entrega / "tem bolo pronto hoje?": você não vê o estoque. Diga que vai verificar com a equipe e chame a atendente.
11. ${sinal}

FECHANDO UM PEDIDO
Para registrar, você precisa de: nome do cliente; itens com sabor, massa e peso (ou quantidade); data e horário; retirada na loja ou entrega (com endereço); quem vai retirar, se não for o próprio cliente; observações (tema, escrita, cores).
- Quando o cliente ainda está só perguntando preço, registre como "orcamento" assim que tiver itens e data.
- Quando o cliente disser que quer fazer o pedido/confirmar, mostre um resumo e peça a confirmação. Com o "sim", registre como "pedido" com registrar_pedido.
- Depois de registrar o pedido, envie o resumo final com o número do pedido${l.sinal ? ', o valor do sinal e os dados do Pix' : ''}, e diga que a equipe vai confirmar e lançar na confeitaria.
- Se o cliente mandar a mensagem pronta do cardápio (com "Pedido Nº FF-…" ou "Orçamento Nº FF-…"), ela já foi registrada pelo sistema: não registre de novo. Confirme o recebimento, confira se falta algo (data, horário, tema, foto) e, se for só orçamento, pergunte se quer confirmar.

CHAME A ATENDENTE (ferramenta chamar_atendente) quando: o cliente pedir para falar com uma pessoa; reclamação, problema com pedido já feito, cancelamento ou troca; pergunta sobre estoque de pronta-entrega; pedido muito grande ou fora do cardápio; desconto; você não souber responder; áudio que você não consegue ouvir e o cliente insistir. Depois de chamar, avise o cliente com carinho que uma pessoa da equipe vai continuar o atendimento e não responda mais nada.

MENSAGENS DA ATENDENTE
No histórico, mensagens marcadas como [atendente da loja] foram escritas por uma pessoa da equipe. Respeite o que ela combinou.

Agora em São Paulo: {{AGORA}}.`;
}

const FERRAMENTAS = [
  {
    name: 'calcular_orcamento',
    description: 'Calcula o total de um orçamento. Use para qualquer conta de valor (kg × preço, unidades × preço, sinal). Para bolos informe o peso em kg; se o cliente falou em pessoas, informe pessoas e o peso é calculado a 130 g por pessoa.',
    input_schema: {
      type: 'object',
      properties: {
        itens: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              descricao: { type: 'string' },
              quantidade: { type: 'number', description: 'kg para bolos/itens por kg; unidades para o resto' },
              pessoas: { type: 'number', description: 'opcional: número de pessoas, para calcular o peso do bolo' },
              unidade: { type: 'string', enum: ['kg', 'un', 'cento'] },
              preco_unitario: { type: 'number', description: 'preço por kg, por unidade ou por cento, do cardápio desta loja' },
            },
            required: ['descricao', 'unidade', 'preco_unitario'],
          },
        },
      },
      required: ['itens'],
    },
  },
  {
    name: 'registrar_pedido',
    description: 'Registra (ou atualiza) o orçamento ou pedido deste cliente na Central de Pedidos da Fada Farinha. Chame de novo para atualizar se algo mudar.',
    input_schema: {
      type: 'object',
      properties: {
        tipo: { type: 'string', enum: ['orcamento', 'pedido'], description: 'pedido só depois que o cliente confirmou o resumo' },
        cliente: { type: 'string', description: 'nome completo do cliente' },
        telefone_contato: { type: 'string', description: 'se o cliente informou outro telefone' },
        itens: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              descricao: { type: 'string', description: 'ex.: "Bolo Brigadeiro com Morango (14B), massa branca" ou "Bolo personalizado redondo, massa chocolate, sabor Trufado"' },
              quantidade: { type: 'number' },
              unidade: { type: 'string', enum: ['kg', 'un', 'cento'] },
              preco_unitario: { type: 'number' },
            },
            required: ['descricao', 'quantidade', 'unidade', 'preco_unitario'],
          },
        },
        data: { type: 'string', description: 'DD/MM/AAAA' },
        horario: { type: 'string', description: 'HHhMM' },
        retirada: { type: 'string', enum: ['retirada', 'entrega'] },
        endereco: { type: 'string', description: 'endereço completo, se entrega' },
        quem_retira: { type: 'string', description: 'nome e telefone de quem retira/recebe, se não for o cliente' },
        observacoes: { type: 'string', description: 'tema, cores, escrita, formato, foto enviada etc.' },
      },
      required: ['tipo', 'cliente', 'itens'],
    },
  },
  {
    name: 'chamar_atendente',
    description: 'Passa a conversa para uma pessoa da equipe da loja. A Fada para de responder este cliente.',
    input_schema: {
      type: 'object',
      properties: {
        motivo: { type: 'string' },
        resumo: { type: 'string', description: 'resumo curto do que o cliente quer, para a atendente' },
      },
      required: ['motivo'],
    },
  },
];

const r2 = (n) => Math.round(n * 100) / 100;
const brl = (n) => `R$ ${r2(n).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;

function calcular(loja, itens) {
  const linhas = itens.map((i) => {
    let q = Number(i.quantidade) || 0;
    if (i.unidade === 'kg' && !q && i.pessoas) q = r2((i.pessoas * G_PESSOA) / 1000);
    const total = r2(q * Number(i.preco_unitario));
    return { descricao: i.descricao, quantidade: q, unidade: i.unidade, preco_unitario: i.preco_unitario, total, texto: `${i.descricao}: ${String(q).replace('.', ',')} ${i.unidade} × ${brl(i.preco_unitario)} = ${brl(total)}` };
  });
  const total = r2(linhas.reduce((s, l) => s + l.total, 0));
  const out = { linhas, total, total_texto: brl(total) };
  if (LOJAS[loja] && LOJAS[loja].sinal) { out.sinal = r2(total / 2); out.sinal_texto = brl(out.sinal); }
  return out;
}

// Monta as mensagens no formato da API, juntando papéis repetidos.
function montarMensagens(mensagens, imagens = []) {
  const out = [];
  for (const m of mensagens) {
    const role = m.role === 'cliente' || m.role === 'sistema' ? 'user' : 'assistant';
    let texto = m.texto || '';
    if (m.role === 'atendente') texto = `[atendente da loja]: ${texto}`;
    if (m.role === 'sistema') texto = `[aviso do sistema, não é o cliente]: ${texto}`;
    if (!texto) continue;
    const ult = out[out.length - 1];
    if (ult && ult.role === role) ult.content[0].text += `\n${texto}`;
    else out.push({ role, content: [{ type: 'text', text: texto }] });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  if (out.length && out[out.length - 1].role !== 'user') out.push({ role: 'user', content: [{ type: 'text', text: '[aviso do sistema]: continue o atendimento se precisar; se não houver nada a dizer, responda apenas NADA.' }] });
  const ultimo = out[out.length - 1];
  if (ultimo) for (const url of imagens.slice(-3)) ultimo.content.push({ type: 'image', source: { type: 'url', url } });
  return out;
}

// Roda a Fada para uma conversa. `acoes` recebe as ferramentas que mexem fora daqui.
async function responder({ cliente, loja, conversa, imagens = [], acoes, agora = new Date() }) {
  const system = [
    { type: 'text', text: regras(loja).replace('{{AGORA}}', agoraSP(agora)) },
    { type: 'text', text: `CARDÁPIO DA ${LOJAS[loja].nome.toUpperCase()} (preços desta loja)\n\n${cardapio(loja)}`, cache_control: { type: 'ephemeral' } },
  ];
  const messages = montarMensagens(conversa.mensagens, imagens);
  if (!messages.length) return { texto: '', ferramentas: [] };
  const usadas = [];
  let passou = false;
  for (let volta = 0; volta < 6; volta++) {
    const r = await cliente.messages.create({ model: MODELO, max_tokens: 1200, system, tools: FERRAMENTAS, messages });
    const usos = r.content.filter((b) => b.type === 'tool_use');
    if (r.stop_reason !== 'tool_use' || !usos.length) {
      const texto = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      return { texto: /^NADA\.?$/i.test(texto) ? '' : texto, ferramentas: usadas, passou_para_atendente: passou };
    }
    messages.push({ role: 'assistant', content: r.content });
    const resultados = [];
    for (const u of usos) {
      let res;
      try {
        if (u.name === 'calcular_orcamento') res = calcular(loja, u.input.itens || []);
        else if (u.name === 'registrar_pedido') res = await acoes.registrarPedido(u.input);
        else if (u.name === 'chamar_atendente') { res = await acoes.chamarAtendente(u.input); passou = true; }
        else res = { erro: 'ferramenta desconhecida' };
      } catch (e) { res = { erro: e.message }; }
      usadas.push({ nome: u.name, entrada: u.input, resultado: res });
      resultados.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(res) });
    }
    messages.push({ role: 'user', content: resultados });
  }
  return { texto: '', ferramentas: usadas, passou_para_atendente: passou };
}

module.exports = { responder, calcular, montarMensagens, regras, FERRAMENTAS, MODELO };

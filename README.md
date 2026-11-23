# Fada Farinha Bot · Atendimento e Central de Pedidos

Servidor no Railway que recebe o WhatsApp das lojas (Mogi, Mooca, Paulista) pela Z-API.

## O que faz
- **Fada (atendimento com IA)**: responde os clientes de cada loja com o cardápio e os preços daquela loja
  (`cardapio/*.txt`), calcula orçamentos (130 g por pessoa), registra orçamentos e pedidos na Central,
  pede sinal via Pix só na Mogi e passa a conversa para a equipe quando precisa.
  - Junta mensagens seguidas do cliente e responde uma vez.
  - **Atendente assume**: quando alguém da loja responde o cliente pelo celular/WhatsApp Web, a Fada fica quieta
    naquela conversa por `PAUSA_ATENDENTE_HORAS` (padrão 4 h). Escrever `#fada` na conversa religa; `#fada off` desliga.
  - **Chamar atendente**: reclamação, estoque de pronta-entrega, desconto, pedido fora do cardápio etc. A Fada avisa
    o cliente, para de responder por 24 h e manda alerta no número/grupo de `ALERTAS_LOJAS`.
  - Fotos vão para a IA (inspiração, comprovante); áudio ela pede para escrever ou chama a equipe.
- **Central de Pedidos**: mensagens do cardápio ("✅ PEDIDO CONFIRMADO" / "🟡 SÓ ORÇAMENTO") e pedidos fechados
  pela Fada ficam numa lista única (`origem: whatsapp_ia` nos da Fada). As comandas no ControleNaMão são criadas
  pelo Claude, de hora em hora, pelo Chrome da Glau.

## Endpoints (cabeçalho `x-api-key: CENTRAL_TOKEN`)
- `GET /pedidos?loja=&situacao=&desde=` · `PATCH /pedidos/:id` (`situacao`, `comanda`, `sinal_conferido`, …)
- `GET /conversas?loja=&desde=` · `POST /conversas/:loja/:telefone/pausar|retomar`
- `POST /simular` `{"loja":"Mooca","telefone":"teste1","texto":"oi","reiniciar":true}` testa a Fada sem enviar nada
- `GET /status` mostra lojas conectadas e o modo da IA (sem tokens)

## Variáveis no Railway
| Variável | Exemplo | Para quê |
| --- | --- | --- |
| `ZAPI_LOJAS` | `{"ID_MOGI":{"loja":"Mogi","token":"…"},"ID_MOOCA":{"loja":"Mooca","token":"…"}}` | conexão Z-API de cada loja (ID e token da instância) |
| `ZAPI_CLIENT_TOKEN` | | token de segurança da conta Z-API |
| `ANTHROPIC_API_KEY` | | chave da IA |
| `BOT_IA` | `off` · `teste` · `on` | `teste` só responde os números de `BOT_IA_TESTE_NUMEROS` |
| `BOT_IA_TESTE_NUMEROS` | `5511994838998` | números (com DDI) que a Fada atende no modo teste |
| `BOT_IA_LOJAS` | `Mogi,Mooca,Paulista` | lojas onde a Fada responde |
| `ALERTAS_LOJAS` | `{"Mogi":"5511…","Mooca":"…"}` | para onde vai o aviso "Fada pediu ajuda" |
| `PAUSA_ATENDENTE_HORAS` | `4` | quanto tempo a Fada fica quieta depois que a atendente responde |
| `CENTRAL_TOKEN` | uma senha longa | protege os endpoints |
| `DATA_DIR` | `/data` | volume do Railway (pedidos.json e conversas.json) |
| `MODELO` | `claude-sonnet-5-5` | modelo da IA |

Formato antigo (`INSTANCIAS_LOJAS` + `ZAPI_INSTANCE`/`ZAPI_TOKEN`) continua funcionando.
Na Z-API, ligue em cada instância os webhooks **Ao receber** e **Ao enviar** (para a Fada perceber quando a atendente responde)
apontando para `https://SEU-APP.up.railway.app/webhook`.

## Cardápio
`cardapio/mogi.txt`, `mooca.txt`, `paulista.txt` são o texto do cardápio digital de cada loja (com os preços).
Quando o cardápio mudar, gere de novo e faça o deploy.

## Testes
`npm test`

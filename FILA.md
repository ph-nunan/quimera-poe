# Fila do Quimera

O que já foi pedido e ainda não foi feito, na ordem combinada. Cada item tem o que precisa
existir para estar pronto.

---

## 1. Aba Build: Sync com o PoB (Fase 2)
- Botão **Sync**: puxa o personagem para o PoB (sem abrir o PoB) e mostra os poucos stats que
  mais importam: dano de cada habilidade principal (ex.: Ice Shot, Snipe), vida, resistências,
  Spirit e atributos.
- Seta de **quanto subiu ou caiu** desde o último sync.
- Avisos claros quando algo falha: login caiu, falta atributo, resistência abaixo de 75.

## 2. Importar build por link
- Campo **Link** + botão **Importar** (pobb.in, poe.ninja, Maxroll, código do PoB).
- Ao importar: mensagem clara de que deu certo, e o Sync roda sozinho na primeira vez.
- A build importada vira a **referência**: o Sync, o Ctrl+F e a aba Compra medem contra ela.
- Cada amigo importa a build que segue (não fica preso à do Fubgun).

## 3. Configurações para quem baixar
- Conectar a **própria conta do PoE** (para o Sync do PoB funcionar no PC dele).
- Conectar a **IA**: Claude (Anthropic) ou GPT (OpenAI).
- **Escolher o modelo** entre todos os disponíveis de cada um (ex.: Opus para o melhor
  resultado, Haiku ou o menor do GPT para gastar pouco). O padrão sugerido é o de melhor
  custo-benefício para cada tarefa.

## 4. Medidor de uso da IA (canto inferior esquerdo)
- Uma **bolinha com anel de progresso** no canto inferior esquerdo do painel aberto.
- Passando o mouse: quanto foi usado **na semana**, e quanto disso foi **só pelo Quimera**.

## 5. Mercado: Ctrl+D e Ctrl+F (Fase 3)
- **Ctrl+D** em cima do item: abre a aba Mercado com preços de itens parecidos.
- **Ctrl+F**: simula o item no PoB contra a build importada e dá o veredito
  **vale / não vale**, com o porquê.
- Quando ficar pronto, o Quimera substitui o Exiled Exchange (Ctrl+D passa a ser do Quimera).

## 6. Aba Compra: "o máximo que meu dinheiro melhora"
- Campos: **gold para taxa** e **quanto quero gastar** (exalted, chaos). Botão **Pesquisar**.
- O motor lê a build, vê o que falta (resistência, Spirit, vida, dano) e procura no mercado
  o conjunto de melhorias que **cabe no bolso**, incluindo o gold das taxas.
- **Inteligência de preço por espaço:** cada stat é mais barato em certos espaços (ex.: Spirit
  em amuleto e peitoral, resistência pura em anel e cinto). O motor reorganiza onde buscar cada
  stat para gastar menos, mesmo que isso troque mais de uma peça.
- Útil antes de chefe difícil: a pessoa trava e quer investir para garantir.
- **Resultado:** lista de itens com **imagem**, preço, taxa, e **o que ganha, o que perde e o
  que não muda** (dano, vida, cada resistência, atributos), tudo simulado no PoB.
- Botão **Comprar**: abre o navegador numa busca que mostra **só aquele item** (filtro exato),
  nunca uma lista com vários (evita comprar o errado).
- Botão **Comprei**: fica verde, e a aba Build começa um Sync sozinha (mostra que está
  carregando, sem atrapalhar); ao terminar, mostra os stats novos com as setas de variação.

## 7. Ao vivo (Fase 4)
- Um botão tira **print da tela** e a IA conectada entende o que está ali: árvore de passivas,
  inventário, baú, ícones e itens.
- Diz se você está upando certo pela build importada e o que fazer agora.
- Só roda quando você aperta. Usa o modelo escolhido nas configurações.

---

## Regras que valem para tudo
- Só lê tela, log do jogo e texto copiado do item. **Não automatiza ações** nem lê a memória do
  jogo (regra da GGG).
- Todo item sugerido passa pela **simulação no PoB** antes de aparecer.
- Sempre mostra a **taxa em gold** junto do preço.
- Arte própria, sem assets da GGG.

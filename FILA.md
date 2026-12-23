# Fila do Quimera

## Feito na 0.2.0 (falta testar no jogo, um por um)
| # | O quê | Como testar |
|---|---|---|
| 1 | **Abas com ícone:** Campanha (padrão), Build, Rebuild, Mercado, Ao vivo + engrenagem de Ajustes | Abrir o painel e passar por todas |
| 2 | **Sync automático a cada 10 min** + botão Sync, com variação desde o último | Trocar um item e esperar / apertar Sync |
| 3 | **Importar referência**: link do pobb.in, código do PoB ou os arquivos `.build` do jogo | Build → Importar → ver a confirmação |
| 4 | **Rebuild**: marcos por nível, ✔ no que você já tem igual ou melhor, passar o mouse mostra o seu item, alerta se passou do nível e não fez | Aba Rebuild |
| 5 | **Preparo para chefe** dentro de cada passo de chefe: resistência na penalidade do ato, vida (meta HC estimada), tipo de defesa, gemas no máximo, frascos | Campanha → passo com etiqueta CHEFE |
| 6 | **Ctrl+D** (preço) e **Ctrl+F** (vale para mim?) só quando o jogo está em foco | Mouse num item no jogo |
| 7 | **Compra por orçamento** com imagem, ganha/perde/igual, Comprar (só aquele item) e Comprei (fica verde e faz Sync) | Mercado → Pesquisar |
| 8 | **Ao vivo**: print da tela lido pela IA escolhida | Ao vivo → Ler minha tela |
| 9 | **Ajustes**: PoB, personagem, Spirit de missões, IA (plano Claude, chave Anthropic ou OpenAI), modelo, limite | Engrenagem |
| 10 | **Anel de uso de IA** no canto, com o gasto só do Quimera | Passar o mouse |

## Ainda na fila
- Desligar o **Exiled Exchange** depois de confirmar que o Ctrl+D do Quimera funciona (os dois usam Ctrl+D).
- Tipos de dano confirmados para os chefes perigosos que ainda não têm (hoje: chefes finais de cada ato + Viper).
- Compra: buscar também por Spirit e dano quando faltar (hoje busca resistência e vida).

## Regras que valem para tudo
- Só lê tela, log do jogo e texto copiado do item. **Não automatiza ações** nem lê a memória do
  jogo (regra da GGG). Uma tecla = uma ação.
- Todo item sugerido passa pela **simulação no PoB** antes de aparecer.
- Sempre mostra a **taxa em gold** junto do preço.
- Respeita o limite de consultas do site de trade (lê o limite que o próprio site informa).
- Arte própria, sem assets da GGG.

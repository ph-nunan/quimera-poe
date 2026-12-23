# Quimera

Overlay para Path of Exile 2: campanha, build (PoB), rebuild por nível, mercado e IA num lugar só.

## Como usar
1. Abra o `Quimera-x.y.z.exe` (ou `npm start` / **Abrir Quimera.vbs** no código).
2. No jogo, **Shift+Espaço** mostra ou esconde a garra. Clique na garra para abrir o painel.
3. **Esc** esconde. A engrenagem no topo abre os **Ajustes**.

O jogo precisa estar em **tela cheia em janela** (Windowed Fullscreen) para o overlay aparecer por cima.

## Abas
| Aba | Para quê | De onde vem |
|---|---|---|
| ⚔ **Campanha** (abre nela) | Para onde ir em cada ato, o que é obrigatório, buff permanente, e o **preparo para cada chefe** | Log do jogo + Sync |
| 📜 **Build** | Como você está agora: dano por habilidade, vida, resistências, Spirit, com a variação desde o último Sync | Sync com o PoB (automático a cada 10 min) |
| 🔨 **Rebuild** | "Nível 22: o que fazer": habilidades, suportes, gemas, itens e árvore de cada marco da build que você segue | Referência importada × Sync |
| 💰 **Mercado** | **Ctrl+D** preço · **Ctrl+F** vale para mim? · **Compra por orçamento** | Trade oficial + PoB |
| 👁 **Ao vivo** | Um print da tela lido pela IA que você escolher | IA dos Ajustes |

Bolinha vermelha numa aba = tem alerta lá (marco atrasado, resistência baixa, chefe sem preparo).
O anel no canto de baixo mostra quanto o Quimera gastou de IA na semana.

## O que precisa no PC
| Item | Por quê |
|---|---|
| **Path of Building (PoE 2)** instalado e **logado na sua conta uma vez** | O Sync usa o login dele para ler o seu personagem |
| **Python 3.11+** com `pip install lupa` | O motor roda o PoB sem abrir a janela dele |
| Para a aba Ao vivo: **Claude Code** logado, **ou** uma chave da Anthropic/OpenAI | Você escolhe em Ajustes. As chaves ficam cifradas pelo Windows |

## Baixar
Pegue o `Quimera-x.y.z.exe` na página de **Releases** do GitHub. Não precisa instalar: é só abrir.

## Regras
- Só lê tela, log do jogo e o texto do item copiado. **Uma tecla = uma ação.** Não automatiza nada no jogo nem lê a memória dele.
- O Quimera **nunca compra**: o botão Comprar abre no navegador a busca só daquele item.
- Todo item sugerido passa pela simulação no PoB antes de aparecer.
- Arte própria, sem assets da GGG.

## Créditos
O motor usa arquivos do [Path of Building Community (PoE 2)](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2) (licença MIT): `motor/HeadlessWrapper.lua` e `motor/_SimpleGraphic.def.lua`.

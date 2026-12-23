# Quimera

Overlay para Path of Exile 2: campanha, build (PoB) e mercado num lugar só.

## Como usar
1. Dois cliques em **Abrir Quimera.vbs** (ou `npm start`).
2. No jogo, **Shift+Espaço** mostra ou esconde a garra. Clique na garra para abrir o painel.
3. **Esc** esconde.

O jogo precisa estar em **tela cheia em janela** (Windowed Fullscreen) para o overlay aparecer por cima.

## Onde ficam as coisas
| O quê | Onde |
|---|---|
| Seu progresso (checklist) | `dados/progresso.json` |
| Dados da campanha | `dados-campanha/campanha-1.0.json` |
| Área atual | lida do `Client.txt` do jogo (mesmo caminho do Exiled Exchange) |

## Fases
1. ✅ Campanha: checklist por ato, etiquetas, "você está aqui", progresso salvo
2. Build: botão Sync com o PoB (dano por habilidade, resistências, variação)
3. Mercado: Ctrl+D (preço) e Ctrl+F (vale para minha build?)
4. Ao vivo: print da tela lido pela IA (modelo barato, só quando apertar)

## Baixar
Pegue o `Quimera-x.y.z.exe` na página de **Releases** do GitHub. Não precisa instalar: é só abrir.

## Na fila
- **Importar build por link** (pobb.in, poe.ninja, Maxroll): colar o link, clicar em Importar, ver a confirmação. A build importada vira a referência de tudo (Sync, Ctrl+F)
- **Configurações para quem baixar:** conectar a própria conta do PoE (para o Sync do PoB) e escolher a IA (Claude ou GPT), sempre no modelo mais barato que resolve
- Fase 2 (Build), Fase 3 (Mercado) e Fase 4 (Ao vivo)

## Regras
Só lê tela, log e texto copiado do item. Não automatiza ações nem lê a memória do jogo.
Arte própria, sem assets da GGG.

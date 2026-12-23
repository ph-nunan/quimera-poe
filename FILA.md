# Fila do Quimera

## Feito na 0.3.x (falta testar no jogo)
| # | O quê | Como testar |
|---|---|---|
| 1 | **Correção grave da 0.2.0:** Ctrl+D, Ctrl+F e Compra recebiam o dado errado e falhavam | Ctrl+D / Ctrl+F num item |
| 2 | **Trade igual ao Exiled Exchange:** rede do navegador embutido (o site barrava o pedido antigo) + login opcional na GGG | Ajustes → Entrar no site da GGG |
| 3 | **Carteira com várias moedas** (＋ moeda), convertidas pelo poe.ninja; busca em "equivalente em exaltado" | Mercado → carteira → Pesquisar |
| 4 | **Compra:** a resistência em 75% vale para a compra inteira (um item pode tirar se outro repõe); quando não acha, diz por quê | Mercado → Pesquisar |
| 5 | **Rebuild:** só a fase atual abre e gera alerta; passadas = concluídas, futuras = trancadas; "O que faz" e "Por que" em cada coisa | Aba Rebuild |
| 6 | **Procurar no mercado** em cada item do Rebuild (abre o trade com os mods do guia, no seu nível) | Rebuild → item → 🔎 |
| 7 | **Arrastar** garra e painel; a posição fica salva | Arrastar e reabrir |
| 8 | **Ctrl+D = diagnóstico completo:** o que é, o que faz, missão (onde entregar, qual recompensa), sua build (PoB), preço e o que fazer | Ctrl+D em qualquer item |
| 9 | **Pesquisa "melhor opção para mim"** com evidências da internet × o guia, e Comprar/Comprei | Build → Pesquisar |
| 10 | **Sync offline (0.3.1):** se o servidor da GGG cair, usa o último personagem salvo e avisa | Build durante manutenção |
| 11 | **Métricas:** DPS, DPS com ailments, dano por golpe, ataques/s, crítico, acerto, eHP, maior golpe físico/elemental/caos, regeneração, evasão, sobra de resistência | Build |

## Feito na 0.3.3
| O quê | Como testar |
|---|---|
| **Rebuild compacto:** uma linha por coisa; detalhe e porquê no mouse | Aba Rebuild |
| **🎯 Melhor opção no mercado:** busca, simula tudo no PoB e mostra UM item, com ganha/perde e Comprar | Rebuild → item pendente |
| **Ctrl+D não trava mais no preço:** conserto na conta do limite + aviso de espera | Ctrl+D num item |
| **Entregas com lugar:** Shark Fin → Kaimana em NGAKANU etc. (0.3.2) | Campanha |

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

## Do feedback de 23/12 (ainda na fila)
- [ ] Juntar Build e Rebuild numa aba só, mais inteligente e objetiva
- [ ] "Como me reforçar agora": conselho por chefes do ato atual (forge, dano, defesa)
- [ ] Ctrl+D mais rápido (meta: sensação do Exiled Exchange)
- [ ] Reconfirmação antes de indicar gasto (ciclo de validação de dados)

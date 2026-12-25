# DiveReader

Leitor de PDF para estudo que roda no navegador, no computador e no celular. Tem grifos por cor
com nota, síntese por página, caderno, citação e referência na ABNT, fichamento em Markdown, busca no
documento e nas anotações de todos os livros, documentos recentes, sumário, leitura em voz alta,
Pomodoro e três temas. Depois da primeira visita funciona
sem internet e pode ser instalado como aplicativo pelo menu do navegador.

## Rodar

```bash
npm install
npm run dev      # desenvolvimento em http://localhost:5173
npm test         # testes
npm run build    # gera dist/
```

`npm test` não abre navegador. Para o zoom, que depende de toque e de layout, há três roteiros que usam
o Playwright se ele estiver instalado na máquina (não é dependência do projeto):

```bash
node tests/navegador/casos.mjs                       # casos difíceis, com aprovação por número
node tests/navegador/sorteio.mjs . 7 1000 tablet     # uso sorteado: semente, passos, aparelho
node tests/navegador/medir.mjs . medidas.json        # erro do foco, tempo por quadro, nitidez, memória
```

O primeiro argumento é a pasta do app: aponte para outra versão para comparar.

É JavaScript puro. O PDF.js 2.16.105 e o Lucide 0.460.0 estão em `vendor/`, copiados do npm sem
alteração e com as licenças.

## Publicar

O GitHub Pages serve a raiz do repositório, sem build: `index.html` carrega `src/js/app.js`
direto. O conteúdo de `dist/` também funciona em qualquer hospedagem estática, inclusive num
subcaminho.

**Antes de publicar uma mudança, rode `npm run sw` e faça commit do `sw.js`.** Ele leva a lista de
arquivos e hashes da versão. Sem isso, quem já usa o app continua na versão anterior. O `npm test`
falha quando o `sw.js` está desatualizado.

Quem está com o app aberto recebe o aviso "Versão nova disponível"; ao aceitar, ou ao fechar e abrir, a
troca acontece. Em `localhost` o service worker não é registrado, para não esconder as edições.

## Zoom

| Onde | O que faz |
| --- | --- |
| Pinça no celular ou no trackpad, Ctrl + roda | Zoom contínuo, preso ao ponto sob os dedos ou o cursor |
| Duplo toque | Enquadra a coluna tocada; de novo, volta ao ajuste. Num grifo, oferece removê-lo |
| Botões, Ctrl `+` / `−` | Degraus de 10% a 800%, a partir do centro da tela |
| Ctrl `0` | Volta ao ajuste em uso |
| Número do zoom | Menu: ajustar à largura, página inteira, tamanho real do papel (no computador) ou uma porcentagem |

A porcentagem é relativa à largura: **100% é a página na largura da tela**, em qualquer aparelho e
modo. O zoom fica guardado por livro, relativo ao ajuste em uso, como nas versões anteriores.

Tudo passa por `src/js/ui/zoomView.js`: durante o gesto só uma transformação muda, e no fim ela vira
layout no mesmo quadro. `src/js/services/pageRenderer.js` decide o que desenhar; em zoom alto, só a
região visível, na densidade da tela. No CSS, **toda medida dentro de `#pdf-viewer` precisa multiplicar
por `--zoom`**; uma margem fixa ali faz a página saltar ao soltar a pinça.

## Onde ficam os dados

Tudo fica no navegador de cada aparelho; nada é enviado para servidor.

| O quê | Onde |
| --- | --- |
| Grifos, notas, sínteses, dados do livro, página em que parou, lista de recentes, tema | `localStorage`, chaves `dr2_…` |
| Arquivos PDF dos últimos documentos (até 10 ou 500 MB) | IndexedDB, banco `divereader_db` |
| Arquivos do próprio app, para abrir sem internet | Cache Storage, `divereader-…` |

O backup em JSON leva a primeira linha da tabela, sem os PDFs. Limpar os dados do site no navegador
apaga tudo: exporte um backup antes. Se o navegador não conseguir guardar uma anotação, uma faixa
avisa e fica na tela até ela ser salva.

## Passar de um aparelho para o outro

Exporte o backup num aparelho e importe no outro; depois, o contrário. Importar **junta**, não
substitui, e mostra um resumo antes. Regras, por grifo e por síntese de página:

- o que só existe num lado permanece;
- se um lado já continha a edição do outro, fica a mais recente, sem depender do relógio;
- se os dois mudaram desde a última troca, os dois textos ficam no mesmo campo, separados por "Outra
  versão". Vale o mesmo para dados de antes da 3.1, que não dizem qual é o mais recente, a não ser
  que um texto seja a continuação do outro;
- grifo apagado sai do outro aparelho, a não ser que lá ele tenha sido editado sem saber da
  exclusão. Exclusões feitas antes da 3.1 não têm registro: o grifo volta se estiver no backup;
- importar o mesmo arquivo outra vez não muda nada, e "Desfazer" vale até a página ser recarregada.

Backups da 1.x, 2.0 e 3.0 entram pelas mesmas regras, e um backup da 3.1 abre na 3.0. O mesmo PDF com
nomes diferentes nos dois aparelhos conta como dois livros. Os detalhes estão em
`src/js/models/version.js` e `src/js/services/mergeService.js`.

## Citação

"Dados do livro", no Caderno, guarda autores, título, edição, local, editora, ano e a relação entre a
folha do PDF e a página impressa. "Copiar ABNT" e o fichamento seguem a NBR 10520:2023; a referência,
a NBR 6023:2018. As fontes consultadas estão no começo de `src/js/services/citationService.js`. A
referência é a do livro impresso: para livro obtido na internet, acrescente à mão o endereço e a data
de acesso.

# DiveReader

Leitor de PDF para estudo que roda no navegador, no computador e no celular. Tem grifos por cor
com nota, síntese por página, caderno, fichamento em Markdown, busca no documento, documentos
recentes, sumário, leitura em voz alta, Pomodoro e três temas. Depois da primeira visita funciona
sem internet e pode ser instalado como aplicativo pelo menu do navegador.

## Rodar

```bash
npm install
npm run dev      # desenvolvimento em http://localhost:5173
npm test         # testes
npm run build    # gera dist/
```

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

## Onde ficam os dados

Tudo fica no navegador de cada aparelho; nada é enviado para servidor.

| O quê | Onde |
| --- | --- |
| Grifos, notas, sínteses, página em que parou, lista de recentes, tema | `localStorage`, chaves `dr2_…` |
| Arquivos PDF dos últimos documentos (até 10 ou 500 MB) | IndexedDB, banco `divereader_db` |
| Arquivos do próprio app, para abrir sem internet | Cache Storage, `divereader-…` |

O backup em JSON leva a primeira linha da tabela, sem os PDFs. Limpar os dados do site no navegador
apaga tudo: exporte um backup antes.

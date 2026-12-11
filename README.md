# Amigo Oculto

Crie um sorteio com pelo menos três pessoas e compartilhe um link individual com cada participante. Não precisa de banco de dados.

## Como funciona

- Uma Netlify Function sorteia e gera um token individual com o nome do sorteio e o par daquele participante. A cifra de bloco AES-256-GCM autentica os dados e usa um nonce aleatório por token. A chave fica no servidor.
- O token fica no fragmento da URL (`#result/v1.…`). O navegador não o envia no endereço da página; o app o envia no corpo de um POST para obter o resultado. A resposta não é armazenada em cache.
- Quem tiver um link consegue ver aquele resultado, inclusive o organizador. Não há login, expiração automática ou revogação individual. Salve os links antes de sair da página.
- Links da versão com Supabase não funcionarão após a migração. Não apague o banco antigo para fazer o deploy. Se ainda houver sorteios em andamento que dependam dele, aguarde a conclusão antes de publicar. Trocar o valor do secret também invalida links criptografados já emitidos.

## Secret do servidor

No Netlify, configure a variável para o escopo **Functions** e para o contexto do deploy. Use um secret estável e de alta entropia (pelo menos 32 bytes de material aleatório, por exemplo, `openssl rand -hex 32`).

- Se já houver um secret privado apropriado disponível no runtime do Netlify, mantenha seu nome e valor. Aponte `SECRET_SANTA_KEY_ENV` para o **nome** da variável existente.
- Caso contrário, configure `SECRET_SANTA_SECRET` com um valor novo. Não use variáveis `VITE_*`, chaves públicas do Supabase ou credenciais de outro serviço. Secrets do GitHub Actions só chegam à Function se forem configurados no runtime do Netlify.
- Não coloque o secret no Git, no bundle do browser ou em `netlify.toml`.

Para validar um Deploy Preview, confirme que o secret também está disponível no contexto **Deploy Previews** (de preferência com um valor separado de produção). Alterações de ambiente só entram em vigor em um novo deploy.

## Desenvolvimento

Use Node.js 22.12+ ou 24 e, a partir da raiz:

```sh
npm ci
npm test
npm run build
```

Para testar no navegador, configure o secret em `.env` (ignorado pelo Git), instale a CLI do Netlify e rode `npm run netlify`. Abra a URL exibida pela CLI: o Vite sozinho não executa a função. Os links usam o endereço acessado, inclusive em previews.

O deploy continua usando `npm run build` e a pasta `dist` no Netlify.

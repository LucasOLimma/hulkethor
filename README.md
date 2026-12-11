# hulkethor — SaaS multi-motel

Etapa 1: login da equipe (Supabase Auth), saída, recuperação de senha e um painel
que mostra o motel e o perfil (Dono, Recepção ou Camareira) de quem está logado.

O banco já foi criado com [`supabase/01_base_multi_motel.sql`](supabase/01_base_multi_motel.sql).
**Não rode esse arquivo de novo.**

## Como rodar no seu computador

1. Instale o [Node.js](https://nodejs.org) 22 ou mais novo.
2. Na pasta do projeto, instale as dependências:
   ```bash
   npm install
   ```
3. Copie `.env.example` para `.env.local` e preencha os valores. Eles estão no painel do Supabase, em
   **Project Settings → API Keys**:
   - `NEXT_PUBLIC_SUPABASE_URL`: a URL do projeto.
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: a chave **publishable** (`sb_publishable_...`)
     ou a antiga **anon**. **Nunca** a `service_role`/secret. Se ela for colada por engano,
     o app se recusa a iniciar.
   - `NEXT_PUBLIC_SITE_URL`: `http://localhost:3000` enquanto testa no seu computador.

   O `.env.local` está no `.gitignore` e **não vai para o GitHub**.
4. No painel do Supabase, em **Authentication → URL Configuration**:
   - **Site URL**: `http://localhost:3000` (depois, o endereço real do site).
   - **Redirect URLs**: adicione `http://localhost:3000/auth/confirm`.
5. Inicie:
   ```bash
   npm run dev
   ```
   Depois abra http://localhost:3000.

## Publicar na internet (Vercel)

1. Em https://vercel.com, entre com a conta do GitHub e clique em **Add New → Project**.
2. Importe o repositório `hulkethor` (Framework: Next.js — detectado sozinho).
3. Em **Environment Variables**, cadastre:
   - `NEXT_PUBLIC_SUPABASE_URL` — URL do projeto Supabase
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — chave **publishable/anon**
   - `SUPABASE_SECRET_KEY` — chave secreta (**só servidor**; sem `NEXT_PUBLIC_`)
   - `NEXT_PUBLIC_SITE_URL` — o endereço final (ex.: `https://hulkethor.vercel.app`)
4. **Deploy**. A Vercel publica a branch de produção (por padrão, `main`).
5. No Supabase, **Authentication → URL Configuration**: troque o **Site URL** pelo endereço final e
   adicione em **Redirect URLs** `https://SEU-ENDERECO/auth/confirm` e `https://SEU-ENDERECO/auth/convite`
   (pode manter os de `localhost` para continuar testando no computador).

## Foto do login

A tela de login usa uma **fotografia real** em `public/login/suite.jpg` (horizontal, ~2400 px de
largura, JPG). Para trocar, substitua o arquivo. Use uma foto do próprio motel ou com licença de uso
comercial. Sem o arquivo, a tela mostra um fundo escuro neutro.

## Página pública do motel (clientes)

- `/m/[slug]` (sem login): nome, endereço e suítes ativas com preços; o cliente pede a reserva (data,
  horário, período, nome opcional, maioridade e consentimento) e recebe um código.
- O pedido entra como **"pendente"** (não bloqueia a suíte). A equipe vê em **Reservas → Pedidos** e
  confirma (com nova checagem de conflito) ou recusa.
- Requer `supabase/02_reservas_sem_conflito.sql` e `supabase/03_pagina_publica.sql` rodados no Supabase.
- Link "Ver página pública" em **Meu Motel**.

## Reservas (equipe)

- `/painel/[id]/reservas`: dono e recepção criam, editam (enquanto confirmada) e mudam a situação das
  reservas; camareira não tem acesso (mesma regra do banco). Não há exclusão (o banco não permite).
- Situações: confirmada → em andamento (chegada) / cancelada / não compareceu; em andamento → concluída (saída).
- Conflito de horário: recusa reserva que se sobreponha a outra confirmada ou em andamento na mesma suíte,
  com **30 min de limpeza** entre elas; pernoite vai até **12h do dia seguinte**
  (`src/lib/reservations.ts`: `CLEANING_MINUTES`, `OVERNIGHT_CHECKOUT`).
- Código único de 6 caracteres por reserva; valor sugerido pela tabela de preços da suíte; confirmação de
  maioridade obrigatória; cada ação vai para `audit_logs` (`log_audit`).
- Conflito também barrado **no banco** por `supabase/02_reservas_sem_conflito.sql` (regra de exclusão com
  as mesmas regras de horário), inclusive para duas pessoas salvando no mesmo instante. Se o banco recusar,
  o site mostra uma mensagem clara.

## Área do proprietário (multi-motel)

Fluxo: **login → Meus estabelecimentos (`/painel`) → painel do motel (`/painel/[id]`)**.

- `/painel`: cards com os estabelecimentos em que a pessoa é membro ativo (nome, suítes, situação,
  perfil). Sem números financeiros. Com um único estabelecimento vai direto ao painel;
  `/painel?lista=1` sempre mostra a lista. Sem nenhum, mostra como solicitar acesso.
- `/painel/[id]`: dashboard do motel (faturamento, reservas, clientes atendidos, suítes, ocupação,
  gráficos, suítes em destaque, reservas recentes, situação das suítes) e as páginas do menu:
  `suites`, `reservas`, `clientes`, `equipe`, `promocoes`, `relatorios`, `configuracoes`, `meu-motel`.
- **Segurança:** o ID no endereço nunca é confiado sozinho. `src/lib/motel-access.ts` (`requireMotel`)
  confere no banco, a cada requisição, se a pessoa é membro **ativo** daquele motel e com qual perfil;
  todas as consultas filtram pelo motel conferido e o banco ainda aplica o RLS. Sem acesso → 404.
- Perfis: recepção não vê Equipe/Promoções/Relatórios; camareira não vê reservas, faturamento e clientes
  (mesma regra do banco).
- Indicadores (nada inventado): faturamento = soma das reservas confirmadas, em andamento ou concluídas
  do período; clientes atendidos = reservas com chegada registrada ou concluídas; ocupação = suítes
  ocupadas agora ÷ suítes ativas. Clientes, Promoções e Relatórios aparecem como "Em desenvolvimento"
  porque o banco ainda não tem esses dados.

## Administração da plataforma (dono da plataforma)

- `/admin` (só para quem está em `platform_admins`; para os outros a página não existe). Requer
  `supabase/10_admin_plataforma.sql` e o passo final dele com o seu e-mail.
- **Cadastrar novo motel:** nome, endereço da página (`/m/...`, preenchido sozinho a partir do nome), endereço e CNPJ
  opcionais, e o e-mail do proprietário.
  - **Criar com senha** (padrão): a conta é criada na hora e a tela mostra a senha para passar ao proprietário; com
    "criar a própria senha no primeiro login" marcado, ele troca a senha ao entrar.
  - **Convite por e-mail:** o proprietário recebe o link para criar a senha.
  - Se o e-mail **já tem conta** (ex.: dono de outro motel), a mesma conta vira dona deste motel também; a senha dela não muda.
  - Se algo falhar (ex.: endereço de página repetido), a conta criada é desfeita: nada fica pela metade.
- **Motéis cadastrados:** lista de todos, com suítes, pessoas e donos.
- O link "Administração da plataforma" aparece em **Meus estabelecimentos** só para o dono da plataforma.
- Usa a chave secreta (`SUPABASE_SECRET_KEY`) só para criar a conta do proprietário, e só depois de o banco confirmar
  que quem pediu é dono da plataforma.

## Telas

| Endereço | O que faz |
|---|---|
| `/login` | Entrar com e-mail e senha. Se errar, a mensagem é sempre "E-mail ou senha incorretos." |
| `/esqueci-senha` | Envia o link de nova senha. A resposta é sempre a mesma, exista o e-mail ou não. |
| `/auth/confirm` | Destino do link do e-mail de recuperação. Valida o link e leva para `/redefinir-senha`. |
| `/auth/convite` | Destino do link do e-mail de convite. Abre a sessão e leva para `/redefinir-senha`. |
| `/redefinir-senha` | Criar a nova senha (só com sessão aberta). |
| `/painel` | Meus estabelecimentos (seleção do motel). |
| `/admin` | **Só para o dono da plataforma:** cadastrar motel + proprietário e ver todos os motéis. |
| `/painel/suites/[id do motel]` | Suítes do motel. Toda a equipe vê; **só o dono** cria, edita, ativa/desativa e exclui. |
| `/demo/suite-3d` | **Suíte demonstrativa em 3D** (pública, sem login): girar 360°, zoom, ângulos prontos, pontos de interesse, climas de luz. |
| `/painel/equipe/[id do motel]` | **Só para o dono:** convidar pessoas, trocar perfil, desativar/reativar. |

O botão **Sair** fica no painel.

## Estoque (Fase 1A)

- `/painel/[id]/estoque`. Requer `supabase/04_estoque.sql` rodado no Supabase (sem ele, a página avisa).
- Abas por perfil:
  | Aba | Dono | Recepção | Camareira |
  |---|---|---|---|
  | Saldos (com alertas) | ✔ (com custo médio e valor em estoque) | ✔ | ✔ (sem custos) |
  | Movimentar | entrada, saída (todas), enxoval | consumo, uso interno, enxoval | — |
  | Conferência | conta, **fecha** (ajusta) ou cancela | conta (sem ver o saldo do sistema) | — |
  | Histórico | ✔ com custo e **estorno** | ✔ | — |
  | Consumo (relatório 7/30/90 dias) | ✔ com custo | ✔ | — |
  | Cadastros (produtos, categorias, fornecedores) | ✔ | — | — |
- **Enxoval circula** (estoque → suítes → lavanderia → estoque) e só sai de vez por perda ou avaria.
- **Estoque negativo é permitido** e aparece como alerta. Alertas (negativo, abaixo do mínimo, vence em até
  15 dias, vencido) aparecem na aba Saldos e no **sininho** do painel.
- Toda movimentação passa por funções do banco (transação única, perfil conferido, chave anti-duplicidade).
  Nada é apagado: correções são estornos. Cada ação vai para `audit_logs`.

## Limpeza, kits e conta da hospedagem (Fase 1B)

- Requer `supabase/05_operacao.sql` rodado no Supabase. Sem ele, o resto do site funciona como antes e a Limpeza
  pede para ativar.
- **Limpeza** (`/painel/[id]/limpeza`, toda a equipe, pensada para o celular):
  - "Registrar saída" na reserva cria a tarefa sozinha; a recepção também pode pedir a limpeza de qualquer suíte.
  - A camareira inicia a limpeza, informa o consumo do frigobar e confirma a reposição do kit padrão.
  - Ela escolhe o estado da suíte (Tudo OK, Com observações ou Problema) e libera a suíte.
  - "Problema" deixa a suíte bloqueada até a recepção ou o dono resolver.
- **Dashboard:** a situação das suítes mostra também "Em limpeza" e "Com problema". O sininho avisa as suítes
  aguardando limpeza.
- **Suítes → Categorias e kit padrão** (só o dono): cada suíte tem uma categoria; cada categoria tem o kit reposto
  a cada limpeza.
- **Reservas → Conta da hospedagem** (reservas em andamento ou concluídas):
  - mostra a hospedagem e os consumos;
  - a recepção lança itens do frigobar, com baixa no estoque, ou outros itens com preço;
  - o consumo informado pela camareira entra sozinho;
  - o dono pode estornar, e o item volta ao estoque.

## Central de Turnos e caixa (Fase 1C)

- Requer `supabase/06_turnos_caixa.sql`. Sem ele, a saída da reserva funciona como antes.
- **Central de Turnos** (`/painel/[id]/turnos`, dono e recepção):
  - Números reais: suítes ocupadas, em limpeza e disponíveis; reservas de hoje e o previsto delas.
  - **Abertura:** só depois de conferir todos os itens da lista e informar o fundo de caixa. Mostra a passagem de
    plantão do turno anterior.
  - **Turno atual:** quem abriu, o caixa (fundo + dinheiro recebido + suprimentos − sangrias = dinheiro
    esperado), Pix e cartões, sangria e suprimento, e os recebimentos do turno.
  - **Fechamento** (quem abriu ou o dono): dinheiro contado, diferença (sobra ou falta) e passagem de plantão.
  - O dono vê o histórico de turnos com as diferenças e edita a lista de conferência.
- **Reservas:** "Registrar saída" fica na conta da hospedagem e **exige o pagamento** do total (pode dividir entre
  dinheiro, Pix, crédito e débito), com o turno aberto. Consumo informado depois da saída aparece como saldo e é
  recebido pela própria conta. Só o dono estorna pagamentos.

## Portal do cliente e Minha Reserva (Fase 2)

- Requer `supabase/07_portal_cliente.sql`. Sem ele, a página pública funciona como antes (sem fotos e sem celular).
- **Página pública** (`/m/[slug]`):
  - fotos reais de cada suíte (galeria) e os itens com ícones;
  - ao escolher a data, mostra os horários já ocupados da suíte, sem nenhum dado de hóspede;
  - o pedido pede o **celular com DDD**.
- **Minha Reserva** (`/m/[slug]/minha-reserva`):
  - o cliente entra com o **código + celular**, sem conta e sem senha;
  - vê a situação (aguardando, confirmada, cancelada…) e os detalhes;
  - cancela até o prazo definido pelo dono.
- **Painel:**
  - **Suítes** (só o dono): até 8 fotos por suíte, reduzidas no navegador para no máximo 1600 px em WebP, com
    "usar como capa" e apagar;
  - **Configurações:** prazo de cancelamento pelo cliente;
  - **Reservas:** celular do cliente visível para o dono e a recepção, e campo opcional na reserva feita pela
    equipe.

## Mapa ao vivo e previsão

- `/painel/[id]/mapa` (toda a equipe). Requer `supabase/08_mapa_ao_vivo.sql`.
- **Cores:**
  - 🔵 ocupada, com a saída prevista;
  - 🟡 em limpeza, com cronômetro e barra ("12 de ~30 min"; fica vermelho quando passa da média);
  - 🟢 pronta (mostra "reservada às 20:00" se houver reserva no dia);
  - 🔴 com problema;
  - cinza: desativada.
- **Previsão** (dono e recepção): quantas suítes estão prontas agora ou, se nenhuma, qual fica pronta primeiro e
  em quanto tempo, além das 3 próximas.
  - O cálculo usa o **tempo médio real de limpeza** de cada suíte nos últimos 30 dias: com 2 ou mais limpezas,
    a média da suíte; com menos, a média do motel; sem histórico, 30 min, e a tela avisa.
- **Atualização:** recebe as mudanças em tempo real (Supabase Realtime) e, por segurança, também se atualiza a
  cada 20 s e ao voltar para a aba.
- **Privacidade:** sem nome, código ou valor do hóspede, sem câmeras e sem sensores.

## Motel de demonstração (para apresentar o sistema)

Requer `supabase/11_motel_demonstracao.sql`. Sem ele, o botão simplesmente não aparece.

1. Entre como **proprietário** e abra **Meus estabelecimentos** (`/painel?lista=1`).
2. No fim da página, clique em **Criar motel de demonstração** e confirme. Leva alguns segundos.
3. O sistema cria um motel **separado**, chamado "Motel Demonstração", e abre o painel dele. Ele já vem com:
   suítes com fotos, produtos no estoque, kit padrão de cada categoria, reservas (passadas, de agora e futuras),
   limpezas e um turno fechado. Uma faixa dourada no topo lembra que os dados são fictícios.
4. **Para apagar:** dentro do motel de demonstração, vá em **Configurações → Apagar motel de demonstração**, digite
   `APAGAR` e confirme. Some tudo dele (inclusive as fotos). Dá para criar outro depois.

Seus motéis reais **não são alterados** em nenhum momento. As fotos (`public/demo/fotos`) são imagens da suíte 3D do
próprio projeto, não fotos de um motel real.

## Visualizador 3D (suíte demonstrativa realista)

- **Página:** `/demo/suite-3d` (pública). `?qualidade=rapida` força o modo leve.
- **Tecnologia:** Three.js (WebGL 2) + `three-gpu-pathtracer` (path tracing) + `three-mesh-bvh`.
  - Renderização rápida enquanto a câmera se move; **modo fotográfico** (path tracing com iluminação
    global, sombras suaves, reflexos reais e redução de ruído) quando a câmera para **dentro** da suíte.
  - Computador: modo fotográfico ligado por padrão. Celular: desligado por padrão (pode ser ligado).
- **Conteúdo:** modelos, texturas PBR e HDRI da Poly Haven (CC0, domínio público) em `public/suite3d`
  (ver `public/suite3d/CREDITOS.txt`), convertidos para WebP (~11 MB no total, carregados só nesta página).
  Cama, roupa de cama, cabeceira capitonê, cortinas e banheira são geometrias orgânicas feitas em código
  (`src/components/suite3d/realistic/geometry.ts`) em medidas reais.
- **Navegação:** órbita 360°, zoom, ângulos prontos (inclui **vista de cima**), pontos de interesse,
  climas de luz e **exploração em 1ª pessoa** (arrastar para olhar, tocar no chão para andar, W A S D).
- **Para chegar ao realismo de fotografia de um motel real:** substituir esta suíte por modelos `.glb`
  produzidos no Blender a partir do projeto/fotos do motel (o motor já carrega GLTF), ou usar o tour 360°
  com fotos reais (`src/components/suite3d/tour-engine.ts`).

## Suítes (etapa 3)

- Preços ficam em `suites.prices_cents` em **centavos**, um por período, com as mesmas chaves que
  `reservations.period` aceita: `{"3h": 9000, "6h": 12000, "12h": 16000, "pernoite": 19000}`.
  Período sem preço = a suíte não oferece aquele período.
- Itens ficam em `suites.items` (lista de textos).
- Tudo usa a chave pública; quem pode alterar é decidido pelo banco (regra `suites_write`: só dono).
- Suíte com reservas não pode ser excluída (o banco protege o histórico): desative-a.

## Equipe: criar acesso com senha

- Em **Equipe → Criar acesso com senha**, o dono cria a conta na hora, **sem enviar e-mail**: escolhe o e-mail,
  o perfil (Proprietário, Recepção ou Camareira) e a senha (ou clica em "Gerar"). A tela mostra os dados para
  passar à pessoa.
- **"Criar a própria senha no primeiro login"** vem marcado: a pessoa entra com a senha recebida e precisa criar
  uma só dela antes de usar o painel. A checagem fica no `proxy.ts` e no painel; a tela de login não muda.
- **Nova senha:** o dono define uma nova senha para quem esqueceu, e a pessoa cria a dela no próximo login.
  - Não vale para outro proprietário.
  - Não vale para quem também tem acesso a outro estabelecimento. Nesses casos, a pessoa usa
    "Esqueci minha senha".
- O convite por e-mail continua existindo. O servidor de e-mail grátis do Supabase envia poucos e-mails por hora.

## Equipe (etapa 2): configuração extra

1. Em `.env.local`, adicione a chave secreta **só para o servidor**:
   `SUPABASE_SECRET_KEY=sb_secret_...` (ou a antiga `service_role`). **Sem** `NEXT_PUBLIC_` na frente.
2. No Supabase, em **Authentication → URL Configuration → Redirect URLs**, adicione
   `http://localhost:3000/auth/convite` (destino do link do e-mail de convite).
   O modelo de e-mail padrão do Supabase funciona como está, sem editar nada.

A chave secreta é usada só em `src/lib/supabase/admin.ts` (marcado `server-only`) e só depois de o
banco confirmar que quem pediu é **dono ativo** do motel. Ela serve apenas para enviar o convite e para
mostrar o e-mail da equipe. O vínculo com o motel e o perfil são gravados com a sessão do dono e
conferidos pelas regras de RLS. Cada ação fica registrada em `audit_logs` via `log_audit`.

Limitação atual: não dá para convidar um e-mail que **já tem conta** (por exemplo, quem já trabalha em
outro motel).

## Como a segurança funciona

- **`src/proxy.ts`** roda antes de cada página. Ele renova a sessão e manda para o `/login` quem não está logado.
- Toda conversa com o Supabase acontece **no servidor** (Server Actions), com a chave pública. A única exceção é a tela da equipe, que usa a chave secreta (veja acima).
- Quem decide o que cada pessoa pode ver é o **banco** (RLS). A pessoa só lê a própria linha de
  `motel_members` e os motéis dos quais é membro **ativo**.

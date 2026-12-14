# PolyMesh

**PolyMesh é uma plataforma de criação 3D nativa para inteligência artificial. Através de MCP e Skills, permite que agentes de IA construam, editem e gerenciem modelos, ambientes, animações e projetos tridimensionais.**

## Objetivos

- Oferecer a agentes de IA ferramentas tipadas para criar e modificar cenas 3D.
- Manter projetos e objetos persistentes entre chamadas MCP.
- Conectar agentes compatíveis por MCP e orientar fluxos especializados com Skills.
- Disponibilizar um workspace web para visualizar projetos e acompanhar alterações.

## Arquitetura

- **Aplicação web:** Vite + TypeScript, landing page, dashboard, login por e-mail/OAuth do Supabase, guia de integrações MCP e visualizador Three.js.
- **MCP:** servidor TypeScript com o SDK oficial `@modelcontextprotocol/server`, transporte stdio, schemas Zod e limites de chamadas.
- **Engine:** documentos de projeto versionados; geometria Three.js; CSG por `three-bvh-csg`; armazenamento JSON local e adaptador Supabase.
- **Supabase/Lovable Cloud:** tabela `polymesh_projects`, isolamento por `auth.uid()`/RLS e publicação Realtime. A migração precisa ser aplicada no backend antes de usar persistência remota.
- **Skills:** seis guias `SKILL.md` em `skills/`. O host de IA deve disponibilizar os arquivos à sua própria integração; não há distribuição automática a partir do site.

## Funcionalidades implementadas

### Servidor MCP

O servidor expõe 23 ferramentas:

| Grupo | Ferramentas |
| --- | --- |
| Objetos | `create_object`, `delete_object`, `duplicate_object`, `get_object`, `list_objects`, `transform_object` |
| Geometria | `create_cube`, `create_sphere`, `create_cylinder`, `create_plane`, `create_torus` |
| Operações | `boolean_union`, `boolean_difference`, `boolean_intersection`, `extrude_geometry`, `bevel_edges` |
| Materiais | `create_material`, `apply_material`, `modify_material` |
| Projetos | `create_project`, `open_project`, `save_project`, `export_project` |

As entradas e saídas são validadas e estruturadas. As ferramentas persistem cada alteração e mantêm IDs, transformações, materiais, propriedades e histórico dos objetos. Há limites de frequência, tamanho de documento e complexidade de malha.

### Engine e visualizador

- Primitivas e malhas são armazenadas no documento do projeto.
- Booleanos executam CSG real em malhas; não são apenas mensagens de sucesso.
- `extrude_geometry` cria um prisma a partir de uma geometria `plane`.
- `bevel_edges` cria geometria arredondada para objetos `cube`.
- Transformações e materiais são representados no projeto; exportação atualmente disponível em OBJ.
- O viewer desenha as geometrias e materiais armazenados, permite órbita/zoom, grade, eixos e seleção por clique.
- Projetos Supabase autenticados atualizam o viewer via Realtime, respeitando o filtro do proprietário e RLS.

### Skills disponíveis

- `3d-modeling`
- `hard-surface-modeling`
- `character-modeling`
- `architecture`
- `texturing`
- `3d-animation`

Os guias documentam exemplos e limitações. Rigging, keyframes, animação, texturas de imagem, UVs e edição de sculpt não estão implementados.

## Requisitos

- Node.js 20.19+ ou 22.12+
- npm

## Instalação e execução

```bash
npm install
npm run dev
```

O Vite informa o endereço local no terminal. Outros comandos:

```bash
npm test
npm run build
npm run preview
```

## Executar o servidor MCP

Instale as dependências e execute:

```bash
npm run mcp
```

Por padrão, os documentos são persistidos em `~/.polymesh/projects.json`. É possível indicar outro caminho definindo `POLYMESH_DATA_FILE` no ambiente do processo MCP. O arquivo é escrito com permissões restritas no Unix.

Esse arquivo local do MCP é independente do `localStorage` do navegador. Para que uma chamada MCP e o viewer web trabalhem no mesmo projeto, configure ambos para o mesmo Supabase e use o token do mesmo usuário.

Exemplo de configuração para um host MCP local (ajuste o caminho absoluto):

```json
{
  "mcpServers": {
    "polymesh": {
      "command": "npm",
      "args": ["--prefix", "/caminho/absoluto/PolyMesh", "run", "mcp"],
      "env": {
        "POLYMESH_DATA_FILE": "/caminho/privado/polymesh/projects.json"
      }
    }
  }
}
```

O protocolo usa stdio; não escreva mensagens ou logs do servidor em stdout. Erros de transporte e operações inesperadas são enviados ao stderr.

### Armazenamento MCP no Supabase

Para persistir remotamente, o processo MCP deve receber estas três variáveis:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- `POLYMESH_SUPABASE_ACCESS_TOKEN`

O access token deve ser um JWT de usuário autenticado. O servidor usa esse token com a chave publicável para que as políticas RLS reconheçam o proprietário. Não use chave `service_role`, senha de banco ou token de outro usuário. Tokens de acesso expiram; atualize o ambiente MCP quando necessário. Se nenhuma variável estiver definida, o MCP usa o armazenamento JSON local; configuração parcial é rejeitada.

Exemplo de configuração no host MCP:

```json
{
  "mcpServers": {
    "polymesh": {
      "command": "npm",
      "args": ["--prefix", "/caminho/absoluto/PolyMesh", "run", "mcp"],
      "env": {
        "VITE_SUPABASE_URL": "https://seu-projeto.supabase.co",
        "VITE_SUPABASE_PUBLISHABLE_KEY": "sb_publishable_sua_chave",
        "POLYMESH_SUPABASE_ACCESS_TOKEN": "JWT_do_usuario"
      }
    }
  }
}
```

Configure valores reais apenas no ambiente local/privado do host. Não coloque tokens no repositório, em Skills ou no código do navegador.

### Exemplo de fluxo MCP

1. Chame `create_project` com `{ "name": "Lanterna" }` e guarde `project.id`.
2. Chame `create_cube` com `{ "project_id": "<id>", "name": "Corpo", "width": 1, "height": 2, "depth": 1 }`.
3. Use o `object.id` retornado em `transform_object`, `duplicate_object`, `apply_material` ou uma operação compatível.
4. Chame `list_objects`/`get_object` para conferir as alterações e `export_project` para receber OBJ.

IDs de exemplo devem ser substituídos pelos valores retornados nas respostas. As ferramentas MCP são chamadas estruturadas pelo cliente; o exemplo acima mostra os argumentos, não uma API HTTP.

## Supabase / Lovable Cloud

O cliente web usa `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` existentes. O `.env.example` lista a configuração para execução local; copie-o para `.env` se necessário. Sem as duas variáveis, o dashboard continua em modo local. Definir somente uma delas produz erro explícito.

O login oferece link de acesso por e-mail e OAuth com Google ou GitHub. Configure os provedores desejados em **Authentication → Providers** no Supabase e adicione a URL do site e `http://localhost:5173/?auth=callback` (mais a URL de produção equivalente) à lista de redirecionamentos permitidos. Após autenticar, novos projetos são criados no Supabase; o acesso à tabela é protegido por políticas RLS ligadas a `auth.uid()`. Projetos anteriores do navegador continuam locais e não são enviados automaticamente. O viewer recebe atualizações da linha do usuário autenticado pelo Realtime.

A página **Integrações** mostra como adicionar o servidor MCP stdio aos clientes de IA compatíveis e permite copiar um exemplo de configuração. Substitua o caminho do projeto pelo caminho absoluto local. A conexão de provedores de IA acontece no cliente MCP escolhido; o PolyMesh não recolhe nem armazena chaves desses provedores. O OAuth Google/GitHub é usado para autenticar a conta PolyMesh, não para autorizar contas de provedores de IA.

Antes de habilitar o modo remoto, aplique [a migração Supabase](./supabase/migrations/20261214000000_polymesh_projects.sql) no projeto Lovable Cloud existente e confirme que Auth por e-mail e Realtime estão habilitados. Não é necessário criar outro projeto Supabase. O cliente web e o servidor MCP não usam service-role key. Não há Edge Function: as operações deste escopo usam acesso autenticado direto com RLS.

## Estrutura do repositório

```text
.
├── engine/
│   ├── errors.ts
│   ├── geometry.ts
│   ├── model.ts
│   ├── project-engine.ts
│   ├── project-store.ts
│   ├── repository.ts
│   ├── supabase-project-repository.ts
│   └── geometry.test.ts
├── mcp/
│   ├── rate-limiter.ts
│   ├── server.ts
│   ├── server.test.ts
│   └── tools.ts
├── public/
│   ├── favicon.svg
│   ├── favicon.ico
│   ├── site.webmanifest
│   └── icons/
├── skills/
│   ├── 3d-modeling/SKILL.md
│   ├── hard-surface-modeling/SKILL.md
│   ├── character-modeling/SKILL.md
│   ├── architecture/SKILL.md
│   ├── texturing/SKILL.md
│   └── 3d-animation/SKILL.md
├── src/
│   ├── config/
│   │   ├── projects.ts
│   │   └── supabase.ts
│   ├── main.ts
│   └── styles.css
└── supabase/migrations/
    └── 20261214000000_polymesh_projects.sql
```

## Situação atual e pendências

O servidor MCP stdio, as ferramentas listadas, persistência local, engine geométrica, documentação de Skills e base de persistência Supabase/RLS estão implementados e cobertos por testes locais. A aplicação web oferece login por link de e-mail e OAuth Google/GitHub (quando habilitados no Supabase), persistência remota condicionada à migração/RLS e viewer sincronizado por Realtime quando o usuário está autenticado. A integração de IA é feita pelos clientes MCP, não por OAuth de provedores de modelos.

A integração com o backend Lovable Cloud precisa ser validada no projeto remoto após aplicar a migração e configurar Auth/Realtime. As operações CSG são limitadas a malhas adequadas; extrusão e bevel suportam somente os tipos descritos acima. OBJ não inclui arquivo MTL/texturas. Skills são guias para o host de IA e precisam ser disponibilizadas por esse host. Animação, UVs, rigging, colaboração e edição avançada continuam pendentes.

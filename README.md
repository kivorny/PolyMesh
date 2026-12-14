# PolyMesh

PolyMesh é uma plataforma de criação 3D nativa para inteligência artificial. Através de MCP e Skills, permite que agentes de IA construam, editem e gerenciem modelos, ambientes, animações e projetos tridimensionais.

## Objetivos

- Criar um espaço de trabalho 3D pensado para agentes de inteligência artificial.
- Conectar agentes às ferramentas de criação usando MCP (Model Context Protocol) e Skills.
- Evoluir para a criação, edição e organização de modelos, ambientes, animações e projetos.

## Funcionalidades planejadas

- Criação e edição de modelos tridimensionais por agentes de IA.
- Gerenciamento de objetos, cenas e projetos.
- Integrações com agentes por MCP e Skills.
- Persistência compartilhada e sincronização entre dispositivos.

## Funcionalidades disponíveis nesta versão

- Landing page responsiva e dashboard de projetos.
- Criação de projetos com nome, descrição e geometria inicial.
- Busca por nome, descrição ou tipo de objeto.
- Armazenamento local no navegador (localStorage); os dados ainda não são sincronizados com o Supabase.
- Visualizador Three.js carregado sob demanda, com órbita pelo mouse, zoom, grade, wireframe, rotação e redefinição da câmera.
- Geometrias experimentais: icosaedro, cubo, esfera e torus.

## Tecnologias

- TypeScript e Vite para a aplicação web.
- Three.js para o visualizador 3D, carregado somente quando a página do visualizador é aberta.
- Supabase (via Lovable Cloud) como backend: banco de dados, autenticação e armazenamento.

## Estrutura do projeto

```text
.
├── assets/                 # Recursos estáticos existentes
├── engine/
│   ├── modeling/           # Área reservada para modelagem
│   └── render/             # Área reservada para renderização
├── mcp/                    # Área reservada para integração MCP
├── src/
│   ├── config/
│   │   └── supabase.ts     # Cliente Supabase (não usado ainda para persistir projetos)
│   ├── main.ts             # Páginas e interações da aplicação
│   └── styles.css          # Identidade visual responsiva
├── .env.example            # Nomes das variáveis para configuração futura
├── index.html
├── package.json
└── vite.config.ts
```

## Instalação

Requer Node.js 20.19+ ou 22.12+ e npm.

```bash
npm install
```

## Executar localmente

```bash
npm run dev
```

O Vite informa o endereço local no terminal. Para gerar e conferir a versão de produção:

```bash
npm run build
npm run preview
```

## Backend (Supabase / Lovable Cloud)

O projeto inclui um cliente Supabase para o Lovable Cloud. Copie `.env.example` para `.env` (`cp .env.example .env`) para habilitar o cliente; a URL e a chave publicável são valores destinados ao navegador. O cliente está preparado em `src/config/supabase.ts`, mas os projetos criados nesta versão permanecem no localStorage e não são enviados ao Supabase.

```ts
import { supabase } from "./config/supabase";
```

Nunca adicione chaves secretas (service role) ou credenciais de banco ao frontend ou ao repositório. Edge Functions ainda não são necessárias: não há operações de servidor ou dados compartilhados implementados. Quando forem adicionadas operações protegidas, implemente-as em funções Supabase e valide a autorização no servidor.

## Situação atual

A aplicação oferece landing page, dashboard com busca e criação de projetos persistidos somente no navegador e visualizador interativo com geometrias experimentais. O cliente Supabase está configurado, mas autenticação e persistência remota dos projetos ainda não foram ligadas. Integrações MCP/Skills, edição de modelos, colaboração e motor 3D completo continuam em desenvolvimento.

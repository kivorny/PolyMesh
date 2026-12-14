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
- Visualização interativa das cenas 3D.

## Tecnologias

- TypeScript e Vite para a aplicação web.
- Three.js para a prévia inicial do visualizador 3D.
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
│   │   └── supabase.ts     # Cliente Supabase conectado ao Lovable Cloud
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

O PolyMesh usa Supabase, hospedado pelo Lovable Cloud. Copie `.env.example` para `.env` (`cp .env.example .env`); ele contém apenas a URL e a chave publicável, que são públicas. Use o cliente em `src/config/supabase.ts`:

```ts
import { supabase } from "./config/supabase";
```

Nunca adicione chaves secretas (service role) ao repositório.

## Situação atual

A aplicação contém uma landing page em português, um dashboard com estado inicial vazio e criação demonstrativa de projeto em memória, e uma página de visualização com uma cena geométrica de demonstração em Three.js. O projeto criado no dashboard não é persistido. Integrações MCP/Skills, autenticação, persistência de dados, edição de modelos e o motor 3D completo ainda não estão implementados.

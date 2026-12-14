import "./styles.css";
import type { Session, User } from "@supabase/supabase-js";
import {
  newSceneObject,
  primitiveGeometrySchema,
  type GeometrySpec,
  type ProjectDocument,
  type SceneObject,
} from "../engine/model.js";
import { createCloudProject, listCloudProjects, subscribeToCloudProjects } from "./config/projects.js";
import { supabase } from "./config/supabase.js";

type Page = "home" | "auth" | "dashboard" | "viewer" | "integrations";
type Primitive = "icosahedron" | "box" | "sphere" | "torus";
type Project = {
  id: string;
  name: string;
  description: string;
  primitive: Primitive;
  createdAt: string;
  source?: "cloud";
  document?: ProjectDocument;
};
type ViewerActions = {
  resetView: () => void;
  toggleGrid: () => boolean;
  toggleWireframe: () => boolean;
  toggleRotation: () => boolean;
};

const PROJECTS_STORAGE_KEY = "polymesh.projects.v1";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("Application root element was not found.");
const appRoot = app;

let page: Page = "home";
if (new URLSearchParams(window.location.search).get("auth") === "callback") page = "auth";
let projects = loadProjects();
let projectQuery = "";
let isCreateModalOpen = false;
let activeProjectId: string | undefined;
let modalReturnFocus: HTMLElement | undefined;
let disposeScene: (() => void) | undefined;
let viewerActions: ViewerActions | undefined;
let authUser: User | null = null;
let authReady = false;
let authStatus = "";
let authGeneration = 0;
let stopCloudSubscription: (() => void) | undefined;

const brand = `
  <span class="brand-mark" aria-hidden="true">
    <svg viewBox="0 0 32 32" fill="none">
      <path d="M16 3.8 27 10v12L16 28.2 5 22V10L16 3.8Z" stroke="currentColor" stroke-width="1.7"/>
      <path d="m5.4 10.2 10.6 6 10.6-6M16 16.2v11.4M10.7 7l10.7 6.1" stroke="currentColor" stroke-width="1.5"/>
      <circle cx="16" cy="16.2" r="2" fill="currentColor"/>
    </svg>
  </span>
  <span class="brand-word">Poly<span>Mesh</span></span>`;

const icons = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  cube: '<path d="m12 3 9 5v10l-9 5-9-5V8l9-5Z"/><path d="m3.3 8.2 8.7 5 8.7-5M12 13.2V23"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  spark: '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/>',
  nodes: '<circle cx="6" cy="6" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="m7.7 7.2 3.1 8.1m5.5-8.1-3.1 8.1m-5.2-9h8"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  back: '<path d="m15 18-6-6 6-6"/><path d="M9 12h12"/>',
  expand: '<path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3"/>',
  search: '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/>',
  close: '<path d="m18 6-12 12M6 6l12 12"/>',
  reset: '<path d="M3 12a9 9 0 1 0 2.64-6.36L3 8"/><path d="M3 3v5h5"/>',
  wireframe: '<path d="m12 3 9 5v8l-9 5-9-5V8l9-5Z"/><path d="m3.3 8.2 8.7 5 8.7-5M12 13.2V21m0-18v10"/>',
  shield: '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  external: '<path d="M14 3h7v7"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  code: '<path d="m8 17-5-5 5-5m8 10 5-5-5-5m-2-7-4 18"/>',
};

function icon(name: keyof typeof icons, className = ""): string {
  return `<svg class="icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
}

function isPrimitive(value: unknown): value is Primitive {
  return value === "icosahedron" || value === "box" || value === "sphere" || value === "torus";
}

function isProject(value: unknown): value is Project {
  if (!value || typeof value !== "object") return false;
  const project = value as Record<string, unknown>;
  return typeof project.id === "string"
    && typeof project.name === "string"
    && typeof project.description === "string"
    && isPrimitive(project.primitive)
    && typeof project.createdAt === "string";
}

function loadProjects(): Project[] {
  try {
    const stored = localStorage.getItem(PROJECTS_STORAGE_KEY);
    if (!stored) return [];

    const value: unknown = JSON.parse(stored);
    if (!Array.isArray(value) || !value.every(isProject)) {
      throw new Error("Saved project data has an unexpected format.");
    }

    return value;
  } catch (error) {
    console.error("Could not load saved PolyMesh projects.", error);
    return [];
  }
}

function persistProjects(nextProjects: Project[]): void {
  localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(nextProjects));
  projects = nextProjects;
}

function projectFromDocument(document: ProjectDocument): Project {
  const firstObject = Object.values(document.objects)[0];
  const geometryType = firstObject?.geometry.type;
  const primitive: Primitive = geometryType === "cube"
    ? "box"
    : geometryType === "sphere" || geometryType === "torus" || geometryType === "icosahedron"
      ? geometryType
      : "icosahedron";

  return {
    id: document.id,
    name: document.name,
    description: document.description,
    primitive,
    createdAt: document.createdAt,
    source: "cloud",
    document,
  };
}

function mergeCloudProjects(documents: ProjectDocument[]): void {
  const localProjects = projects.filter((project) => project.source !== "cloud");
  projects = [...documents.map(projectFromDocument), ...localProjects];
}

async function refreshCloudProjects(ownerId: string): Promise<void> {
  try {
    const documents = await listCloudProjects();
    if (authUser?.id !== ownerId) return;
    mergeCloudProjects(documents);
    authStatus = "";
    render();
  } catch (error) {
    console.error("Could not refresh PolyMesh projects.", error);
    authStatus = "Não foi possível sincronizar os projetos. Verifique a conexão e tente novamente.";
    render();
  }
}

async function applySession(session: Session | null): Promise<void> {
  const generation = ++authGeneration;
  const nextUserId = session?.user.id;
  const userChanged = authUser?.id !== nextUserId;
  const localProjects = projects.filter((project) => project.source !== "cloud");
  stopCloudSubscription?.();
  stopCloudSubscription = undefined;
  authUser = session?.user ?? null;
  authReady = true;
  if (authUser && page === "auth") {
    page = "dashboard";
    if (new URLSearchParams(window.location.search).has("auth")) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }

  if (!authUser) {
    projects = loadProjects();
    authStatus = "";
    render();
    return;
  }

  if (userChanged) {
    projects = localProjects;
    authStatus = "";
    render();
  }

  const ownerId = authUser.id;
  try {
    const documents = await listCloudProjects();
    if (generation !== authGeneration || authUser?.id !== ownerId) return;
    mergeCloudProjects(documents);
    authStatus = "";
    stopCloudSubscription = subscribeToCloudProjects(
      ownerId,
      () => void refreshCloudProjects(ownerId),
      (error) => {
        console.error("PolyMesh project realtime subscription failed.", error);
        authStatus = "A sincronização em tempo real está indisponível.";
        render();
      },
    );
  } catch (error) {
    if (generation !== authGeneration) return;
    console.error("Could not load the signed-in user's PolyMesh projects.", error);
    authStatus = "Não foi possível carregar os projetos da conta. Confira a sessão e a conexão.";
  }
  render();
}

function initializeAuth(): void {
  if (!supabase) {
    authReady = true;
    return;
  }

  supabase.auth.onAuthStateChange((_event, session) => {
    queueMicrotask(() => void applySession(session));
  });
  void supabase.auth.getSession().then(({ data, error }) => {
    if (error) throw error;
    return applySession(data.session);
  }).catch((error: unknown) => {
    console.error("Could not initialize PolyMesh authentication.", error);
    authReady = true;
    authStatus = "Não foi possível verificar a sessão. Recarregue a página para tentar novamente.";
    render();
  });
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

function primitiveName(primitive: Primitive): string {
  return {
    icosahedron: "Icosaedro",
    box: "Cubo",
    sphere: "Esfera",
    torus: "Torus",
  }[primitive];
}

function formattedDate(date: string): string {
  const timestamp = new Date(date);
  if (Number.isNaN(timestamp.getTime())) return "data desconhecida";
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" }).format(timestamp);
}

function header(): string {
  return `
    <header class="site-header">
      <a class="brand" href="#" data-page="home" aria-label="PolyMesh, início">${brand}</a>
      <nav class="site-nav" aria-label="Navegação principal">
        <a href="#plataforma">Plataforma</a>
        <a href="#recursos">Recursos</a>
        <a href="#mcp">MCP &amp; Skills</a>
      </nav>
      <button class="button button-small button-primary" data-page="auth">
        Entrar na plataforma ${icon("arrow")}
      </button>
    </header>`;
}

function homePage(): string {
  return `
    <div class="landing">
      ${header()}
      <main>
        <section class="hero" id="plataforma">
          <div class="hero-copy">
            <div class="eyebrow"><span class="status-dot"></span> A nova dimensão da criação 3D</div>
            <h1>Ideias em 3D.<br /><span>Criadas por IA.</span></h1>
            <p class="hero-lede">Um espaço de criação tridimensional feito para agentes de inteligência artificial. Do primeiro vértice ao projeto completo, usando linguagem natural.</p>
            <div class="hero-actions">
              <button class="button button-primary" data-page="auth">Explorar plataforma ${icon("arrow")}</button>
              <a class="button button-quiet" href="#mcp">${icon("nodes")} Conheça MCP &amp; Skills</a>
            </div>
            <div class="hero-note"><span class="note-line"></span> Uma nova forma de construir em três dimensões.</div>
          </div>
          <div class="hero-art" aria-label="Ilustração abstrata de uma malha tridimensional">
            <div class="art-glow"></div>
            <div class="art-ring art-ring-one"></div>
            <div class="art-ring art-ring-two"></div>
            <div class="art-cube">
              <div class="cube-face cube-front"></div>
              <div class="cube-face cube-back"></div>
              <div class="cube-face cube-left"></div>
              <div class="cube-face cube-right"></div>
              <div class="cube-face cube-top"></div>
              <div class="cube-face cube-bottom"></div>
              <span class="cube-node node-a"></span><span class="cube-node node-b"></span>
              <span class="cube-node node-c"></span><span class="cube-node node-d"></span>
            </div>
            <div class="art-label label-top">${icon("spark")} MALHA GENERATIVA</div>
            <div class="art-label label-bottom"><span class="label-dot"></span> PRONTA PARA EXPLORAR</div>
            <div class="art-coordinate">X 0.000&nbsp;&nbsp; Y 1.000&nbsp;&nbsp; Z 0.000</div>
          </div>
        </section>

        <section class="intro-strip" aria-label="Visão geral">
          <div><span class="strip-number">01</span><span>Uma plataforma pensada para inteligência artificial</span></div>
          <span class="strip-separator"></span>
          <div><span class="strip-number">02</span><span>Criação 3D conectada por MCP e Skills</span></div>
          <span class="strip-separator"></span>
          <div><span class="strip-number">03</span><span>Seu espaço para construir o que vem a seguir</span></div>
        </section>

        <section class="section-block" id="recursos">
          <div class="section-heading">
            <div><div class="eyebrow">UM NOVO FLUXO DE TRABALHO</div><h2>Do prompt ao polígono.</h2></div>
            <p>As ferramentas certas para transformar a intenção de um agente em objetos, espaços e mundos tridimensionais.</p>
          </div>
          <div class="feature-grid">
            <article class="feature-card"><div class="feature-icon">${icon("cube")}</div><span class="card-index">01 / MODELAGEM</span><h3>Criação de modelos</h3><p>Construa e evolua objetos 3D a partir das instruções dos seus agentes.</p></article>
            <article class="feature-card"><div class="feature-icon">${icon("layers")}</div><span class="card-index">02 / ORGANIZAÇÃO</span><h3>Cenas e projetos</h3><p>Organize ativos e ambientes em projetos que acompanham cada ideia.</p></article>
            <article class="feature-card"><div class="feature-icon">${icon("spark")}</div><span class="card-index">03 / INTEGRAÇÃO</span><h3>Fluxos com IA</h3><p>Prepare um caminho direto entre agentes inteligentes e criação espacial.</p></article>
          </div>
        </section>

        <section class="protocol-section" id="mcp">
          <div class="protocol-visual">
            <div class="protocol-orbit orbit-outer"></div><div class="protocol-orbit orbit-inner"></div>
            <div class="protocol-core">${icon("nodes")}</div>
            <span class="orbit-tag tag-agent">AGENTE IA</span><span class="orbit-tag tag-mcp">MCP</span><span class="orbit-tag tag-skill">SKILLS</span>
          </div>
          <div class="protocol-copy">
            <div class="eyebrow">CONEXÃO ENTRE INTELIGÊNCIAS</div>
            <h2>Uma plataforma que fala a língua dos agentes.</h2>
            <p>O servidor MCP do PolyMesh oferece ferramentas estruturadas para projetos, objetos, geometrias e materiais. As Skills no repositório orientam fluxos especializados; o host de IA precisa disponibilizá-las.</p>
            <div class="protocol-points"><div>${icon("nodes")} <span><strong>MCP</strong> — uma interface padronizada para conectar agentes a ferramentas.</span></div><div>${icon("spark")} <span><strong>Skills</strong> — instruções especializadas para ampliar o que um agente pode fazer.</span></div></div>
            <div class="coming-soon"><span class="status-dot"></span> MCP disponível · 23 ferramentas</div>
          </div>
        </section>

        <section class="closing-cta">
          <div class="eyebrow">O ESPAÇO ESTÁ PRONTO</div>
          <h2>Comece a imaginar em 3D.</h2>
          <p>Entre no PolyMesh e explore o início de uma nova plataforma de criação.</p>
          <button class="button button-primary" data-page="auth">Acessar plataforma ${icon("arrow")}</button>
        </section>
      </main>
      <footer class="site-footer"><a class="brand" href="#" data-page="home">${brand}</a><span>Uma plataforma 3D nativa para inteligência artificial.</span><span class="footer-status"><span class="status-dot"></span> EM DESENVOLVIMENTO</span><span class="footer-copy">© 2026 PolyMesh</span></footer>
    </div>`;
}

function sidebar(active: Page): string {
  return `
    <aside class="sidebar">
      <a class="brand sidebar-brand" href="#" data-page="home" aria-label="PolyMesh, início">${brand}</a>
      <div class="sidebar-label">WORKSPACE</div>
      <nav class="sidebar-nav" aria-label="Menu do workspace">
        <button class="${active === "dashboard" ? "active" : ""}" data-page="dashboard" aria-label="Visão geral" title="Visão geral">${icon("grid")} Visão geral</button>
        <button class="${active === "viewer" ? "active" : ""}" data-page="viewer" aria-label="Visualizador 3D" title="Visualizador 3D">${icon("cube")} Visualizador 3D</button>
        <button class="${active === "integrations" ? "active" : ""}" data-page="integrations" aria-label="Integrações" title="Integrações">${icon("nodes")} Integrações</button>
      </nav>
      <div class="sidebar-bottom">
        <div class="workspace-card"><span class="workspace-avatar">${authUser ? escapeHtml((authUser.email?.[0] ?? "P").toUpperCase()) : "P"}</span><span><strong>${authUser ? "Conta PolyMesh" : "Meu workspace"}</strong><small>${authUser ? escapeHtml(authUser.email ?? "Conta conectada") : "Espaço local"}</small></span></div>
        <div class="sidebar-build"><span class="status-dot"></span> Prévia de desenvolvimento</div>
      </div>
    </aside>`;
}

function accountPanel(): string {
  if (!supabase) {
    return `<section class="account-panel"><div><strong>Workspace local</strong><p>Configure o Supabase para salvar projetos na sua conta e sincronizar alterações feitas pelo MCP.</p></div><button class="button button-quiet button-small" data-page="auth">Configurar acesso ${icon("arrow")}</button></section>`;
  }

  if (authUser) {
    return `<section class="account-panel account-connected"><div><strong>Conectado como ${escapeHtml(authUser.email ?? "usuário")}</strong><p>Projetos da conta são protegidos por autenticação e RLS do Supabase.</p></div><button class="button button-quiet button-small" data-action="sign-out">Sair</button></section>${authStatus ? `<p class="auth-status" role="status">${escapeHtml(authStatus)}</p>` : ""}`;
  }

  return `<section class="account-panel"><div><strong>Conecte um workspace seguro</strong><p>Entre para sincronizar seus projetos e continuar de onde parou.</p></div><button class="button button-primary button-small" data-page="auth">Entrar ou criar conta ${icon("arrow")}</button></section>${authStatus ? `<p class="auth-status" role="status">${escapeHtml(authStatus)}</p>` : ""}`;
}

function authPage(): string {
  const isConfigured = Boolean(supabase);
  return `
    <main class="auth-page">
      <section class="auth-visual">
        <a class="brand" href="#" data-page="home" aria-label="PolyMesh, início">${brand}</a>
        <div class="auth-visual-content">
          <div class="eyebrow"><span class="status-dot"></span> SEU WORKSPACE 3D</div>
          <h1>Um espaço para<br /><span>dar forma às ideias.</span></h1>
          <p>Entre para organizar seus projetos, explorar cenas 3D e conectar suas ferramentas de IA ao PolyMesh.</p>
          <div class="auth-preview" aria-hidden="true"><div class="auth-preview-grid"></div><div class="auth-preview-cube">${icon("cube")}</div><span class="auth-preview-tag">WORKSPACE · PRONTO</span></div>
        </div>
        <div class="auth-visual-footer"><span>${icon("shield")} Seus projetos, sob seu controle</span><span>POLYMESH · 2026</span></div>
      </section>
      <section class="auth-form-side">
        <div class="auth-mobile-brand"><a class="brand" href="#" data-page="home">${brand}</a></div>
        <div class="auth-card">
          <a class="auth-back" href="#" data-page="home">${icon("back")} Voltar ao início</a>
          <div class="eyebrow">BEM-VINDO AO POLYMESH</div>
          <h2>${authUser ? "Você já está conectado." : "Entre no seu espaço."}</h2>
          <p class="auth-intro">${authUser ? `Conectado como ${escapeHtml(authUser.email ?? "usuário")}.` : "Acesse seus projetos com segurança. Você também pode continuar sem uma conta."}</p>
          ${authUser ? `<button class="button button-primary auth-submit" data-page="dashboard">Abrir meu workspace ${icon("arrow")}</button>` : isConfigured ? `
            <div class="oauth-buttons">
              <button class="oauth-button" type="button" data-action="oauth-google"><span class="oauth-provider-mark google-mark">G</span> Continuar com Google</button>
              <button class="oauth-button" type="button" data-action="oauth-github"><span class="oauth-provider-mark github-mark">GH</span> Continuar com GitHub</button>
            </div>
            <div class="auth-divider"><span>ou entre com seu e-mail</span></div>
            <form id="sign-in-form" class="auth-form">
              <label for="sign-in-email">E-mail</label>
              <input id="sign-in-email" name="email" type="email" autocomplete="email" placeholder="voce@exemplo.com" required />
              <button class="button button-primary auth-submit" type="submit" ${authReady ? "" : "disabled"}>Enviar link de acesso ${icon("arrow")}</button>
            </form>
            <p class="auth-legal">${icon("shield")} Enviaremos um link seguro para o seu e-mail. Sem senha.</p>
          ` : `
            <div class="auth-config-note"><span class="auth-config-icon">${icon("shield")}</span><div><strong>Login seguro ainda não configurado</strong><p>Configure as variáveis públicas do Supabase para ativar login por e-mail e OAuth.</p></div></div>
          `}
          ${authStatus ? `<p class="auth-status auth-feedback" role="status">${escapeHtml(authStatus)}</p>` : ""}
          ${!authUser ? `<button class="auth-local-link" data-page="dashboard">Continuar no modo local ${icon("arrow")}</button>` : ""}
          ${isConfigured && !authUser ? `<p class="auth-switch-hint">Ao entrar, seus projetos podem ser sincronizados com segurança.</p>` : ""}
        </div>
        <div class="auth-bottom"><span>PolyMesh Workspace</span><button data-page="integrations">Conectar ferramentas de IA ${icon("arrow")}</button></div>
      </section>
    </main>`;
}

function integrationsPage(): string {
  const mcpConfig = {
    mcpServers: {
      polymesh: {
        command: "npm",
        args: ["--prefix", "/CAMINHO/ABSOLUTO/PolyMesh", "run", "mcp"],
      },
    },
  };
  return `
    <div class="app-shell">
      ${sidebar("integrations")}
      <main class="workspace-main">
        <header class="workspace-header"><div class="breadcrumb">Workspace <span>/</span> <strong>Integrações</strong></div><div class="header-right"><span class="header-env"><span class="status-dot"></span> MCP DISPONÍVEL</span><span class="user-avatar">${authUser ? escapeHtml((authUser.email?.[0] ?? "P").toUpperCase()) : "P"}</span></div></header>
        <div class="integrations-content">
          <div class="welcome-row"><div><div class="eyebrow">SEU FLUXO, SUAS FERRAMENTAS</div><h1>Conecte suas IAs</h1><p>Use o servidor MCP do PolyMesh para permitir que agentes criem e editem seus projetos 3D.</p></div></div>
          <section class="integration-hero">
            <div class="integration-hero-copy"><span class="integration-kicker">${icon("nodes")} PROTOCOLO MCP</span><h2>Um caminho direto da IA à criação 3D.</h2><p>O PolyMesh expõe 23 ferramentas para que clientes compatíveis com MCP possam criar objetos, editar geometrias e gerenciar projetos. A conexão é configurada no seu aplicativo de IA — suas chaves permanecem com você.</p><a class="button button-primary" href="#mcp-setup">${icon("nodes")} Configurar conexão ${icon("arrow")}</a></div>
            <div class="integration-hero-art" aria-hidden="true"><div class="integration-orbit integration-orbit-one"></div><div class="integration-orbit integration-orbit-two"></div><div class="integration-orbit-core">${icon("spark")}</div><span class="integration-float integration-float-ai">SUA IA</span><span class="integration-float integration-float-mcp">MCP</span><span class="integration-float integration-float-mesh">3D</span></div>
          </section>
          <div class="integration-section-heading"><div><div class="eyebrow">COMPATÍVEL COM CLIENTES MCP</div><h2>Escolha seu assistente</h2></div><span class="integration-count">${icon("nodes")} CONFIGURE NO SEU CLIENTE</span></div>
          <section class="provider-grid" aria-label="Assistentes compatíveis">
            <article class="provider-card"><div class="provider-heading"><span class="provider-logo provider-claude">A</span><span class="provider-type">MCP STDIO</span></div><h3>Claude Desktop</h3><p>Configure o PolyMesh como servidor local no Claude Desktop ou em outro cliente compatível.</p><a href="#mcp-setup" class="provider-link">Ver instruções ${icon("arrow")}</a></article>
            <article class="provider-card"><div class="provider-heading"><span class="provider-logo provider-chatgpt">${icon("spark")}</span><span class="provider-type">MCP STDIO</span></div><h3>ChatGPT</h3><p>Use um cliente ou bridge compatível com MCP stdio. Esta tela não conecta uma conta OpenAI por OAuth.</p><a href="#mcp-setup" class="provider-link">Ver instruções ${icon("arrow")}</a></article>
            <article class="provider-card"><div class="provider-heading"><span class="provider-logo provider-editor">${icon("code")}</span><span class="provider-type">MCP STDIO</span></div><h3>Cursor e outros</h3><p>Clientes com suporte a servidores MCP stdio podem acessar as ferramentas PolyMesh.</p><a href="#mcp-setup" class="provider-link">Ver instruções ${icon("arrow")}</a></article>
          </section>
          <section id="mcp-setup" class="mcp-setup">
            <div class="mcp-setup-copy"><div class="eyebrow">CONFIGURAÇÃO NO SEU CLIENTE</div><h2>Adicione o servidor MCP</h2><p>Execute o PolyMesh no seu computador e adicione esta configuração ao cliente de IA. Substitua o caminho de exemplo pelo diretório onde o repositório está instalado.</p><ol><li><span>01</span> Instale as dependências do projeto com <code>npm install</code>.</li><li><span>02</span> Substitua <code>/CAMINHO/ABSOLUTO/PolyMesh</code> pelo caminho local do projeto.</li><li><span>03</span> Cole a configuração no arquivo MCP do seu cliente e reinicie-o.</li></ol><p class="mcp-note">${icon("shield")} O PolyMesh não pede nem armazena as chaves de acesso dos seus provedores de IA.</p></div>
            <div class="mcp-code-card"><div class="mcp-code-header"><span><i></i> polymesh · mcp.json</span><button class="copy-config-button" data-action="copy-mcp" type="button">${icon("copy")} Copiar</button></div><pre><code>${escapeHtml(JSON.stringify(mcpConfig, null, 2))}</code></pre><p>Transporte stdio · 23 ferramentas · execução local</p></div>
          </section>
          <p class="integration-security">${icon("shield")} OAuth do Google/GitHub protege sua conta PolyMesh. Conexões com provedores de IA são autorizadas pelo aplicativo de IA que você usa; o PolyMesh não solicita credenciais de terceiros.</p><p id="integration-feedback" class="integration-feedback" role="status"></p>
        </div>
      </main>
    </div>`;
}

function projectList(): string {
  if (!projects.length) {
    return `<div class="empty-state">
      <div class="empty-art"><span class="empty-orbit empty-orbit-one"></span><span class="empty-orbit empty-orbit-two"></span><span class="empty-shape">${icon("cube")}</span><span class="empty-star star-one">✳</span><span class="empty-star star-two">✳</span></div>
      <h3>Seu próximo projeto começa aqui.</h3>
      <p>Crie um projeto para organizar suas ideias e experimentar a visualização 3D.</p>
      <button class="button button-primary" data-action="create-project">${icon("plus")} Criar primeiro projeto</button>
    </div>`;
  }

  const query = projectQuery.trim().toLocaleLowerCase("pt-BR");
  const visibleProjects = projects.filter((project) =>
    `${project.name} ${project.description} ${primitiveName(project.primitive)}`.toLocaleLowerCase("pt-BR").includes(query),
  );
  if (!visibleProjects.length) {
    return `<div class="search-empty"><span>${icon("search")}</span><strong>Nenhum projeto encontrado</strong><p>Tente outro termo ou limpe a busca.</p><button class="text-button" data-action="clear-search">Limpar busca</button></div>`;
  }

  return `<div class="project-grid">${visibleProjects.map((project, index) => `
    <article class="project-card">
      <button class="project-preview" data-action="open-project" data-project-id="${escapeHtml(project.id)}" aria-label="Abrir ${escapeHtml(project.name)}">
        <span class="project-preview-art">${icon(project.primitive === "box" ? "cube" : project.primitive === "sphere" ? "spark" : "wireframe")}</span><span class="project-preview-open">${icon("arrow")}</span>
      </button>
      <div class="project-card-info"><div><h3>${escapeHtml(project.name)}</h3><p>${primitiveName(project.primitive)} · ${formattedDate(project.createdAt)}</p></div><span class="project-number">${String(index + 1).padStart(2, "0")}</span></div>
    </article>`).join("")}</div>`;
}

function createProjectModal(): string {
  if (!isCreateModalOpen) return "";
  return `
    <div class="modal-backdrop" data-action="close-modal">
      <section class="project-modal" role="dialog" aria-modal="true" aria-labelledby="create-project-title">
        <div class="modal-heading"><div><div class="eyebrow">NOVO WORKSPACE 3D</div><h2 id="create-project-title">Criar projeto</h2></div><button class="icon-button" type="button" aria-label="Fechar" data-action="close-modal">${icon("close")}</button></div>
        <p class="modal-description">${authUser ? "O projeto será salvo na sua conta PolyMesh e protegido pelas políticas RLS." : "O projeto será salvo somente neste navegador."}</p>
        <form id="create-project-form">
          <label class="form-field">Nome do projeto<input name="projectName" type="text" maxlength="70" placeholder="Ex.: Cidade flutuante" required autocomplete="off" /></label>
          <label class="form-field">Descrição <span class="form-optional">OPCIONAL</span><textarea name="projectDescription" maxlength="240" rows="3" placeholder="O que você quer construir?"></textarea></label>
          <label class="form-field">Objeto inicial<select name="primitive"><option value="icosahedron">Icosaedro — malha de demonstração</option><option value="box">Cubo</option><option value="sphere">Esfera</option><option value="torus">Torus</option></select></label>
          <p class="form-error" id="project-form-error" role="alert" hidden></p>
          <div class="modal-footer"><span>Você pode alterar o objeto depois.</span><button class="button button-primary" type="submit">${icon("plus")} Criar projeto</button></div>
        </form>
      </section>
    </div>`;
}

function dashboardPage(): string {
  const modelCount = projects.reduce(
    (count, project) => count + (project.document ? Object.keys(project.document.objects).length : 1),
    0,
  );
  return `
    <div class="app-shell">
      ${sidebar("dashboard")}
      <main class="workspace-main">
        <header class="workspace-header"><div class="breadcrumb">Workspace <span>/</span> <strong>Visão geral</strong></div><div class="header-right"><span class="header-env"><span class="status-dot"></span> ${authUser ? "SUPABASE RLS ATIVO" : "AMBIENTE LOCAL"}</span><span class="user-avatar">${authUser ? escapeHtml((authUser.email?.[0] ?? "P").toUpperCase()) : "P"}</span></div></header>
        <div class="dashboard-content">
          <div class="welcome-row"><div><div class="eyebrow">SEU ESPAÇO DE CRIAÇÃO</div><h1>Visão geral</h1><p>Um lugar para suas ideias ganharem forma.</p></div><button class="button button-primary" data-action="create-project">${icon("plus")} Novo projeto</button></div>
          ${accountPanel()}
          <section class="stats-row" aria-label="Resumo do workspace">
            <article class="stat-card"><div class="stat-label">${icon("layers")} PROJETOS</div><strong>${String(projects.length).padStart(2, "0")}</strong><span>${projects.length ? "No seu workspace" : "Prontos para começar"}</span></article>
            <article class="stat-card"><div class="stat-label">${icon("cube")} MODELOS 3D</div><strong>${String(modelCount).padStart(2, "0")}</strong><span>${modelCount ? "Nos seus projetos" : "Prontos para começar"}</span></article>
            <article class="stat-card"><div class="stat-label">${icon("spark")} AGENTES CONECTADOS</div><strong>—</strong><span>Integrações em desenvolvimento</span></article>
          </section>
          <section class="projects-section"><div class="projects-heading"><div><h2>Projetos recentes</h2><p>Seus espaços de criação, em um só lugar.</p></div>${projects.length ? `<label class="project-search">${icon("search")}<input id="project-search" type="search" value="${escapeHtml(projectQuery)}" placeholder="Buscar projetos" aria-label="Buscar projetos" /></label>` : ""}</div><div id="project-list">${projectList()}</div></section>
          <section class="dashboard-tip"><div class="tip-icon">${icon("nodes")}</div><div><strong>Feito para trabalhar com inteligência artificial.</strong><p>O servidor MCP expõe ferramentas 3D; os guias Skills orientam fluxos que o host disponibiliza ao agente.</p></div><span class="tip-status">MCP DISPONÍVEL</span></section>
        </div>
      </main>
      ${createProjectModal()}
    </div>`;
}

function viewerPage(): string {
  const activeProject = projects.find((project) => project.id === activeProjectId);
  const sceneObjects = activeProject?.document ? Object.keys(activeProject.document.objects).length : 1;
  return `
    <div class="app-shell">
      ${sidebar("viewer")}
      <main class="workspace-main viewer-main">
        <header class="workspace-header"><div class="breadcrumb"><button class="breadcrumb-back" data-page="dashboard">${icon("back")} Workspace</button><span>/</span><strong>Visualizador 3D</strong></div><div class="header-right"><span class="viewer-unsaved"><span class="status-dot"></span> PRÉVIA INTERATIVA</span><button class="icon-button" aria-label="Alternar visualização ampliada" data-action="fullscreen">${icon("expand")}</button></div></header>
        <div class="viewer-content">
          <div class="viewer-title-row"><div><div class="eyebrow">VISUALIZADOR DE CENA</div><h1>${activeProject ? escapeHtml(activeProject.name) : "Cena de demonstração"}</h1><p>${activeProject?.description ? escapeHtml(activeProject.description) : "Explore a cena com o mouse ou os controles de navegação."}</p></div><span class="viewer-version">${sceneObjects} ${sceneObjects === 1 ? "OBJETO" : "OBJETOS"}</span></div>
          <section class="viewport" aria-label="Visualizador tridimensional">
            <div id="three-canvas" class="three-canvas"></div>
            <div class="viewport-top"><span class="viewport-tag">${icon("cube")} CENA 3D</span><span class="viewport-coordinates">PERSPECTIVA ISOMÉTRICA</span></div>
            <div class="viewport-bottom"><span><i class="axis-x"></i> X</span><span><i class="axis-y"></i> Y</span><span><i class="axis-z"></i> Z</span><span id="selected-object" class="viewport-hint">Clique em um objeto para selecioná-lo</span></div>
          </section>
          <div class="viewer-toolbar" aria-label="Controles da visualização">
            <div class="viewer-tools"><button class="viewer-tool" data-action="view-reset" title="Redefinir câmera" disabled>${icon("reset")} <span>Redefinir</span></button><button class="viewer-tool is-active" data-action="view-grid" aria-pressed="true" title="Mostrar ou ocultar grade" disabled>${icon("grid")} <span>Grade</span></button><button class="viewer-tool is-active" data-action="view-wireframe" aria-pressed="true" title="Mostrar ou ocultar wireframe" disabled>${icon("wireframe")} <span>Wireframe</span></button></div>
            <button class="viewer-tool viewer-rotate is-active" data-action="view-rotation" aria-pressed="true" title="Pausar rotação automática" disabled>${icon("spark")} <span>Rotação automática</span></button>
          </div>
          <div class="viewer-info-grid"><article class="viewer-info-card"><span class="viewer-info-label">CENA ATUAL</span><strong>${activeProject ? escapeHtml(activeProject.name) : "Cena de demonstração"}</strong><span>${activeProject?.source === "cloud" ? "Projeto sincronizado com o Supabase" : activeProject ? "Projeto salvo neste navegador" : "Visualização experimental"}</span></article><article class="viewer-info-card"><span class="viewer-info-label">OBJETOS NA CENA</span><strong>${sceneObjects}</strong><span>Geometrias Three.js</span></article><article class="viewer-info-card"><span class="viewer-info-label">STATUS</span><strong class="status-ready"><span class="status-dot"></span> Visualização ativa</strong><span>Selecione objetos com o mouse</span></article></div>
          <p class="viewer-disclaimer">${activeProject?.source === "cloud" ? "Esta cena reflete os objetos salvos no projeto. Alterações recebidas pelo Realtime do Supabase atualizam a visualização." : "Projetos locais ficam armazenados neste navegador. Entre em uma conta Supabase para compartilhar projetos com chamadas MCP autenticadas."}</p>
        </div>
      </main>
    </div>`;
}

function localSceneObject(project?: Project): SceneObject {
  const primitive = project?.primitive ?? "icosahedron";
  const geometry: GeometrySpec = primitiveGeometrySchema.parse({
    type: primitive === "box" ? "cube" : primitive,
    ...(primitive === "box" ? { width: 2.4, height: 2.4, depth: 2.4 } : {}),
    ...(primitive === "icosahedron" ? { radius: 1.65, detail: 1 } : {}),
    ...(primitive === "sphere" ? { radius: 1.55, widthSegments: 32, heightSegments: 24 } : {}),
    ...(primitive === "torus" ? { radius: 1.05, tube: 0.38, radialSegments: 16, tubularSegments: 48 } : {}),
  });
  return newSceneObject(project?.name ?? "Cena de demonstração", geometry);
}

async function mountScene(project?: Project): Promise<void> {
  const host = document.querySelector<HTMLDivElement>("#three-canvas");
  if (!host) return;

  const [THREE, { OrbitControls }, { createGeometry }] = await Promise.all([
    import("three"),
    import("three/addons/controls/OrbitControls.js"),
    import("../engine/geometry.js"),
  ]);
  if (!host.isConnected || page !== "viewer") return;

  let renderer: InstanceType<typeof THREE.WebGLRenderer>;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch (error) {
    console.error("Three.js could not initialize the WebGL renderer.", error);
    host.innerHTML = `<div class="webgl-fallback"><div>${icon("cube")}</div><strong>Visualização indisponível</strong><span>Este navegador ou dispositivo não oferece suporte a WebGL.</span></div>`;
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(host.clientWidth, host.clientHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, host.clientWidth / host.clientHeight, 0.1, 100);
  camera.position.set(5.2, 4.2, 7.2);
  camera.lookAt(0, 0, 0);

  const sceneObjects = project?.document
    ? Object.values(project.document.objects)
    : [localSceneObject(project)];
  const sceneContent = new THREE.Group();
  const renderedObjects: Array<{ object: SceneObject; mesh: InstanceType<typeof THREE.Mesh>; wireframe: InstanceType<typeof THREE.Mesh> }> = [];
  for (const object of sceneObjects) {
    const materialRecord = object.materialIds
      .map((materialId) => project?.document?.materials[materialId])
      .find((material) => material !== undefined);
    const material = new THREE.MeshStandardMaterial({
      color: materialRecord?.color ?? 0x174c64,
      metalness: materialRecord?.metalness ?? 0.38,
      roughness: materialRecord?.roughness ?? 0.36,
      transparent: (materialRecord?.opacity ?? 1) < 1,
      opacity: materialRecord?.opacity ?? 1,
      flatShading: object.geometry.type !== "mesh",
    });
    const mesh = new THREE.Mesh(createGeometry(object.geometry), material);
    mesh.name = object.name;
    mesh.userData.objectId = object.id;
    mesh.position.set(object.transform.position.x, object.transform.position.y, object.transform.position.z);
    mesh.rotation.set(object.transform.rotation.x, object.transform.rotation.y, object.transform.rotation.z);
    mesh.scale.set(object.transform.scale.x, object.transform.scale.y, object.transform.scale.z);
    const wireframe = new THREE.Mesh(
      mesh.geometry,
      new THREE.MeshBasicMaterial({ color: 0x58ddf5, wireframe: true, transparent: true, opacity: 0.62 }),
    );
    wireframe.userData.objectId = object.id;
    mesh.add(wireframe);
    sceneContent.add(mesh);
    renderedObjects.push({ object, mesh, wireframe });
  }
  scene.add(sceneContent);

  const bounds = new THREE.Box3().setFromObject(sceneContent);
  const center = bounds.isEmpty() ? new THREE.Vector3() : bounds.getCenter(new THREE.Vector3());
  const radius = bounds.isEmpty() ? 2 : Math.max(bounds.getBoundingSphere(new THREE.Sphere()).radius, 1);
  sceneContent.position.sub(center);
  camera.near = Math.max(0.01, radius / 1_000);
  camera.far = Math.max(100, radius * 12);
  camera.updateProjectionMatrix();

  const grid = new THREE.GridHelper(Math.max(12, radius * 4), 24, 0x205065, 0x1a303e);
  grid.position.y = bounds.isEmpty() ? -1.85 : bounds.min.y - center.y - 0.1;
  scene.add(grid);
  const axes = new THREE.AxesHelper(Math.max(1.5, radius));
  scene.add(axes);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.minDistance = Math.max(1, radius * 0.8);
  controls.maxDistance = Math.max(16, radius * 8);
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.target.set(0, 0, 0);
  const cameraDistance = Math.max(5, radius * 2.7);
  camera.position.set(cameraDistance * 0.62, cameraDistance * 0.48, cameraDistance * 0.86);
  const defaultCameraPosition = camera.position.clone();
  controls.update();

  scene.add(new THREE.AmbientLight(0x9ac4d6, 1.25));
  const keyLight = new THREE.DirectionalLight(0x7ce5ff, 3.2);
  keyLight.position.set(3, 5, 4);
  scene.add(keyLight);
  const fillLight = new THREE.PointLight(0x4267ed, 25, 12);
  fillLight.position.set(-4, 1, -3);
  scene.add(fillLight);

  const resizeObserver = new ResizeObserver(() => {
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
  });
  resizeObserver.observe(host);

  const clock = new THREE.Clock();
  let frame = 0;
  let isGridVisible = true;
  let isWireframeVisible = true;
  let isRotationEnabled = true;
  let selectedMesh: InstanceType<typeof THREE.Mesh> | undefined;
  viewerActions = {
    resetView: () => {
      camera.position.copy(defaultCameraPosition);
      controls.target.set(0, 0, 0);
      sceneContent.rotation.set(0, 0, 0);
      controls.update();
    },
    toggleGrid: () => {
      isGridVisible = !isGridVisible;
      grid.visible = isGridVisible;
      axes.visible = isGridVisible;
      return isGridVisible;
    },
    toggleWireframe: () => {
      isWireframeVisible = !isWireframeVisible;
      renderedObjects.forEach(({ wireframe: objectWireframe }) => {
        objectWireframe.visible = isWireframeVisible;
      });
      return isWireframeVisible;
    },
    toggleRotation: () => {
      isRotationEnabled = !isRotationEnabled;
      return isRotationEnabled;
    },
  };
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerStart: { x: number; y: number } | undefined;
  const onPointerDown = (event: PointerEvent) => {
    pointerStart = { x: event.clientX, y: event.clientY };
  };
  const onPointerUp = (event: PointerEvent) => {
    if (!pointerStart || Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 5) {
      pointerStart = undefined;
      return;
    }
    pointerStart = undefined;
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(sceneContent.children, true).find((intersection) => intersection.object.userData.objectId);
    const objectId = hit?.object.userData.objectId;
    if (selectedMesh?.material instanceof THREE.MeshStandardMaterial) {
      selectedMesh.material.emissive.setHex(0x000000);
    }
    selectedMesh = renderedObjects.find(({ object }) => object.id === objectId)?.mesh;
    if (selectedMesh?.material instanceof THREE.MeshStandardMaterial) {
      selectedMesh.material.emissive.setHex(0x12566a);
    }
    const selectedObject = renderedObjects.find(({ object }) => object.id === objectId)?.object;
    const label = document.querySelector<HTMLElement>("#selected-object");
    if (label) label.textContent = selectedObject ? `Selecionado: ${selectedObject.name}` : "Clique em um objeto para selecioná-lo";
  };
  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  renderer.domElement.addEventListener("pointerup", onPointerUp);
  document.querySelectorAll<HTMLButtonElement>(".viewer-tool[data-action^='view-']").forEach((button) => {
    button.disabled = false;
  });
  const animate = () => {
    frame = window.requestAnimationFrame(animate);
    const time = clock.getElapsedTime();
    if (isRotationEnabled) {
      sceneContent.rotation.y = time * 0.14;
      sceneContent.rotation.x = Math.sin(time * 0.22) * 0.08;
    }
    controls.update();
    renderer.render(scene, camera);
  };
  animate();

  disposeScene = () => {
    window.cancelAnimationFrame(frame);
    resizeObserver.disconnect();
    renderer.domElement.removeEventListener("pointerdown", onPointerDown);
    renderer.domElement.removeEventListener("pointerup", onPointerUp);
    controls.dispose();
    viewerActions = undefined;
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.GridHelper || object instanceof THREE.AxesHelper) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => material.dispose());
      }
    });
    renderer.dispose();
    renderer.domElement.remove();
  };
}

function render(): void {
  disposeScene?.();
  disposeScene = undefined;

  appRoot.innerHTML = page === "home"
    ? homePage()
    : page === "auth"
      ? authPage()
      : page === "dashboard"
        ? dashboardPage()
        : page === "integrations"
          ? integrationsPage()
          : viewerPage();
  document.body.classList.toggle("modal-open", page === "dashboard" && isCreateModalOpen);
  if (page === "viewer") {
    void mountScene(projects.find((project) => project.id === activeProjectId)).catch((error: unknown) => {
      console.error("Could not load the 3D viewer.", error);
      const host = document.querySelector<HTMLDivElement>("#three-canvas");
      if (host) {
        host.innerHTML = `<div class="webgl-fallback"><div>${icon("cube")}</div><strong>Não foi possível carregar a cena</strong><span>Atualize a página e tente novamente.</span></div>`;
      }
    });
  }
}

function navigate(nextPage: Page): void {
  page = nextPage;
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function closeCreateModal(): void {
  isCreateModalOpen = false;
  render();
  modalReturnFocus?.focus();
  modalReturnFocus = undefined;
}

appRoot.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;

  const pageButton = target.closest<HTMLElement>("[data-page]");
  if (pageButton) {
    const nextPage = pageButton.dataset.page;
    if (nextPage === "home" || nextPage === "auth" || nextPage === "dashboard" || nextPage === "viewer" || nextPage === "integrations") {
      event.preventDefault();
      activeProjectId = undefined;
      navigate(nextPage);
      return;
    }
  }

  const actionButton = target.closest<HTMLElement>("[data-action]");
  if (actionButton?.dataset.action === "create-project") {
    modalReturnFocus = actionButton;
    isCreateModalOpen = true;
    render();
    document.querySelector<HTMLInputElement>('[name="projectName"]')?.focus();
  } else if (actionButton?.dataset.action === "sign-out" && supabase) {
    void supabase.auth.signOut().then(({ error }) => {
      if (error) throw error;
    }).catch((error: unknown) => {
      console.error("Could not sign out of PolyMesh.", error);
      authStatus = "Não foi possível encerrar a sessão. Tente novamente.";
      render();
    });
  } else if ((actionButton?.dataset.action === "oauth-google" || actionButton?.dataset.action === "oauth-github") && supabase) {
    const provider = actionButton.dataset.action === "oauth-google" ? "google" : "github";
    actionButton.setAttribute("aria-busy", "true");
    authStatus = `Conectando com ${provider === "google" ? "Google" : "GitHub"}...`;
    render();
    void supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}/?auth=callback` },
    }).then(({ error }) => {
      if (error) throw error;
    }).catch((error: unknown) => {
      console.error(`Could not sign in with ${provider}.`, error);
      authStatus = `Não foi possível entrar com ${provider === "google" ? "Google" : "GitHub"}. Confira se o provedor OAuth está habilitado no Supabase.`;
      render();
    });
  } else if (actionButton?.dataset.action === "copy-mcp") {
    const config = {
      mcpServers: {
        polymesh: {
          command: "npm",
          args: ["--prefix", "/CAMINHO/ABSOLUTO/PolyMesh", "run", "mcp"],
        },
      },
    };
    const feedback = document.querySelector<HTMLElement>("#integration-feedback");
    if (!navigator.clipboard?.writeText) {
      if (feedback) feedback.textContent = "A cópia não está disponível neste contexto. Copie a configuração manualmente.";
      return;
    }
    void navigator.clipboard.writeText(JSON.stringify(config, null, 2)).then(() => {
      if (feedback) feedback.textContent = "Configuração copiada. Substitua o caminho de exemplo antes de usar.";
      actionButton.innerHTML = `${icon("check")} Copiado`;
    }).catch((error: unknown) => {
      console.error("Could not copy the MCP configuration.", error);
      if (feedback) feedback.textContent = "Não foi possível copiar. Verifique a permissão da área de transferência do navegador.";
    });
  } else if (actionButton?.dataset.action === "close-modal") {
    if (!target.closest(".project-modal") || target.closest("button[data-action='close-modal']")) {
      closeCreateModal();
    }
  } else if (actionButton?.dataset.action === "clear-search") {
    projectQuery = "";
    const input = document.querySelector<HTMLInputElement>("#project-search");
    if (input) input.value = "";
    const list = document.querySelector<HTMLDivElement>("#project-list");
    if (list) list.innerHTML = projectList();
  } else if (actionButton?.dataset.action === "open-project") {
    const projectId = actionButton.dataset.projectId;
    if (projectId && projects.some((project) => project.id === projectId)) {
      activeProjectId = projectId;
      navigate("viewer");
    }
  } else if (actionButton?.dataset.action === "fullscreen") {
    const viewport = document.querySelector<HTMLElement>(".viewport");
    if (viewport?.requestFullscreen) {
      void viewport.requestFullscreen().catch((error: unknown) => {
        console.error("Could not enter fullscreen mode.", error);
      });
    }
  } else if (actionButton?.dataset.action === "view-reset") {
    viewerActions?.resetView();
  } else if (actionButton?.dataset.action === "view-grid") {
    const visible = viewerActions?.toggleGrid();
    if (visible !== undefined) actionButton.setAttribute("aria-pressed", String(visible));
    actionButton.classList.toggle("is-active", visible === true);
  } else if (actionButton?.dataset.action === "view-wireframe") {
    const visible = viewerActions?.toggleWireframe();
    if (visible !== undefined) actionButton.setAttribute("aria-pressed", String(visible));
    actionButton.classList.toggle("is-active", visible === true);
  } else if (actionButton?.dataset.action === "view-rotation") {
    const enabled = viewerActions?.toggleRotation();
    if (enabled !== undefined) actionButton.setAttribute("aria-pressed", String(enabled));
    actionButton.classList.toggle("is-active", enabled === true);
    actionButton.title = enabled ? "Pausar rotação automática" : "Retomar rotação automática";
  }
});

appRoot.addEventListener("input", (event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement && target.id === "project-search") {
    projectQuery = target.value;
    const list = document.querySelector<HTMLDivElement>("#project-list");
    if (list) list.innerHTML = projectList();
    return;
  }

  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
    const errorMessage = document.querySelector<HTMLParagraphElement>("#project-form-error");
    if (errorMessage) errorMessage.hidden = true;
  }
});

appRoot.addEventListener("submit", async (event) => {
  const target = event.target;
  if (!(target instanceof HTMLFormElement)) return;

  if (target.id === "sign-in-form") {
    event.preventDefault();
    if (!supabase) return;
    const formData = new FormData(target);
    const email = String(formData.get("email") ?? "").trim();
    const submitButton = target.querySelector<HTMLButtonElement>("button[type='submit']");
    if (submitButton) submitButton.disabled = true;
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: `${window.location.origin}/?auth=callback` },
      });
      if (error) throw error;
      authStatus = "Confira seu e-mail para entrar no PolyMesh.";
    } catch (error) {
      console.error("Could not request a PolyMesh sign-in link.", error);
      authStatus = "Não foi possível enviar o link. Verifique o e-mail e as configurações de autenticação.";
    }
    render();
    return;
  }

  if (target.id !== "create-project-form") return;
  event.preventDefault();

  const formData = new FormData(target);
  const name = String(formData.get("projectName") ?? "").trim();
  const description = String(formData.get("projectDescription") ?? "").trim();
  const primitive = formData.get("primitive");
  if (!name || !isPrimitive(primitive)) return;

  if (authUser) {
    const submitButton = target.querySelector<HTMLButtonElement>("button[type='submit']");
    if (submitButton) submitButton.disabled = true;
    try {
      const document = await createCloudProject(name, description, primitive);
      projects = [
        projectFromDocument(document),
        ...projects.filter((project) => project.source === "cloud"),
        ...projects.filter((project) => project.source !== "cloud"),
      ];
      projectQuery = "";
      closeCreateModal();
    } catch (error) {
      console.error("Could not create a cloud PolyMesh project.", error);
      const errorMessage = document.querySelector<HTMLParagraphElement>("#project-form-error");
      if (errorMessage) {
        errorMessage.textContent = "Não foi possível salvar no Supabase. Confira sua sessão e tente novamente.";
        errorMessage.hidden = false;
      }
    }
    return;
  }

  const nextProject: Project = {
    id: crypto.randomUUID(),
    name,
    description,
    primitive,
    createdAt: new Date().toISOString(),
  };

  try {
    persistProjects([nextProject, ...projects]);
  } catch (error) {
    console.error("Could not save the new PolyMesh project.", error);
    const errorMessage = document.querySelector<HTMLParagraphElement>("#project-form-error");
    if (errorMessage) {
      errorMessage.textContent = "Não foi possível salvar neste navegador. Verifique o espaço disponível e tente novamente.";
      errorMessage.hidden = false;
    }
    return;
  }

  projectQuery = "";
  closeCreateModal();
});

appRoot.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && isCreateModalOpen) {
    closeCreateModal();
    return;
  }

  if (event.key === "Tab" && isCreateModalOpen) {
    const focusableElements = document.querySelectorAll<HTMLElement>(
      ".project-modal button:not([disabled]), .project-modal input:not([disabled]), .project-modal textarea:not([disabled]), .project-modal select:not([disabled])",
    );
    const first = focusableElements.item(0);
    const last = focusableElements.item(focusableElements.length - 1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
});

render();
initializeAuth();

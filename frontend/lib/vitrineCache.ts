// lib/vitrineCache.ts — USO EXCLUSIVO NO SERVIDOR (route handlers).
// Mapeia cada tabela do Supabase para as rotas públicas da vitrine que a exibem,
// para que /api/revalidate saiba o que invalidar após uma escrita.

export type Alvo = { path: string; type?: "page" | "layout" };

const SITEMAP: Alvo = { path: "/sitemap.xml" };
const HOME: Alvo = { path: "/" };

// Padrões dinâmicos ("/x/[slug]" + type "page") invalidam TODAS as páginas de
// detalhe daquele segmento — cobre também renomeação/troca de slug.
export const ROTAS_POR_TABELA: Record<string, Alvo[]> = {
  atracoes: [HOME, { path: "/atrativos" }, { path: "/atrativos/[slug]", type: "page" }, SITEMAP],
  atracao_pontos: [{ path: "/atrativos/[slug]", type: "page" }],
  comunidades: [HOME, { path: "/comunidades" }, { path: "/comunidades/[slug]", type: "page" }, SITEMAP],
  comunidade_pontos: [{ path: "/comunidades/[slug]", type: "page" }],
  eventos: [HOME, { path: "/eventos" }, { path: "/eventos/[slug]", type: "page" }, SITEMAP],
  blog: [HOME, { path: "/blog" }, { path: "/blog/[id]", type: "page" }, SITEMAP],
  gastronomia: [{ path: "/gastronomia" }, { path: "/gastronomia/[id]", type: "page" }],
  hoteis: [{ path: "/hospedagens" }, { path: "/hospedagens/[id]", type: "page" }],
  agencias: [{ path: "/agencias" }],
  roteiros_turisticos: [{ path: "/roteiros" }, { path: "/roteiros/[id]", type: "page" }],
  roteiros_turisticos_pontos: [{ path: "/roteiros/[id]", type: "page" }],
  aldeias: [{ path: "/aldeias" }, { path: "/aldeias/[id]", type: "page" }],
};

// Caminhos explícitos aceites em { paths: [...] }.
const ROTAS_FIXAS = new Set([
  "/", "/atrativos", "/eventos", "/gastronomia", "/hospedagens", "/agencias",
  "/roteiros", "/comunidades", "/aldeias", "/blog", "/sitemap.xml",
]);
const ROTA_DETALHE =
  /^\/(atrativos|comunidades|eventos|blog|gastronomia|hospedagens|roteiros|aldeias)\/[A-Za-z0-9_-]{1,200}$/;

export function caminhoPermitido(path: unknown): path is string {
  return typeof path === "string" && (ROTAS_FIXAS.has(path) || ROTA_DETALHE.test(path));
}

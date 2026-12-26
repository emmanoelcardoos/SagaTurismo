// app/api/revalidate/route.ts
// Revalidação sob demanda da vitrine pública.
//
// Autenticação (uma das duas):
//  1. Segredo REVALIDATE_SECRET no header `x-revalidate-secret` ou em `?secret=`
//     → usado pelo Database Webhook do Supabase.
//  2. Sessão de operador do portal (Authorization: Bearer <access_token>)
//     → usado pelos salvamentos em /portal-servicos (o segredo nunca vai ao cliente).
//
// Corpo aceite (JSON):
//  - Payload do Database Webhook: { type, table, schema, record, old_record }
//  - Ou chamada manual: { table?: string, tables?: string[], paths?: string[] }
import { timingSafeEqual } from "crypto";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { requirePortalUser } from "@/lib/serverAuth";
import { ROTAS_POR_TABELA, caminhoPermitido, type Alvo } from "@/lib/vitrineCache";

export const dynamic = "force-dynamic";

function segredoValido(recebido: string): boolean {
  const esperado = process.env.REVALIDATE_SECRET || "";
  if (!esperado || !recebido) return false;
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  const segredo = request.headers.get("x-revalidate-secret") || url.searchParams.get("secret") || "";

  if (segredo) {
    if (!segredoValido(segredo)) {
      return NextResponse.json({ error: "Segredo inválido." }, { status: 401 });
    }
  } else {
    const { error } = await requirePortalUser(request);
    if (error) return error;
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const tabelas = new Set<string>();
  if (typeof body?.table === "string") tabelas.add(body.table);
  if (Array.isArray(body?.tables)) body.tables.forEach((t: unknown) => typeof t === "string" && tabelas.add(t));

  const alvos = new Map<string, Alvo>();
  const ignoradas: string[] = [];
  for (const t of tabelas) {
    const rotas = ROTAS_POR_TABELA[t];
    if (!rotas) { ignoradas.push(t); continue; }
    rotas.forEach((r) => alvos.set(`${r.path}|${r.type ?? ""}`, r));
  }

  // Detalhe concreto do registo alterado (slug ou id, novo e antigo), quando vier do webhook.
  const segmentoPorSlug: Record<string, string> = { atracoes: "atrativos", comunidades: "comunidades", eventos: "eventos" };
  const seg = segmentoPorSlug[body?.table];
  if (seg) {
    for (const rec of [body?.record, body?.old_record]) {
      const p = rec?.slug ? `/${seg}/${rec.slug}` : null;
      if (caminhoPermitido(p)) alvos.set(`${p}|`, { path: p });
    }
  } else if (body?.table === "blog") {
    for (const rec of [body?.record, body?.old_record]) {
      const p = rec?.id ? `/blog/${rec.id}` : null;
      if (caminhoPermitido(p)) alvos.set(`${p}|`, { path: p });
    }
  }

  if (Array.isArray(body?.paths)) {
    for (const p of body.paths) {
      if (caminhoPermitido(p)) alvos.set(`${p}|`, { path: p });
    }
  }

  if (alvos.size === 0) {
    return NextResponse.json({ error: "Nada a revalidar.", ignoradas }, { status: 400 });
  }

  const revalidados: string[] = [];
  for (const { path, type } of alvos.values()) {
    if (type) revalidatePath(path, type);
    else revalidatePath(path);
    revalidados.push(type ? `${path} (${type})` : path);
  }

  return NextResponse.json({ revalidated: true, paths: revalidados, ignoradas, now: Date.now() });
}

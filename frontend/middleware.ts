// middleware.ts
// Modo de manutenção temporária do portal SagaTurismo.
//
// Ativação: variável de ambiente MAINTENANCE_MODE=true (Vercel → Settings → Environment Variables).
// Bypass opcional: defina MAINTENANCE_BYPASS_TOKEN e acesse qualquer página com
//   ?bypass=<token>   → grava um cookie e libera a navegação normal no seu navegador
//   ?bypass=sair      → remove o cookie
import { NextResponse, type NextRequest } from "next/server";

const ROTA_MANUTENCAO = "/manutencao";
const COOKIE_BYPASS = "saga_maintenance_bypass";

// Prefixos que nunca são bloqueados durante a manutenção.
const PREFIXOS_LIBERADOS = [
  "/_next",
  "/api",
  "/portal-servicos",
  "/fiscal",
  ROTA_MANUTENCAO,
];

const ARQUIVOS_LIBERADOS = ["/favicon.ico", "/robots.txt"];

// Qualquer caminho com extensão (ex.: /logop.png, /turismo.mp4) é tratado como arquivo estático de /public.
const ARQUIVO_ESTATICO = /\.[a-zA-Z0-9]+$/;

function rotaLiberada(pathname: string): boolean {
  if (ARQUIVOS_LIBERADOS.includes(pathname)) return true;
  if (ARQUIVO_ESTATICO.test(pathname)) return true;
  return PREFIXOS_LIBERADOS.some(
    (prefixo) => pathname === prefixo || pathname.startsWith(prefixo + "/")
  );
}

export function middleware(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const manutencaoAtiva = process.env.MAINTENANCE_MODE === "true";

  // Fora da manutenção: /manutencao não deve ficar acessível; o resto segue normal.
  if (!manutencaoAtiva) {
    if (pathname === ROTA_MANUTENCAO) {
      return NextResponse.redirect(new URL("/", request.url));
    }
    return NextResponse.next();
  }

  if (rotaLiberada(pathname)) return NextResponse.next();

  // ── Bypass por token (para testar o site durante a manutenção) ──
  const tokenBypass = process.env.MAINTENANCE_BYPASS_TOKEN;
  const bypassParam = searchParams.get("bypass");

  if (bypassParam === "sair") {
    const url = request.nextUrl.clone();
    url.searchParams.delete("bypass");
    const res = NextResponse.redirect(url);
    res.cookies.delete(COOKIE_BYPASS);
    return res;
  }

  if (tokenBypass && bypassParam === tokenBypass) {
    const url = request.nextUrl.clone();
    url.searchParams.delete("bypass");
    const res = NextResponse.redirect(url);
    res.cookies.set(COOKIE_BYPASS, tokenBypass, {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 12, // 12 horas
    });
    return res;
  }

  if (tokenBypass && request.cookies.get(COOKIE_BYPASS)?.value === tokenBypass) {
    return NextResponse.next();
  }

  // ── Bloqueio: mantém a URL original e serve /manutencao com 503 ──
  const url = request.nextUrl.clone();
  url.pathname = ROTA_MANUTENCAO;
  url.search = "";

  const res = NextResponse.rewrite(url, { status: 503 });
  res.headers.set("Retry-After", "3600");
  res.headers.set("Cache-Control", "no-store, max-age=0");
  res.headers.set("X-Robots-Tag", "noindex");
  return res;
}

export const config = {
  // Exclui assets internos do Next já no matcher (evita executar o middleware à toa).
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};

import { NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  isEmailValido,
  isUuidValido,
  mascararEmail,
  normalizarEmail,
  verificarAssinaturaEmail,
} from '@/lib/newsletterUnsubscribe';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Robots-Tag': 'noindex, nofollow',
};

type CredencialDescadastro =
  | { modo: 'token'; token: string }
  | { modo: 'assinado'; email: string }
  | { modo: 'invalido'; status: number; erro: string };

interface InscritoNewsletter {
  id: string | number;
  email: string;
  ativo: boolean | null;
  descadastrado_em: string | null;
}

function criarSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;

  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function extrairCredencial(
  tokenRaw: unknown,
  emailRaw: unknown,
  sigRaw: unknown
): CredencialDescadastro {
  const token = String(tokenRaw || '').trim();
  if (token) {
    if (!isUuidValido(token)) {
      return {
        modo: 'invalido',
        status: 400,
        erro: 'Link de descadastro inválido ou corrompido.',
      };
    }
    return { modo: 'token', token };
  }

  const email = normalizarEmail(emailRaw);
  const sig = String(sigRaw || '').trim();

  if (email || sig) {
    if (!email || !sig || !isEmailValido(email)) {
      return {
        modo: 'invalido',
        status: 400,
        erro: 'Link de descadastro incompleto ou inválido.',
      };
    }
    if (!verificarAssinaturaEmail(email, sig)) {
      return {
        modo: 'invalido',
        status: 403,
        erro: 'Assinatura de validação inválida ou expirada.',
      };
    }
    return { modo: 'assinado', email };
  }

  return {
    modo: 'invalido',
    status: 400,
    erro: 'Parâmetro de verificação ausente. Utilize o link enviado no rodapé da newsletter.',
  };
}

async function buscarInscrito(
  supabaseAdmin: SupabaseClient,
  credencial: Exclude<CredencialDescadastro, { modo: 'invalido' }>
): Promise<{
  inscrito: InscritoNewsletter | null;
  erroColunaAusente?: boolean;
  erro?: unknown;
}> {
  const colunas = 'id, email, ativo, descadastrado_em';

  if (credencial.modo === 'token') {
    const { data, error } = await supabaseAdmin
      .from('newsletter_inscritos')
      .select(colunas)
      .eq('token_descadastro', credencial.token)
      .maybeSingle();

    if (error) {
      if (error.code === '42703') {
        return { inscrito: null, erroColunaAusente: true, erro: error };
      }
      return { inscrito: null, erro: error };
    }
    return { inscrito: (data as InscritoNewsletter | null) ?? null };
  }

  // Modo assinado (?email=...&sig=...): busca exata primeiro, depois case-insensitive sem wildcards
  const { data: exato, error: erroExato } = await supabaseAdmin
    .from('newsletter_inscritos')
    .select(colunas)
    .eq('email', credencial.email)
    .maybeSingle();

  if (erroExato) {
    if (erroExato.code === '42703') {
      return { inscrito: null, erroColunaAusente: true, erro: erroExato };
    }
    return { inscrito: null, erro: erroExato };
  }
  if (exato) {
    return { inscrito: exato as InscritoNewsletter };
  }

  // Fallback para registros legados cadastrados com letras maiúsculas
  const emailEscapado = credencial.email.replace(/[%_\\]/g, '\\$&');
  const { data: listaCase, error: erroCase } = await supabaseAdmin
    .from('newsletter_inscritos')
    .select(colunas)
    .ilike('email', emailEscapado)
    .limit(1);

  if (erroCase) {
    if (erroCase.code === '42703') {
      return { inscrito: null, erroColunaAusente: true, erro: erroCase };
    }
    return { inscrito: null, erro: erroCase };
  }

  return { inscrito: (listaCase?.[0] as InscritoNewsletter | undefined) ?? null };
}

/**
 * GET /api/newsletter/descadastrar?token=... (ou ?email=...&sig=...)
 * Apenas valida o link e retorna o estado atual do inscrito (sem descadastrar no GET,
 * evitando que scanners de links de e-mail cancelem inscrições automaticamente).
 */
export async function GET(request: Request) {
  try {
    const supabaseAdmin = criarSupabaseAdmin();
    if (!supabaseAdmin) {
      console.error('[NEWSLETTER DESCADASTRAR] Variáveis do Supabase não configuradas.');
      return NextResponse.json(
        { sucesso: false, erro: 'Serviço temporariamente indisponível.' },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }

    const { searchParams } = new URL(request.url);
    const credencial = extrairCredencial(
      searchParams.get('token'),
      searchParams.get('email'),
      searchParams.get('sig')
    );

    if (credencial.modo === 'invalido') {
      return NextResponse.json(
        { sucesso: false, erro: credencial.erro },
        { status: credencial.status, headers: NO_STORE_HEADERS }
      );
    }

    const resultado = await buscarInscrito(supabaseAdmin, credencial);

    if (resultado.erroColunaAusente) {
      console.error(
        '[NEWSLETTER DESCADASTRAR] Colunas de descadastro ausentes em newsletter_inscritos:',
        resultado.erro
      );
      return NextResponse.json(
        {
          sucesso: false,
          erro: 'Serviço de descadastro em atualização. Tente novamente em instantes.',
        },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }

    if (resultado.erro) {
      console.error('[NEWSLETTER DESCADASTRAR] Erro ao consultar inscrito:', resultado.erro);
      return NextResponse.json(
        { sucesso: false, erro: 'Não foi possível validar sua solicitação.' },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    if (!resultado.inscrito) {
      return NextResponse.json(
        {
          sucesso: false,
          erro: 'Inscrição não localizada. Verifique se utilizou o link mais recente enviado no seu e-mail.',
        },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const ativo = resultado.inscrito.ativo !== false;

    return NextResponse.json(
      {
        sucesso: true,
        ativo,
        jaDescadastrado: !ativo,
        emailMascarado: mascararEmail(resultado.inscrito.email),
        descadastradoEm: resultado.inscrito.descadastrado_em,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error('[NEWSLETTER DESCADASTRAR GET] Erro inesperado:', error);
    return NextResponse.json(
      { sucesso: false, erro: 'Erro interno ao processar a consulta.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

/**
 * POST /api/newsletter/descadastrar
 * Processa o cancelamento de forma segura e idempotente (soft-unsubscribe:
 * ativo = false, descadastrado_em = now()).
 *
 * Aceita credenciais no corpo JSON ({ token } ou { email, sig }) e também na querystring
 * (suporte ao RFC 8058 List-Unsubscribe-Post: List-Unsubscribe=One-Click do Resend/Gmail).
 */
export async function POST(request: Request) {
  try {
    const supabaseAdmin = criarSupabaseAdmin();
    if (!supabaseAdmin) {
      console.error('[NEWSLETTER DESCADASTRAR] Variáveis do Supabase não configuradas.');
      return NextResponse.json(
        { sucesso: false, erro: 'Serviço temporariamente indisponível.' },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }

    const { searchParams } = new URL(request.url);
    let body: Record<string, unknown> = {};

    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      try {
        body = (await request.json()) ?? {};
      } catch {
        return NextResponse.json(
          { sucesso: false, erro: 'Corpo da requisição inválido.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
    }

    const credencial = extrairCredencial(
      body.token ?? searchParams.get('token'),
      body.email ?? searchParams.get('email'),
      body.sig ?? searchParams.get('sig')
    );

    if (credencial.modo === 'invalido') {
      return NextResponse.json(
        { sucesso: false, erro: credencial.erro },
        { status: credencial.status, headers: NO_STORE_HEADERS }
      );
    }

    const resultado = await buscarInscrito(supabaseAdmin, credencial);

    if (resultado.erroColunaAusente) {
      console.error(
        '[NEWSLETTER DESCADASTRAR] Colunas de descadastro ausentes em newsletter_inscritos:',
        resultado.erro
      );
      return NextResponse.json(
        {
          sucesso: false,
          erro: 'Serviço de descadastro em atualização. Tente novamente em instantes.',
        },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }

    if (resultado.erro) {
      console.error('[NEWSLETTER DESCADASTRAR] Erro ao consultar inscrito:', resultado.erro);
      return NextResponse.json(
        { sucesso: false, erro: 'Não foi possível localizar sua inscrição.' },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    if (!resultado.inscrito) {
      return NextResponse.json(
        {
          sucesso: false,
          erro: 'Inscrição não localizada. Verifique se utilizou o link enviado no seu e-mail.',
        },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const emailMascarado = mascararEmail(resultado.inscrito.email);

    // Idempotência: se já estiver inativo, preserva a data original de descadastro.
    if (resultado.inscrito.ativo === false) {
      return NextResponse.json(
        {
          sucesso: true,
          jaDescadastrado: true,
          emailMascarado,
          descadastradoEm: resultado.inscrito.descadastrado_em,
          mensagem: 'Sua inscrição na newsletter já havia sido cancelada anteriormente.',
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    const agoraIso = new Date().toISOString();
    const { data: atualizado, error: updateError } = await supabaseAdmin
      .from('newsletter_inscritos')
      .update({
        ativo: false,
        descadastrado_em: agoraIso,
      })
      .eq('id', resultado.inscrito.id)
      .select('descadastrado_em')
      .maybeSingle();

    if (updateError) {
      console.error('[NEWSLETTER DESCADASTRAR] Erro ao atualizar registro:', updateError);
      return NextResponse.json(
        { sucesso: false, erro: 'Não foi possível concluir o descadastro. Tente novamente.' },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        sucesso: true,
        jaDescadastrado: false,
        emailMascarado,
        descadastradoEm: atualizado?.descadastrado_em ?? agoraIso,
        mensagem: 'Sua inscrição na newsletter foi cancelada com sucesso.',
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error('[NEWSLETTER DESCADASTRAR POST] Erro inesperado:', error);
    return NextResponse.json(
      { sucesso: false, erro: 'Erro interno no servidor.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

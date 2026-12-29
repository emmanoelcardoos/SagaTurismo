'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Compass,
  Loader2,
  Mail,
  MailX,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { jakarta, inter } from '@/lib/fonts';

type EstadoTela =
  | 'validando'
  | 'confirmar'
  | 'processando'
  | 'concluido'
  | 'ja_descadastrado'
  | 'invalido'
  | 'erro';

interface DadosInscrito {
  emailMascarado: string | null;
  descadastradoEm: string | null;
  mensagem: string | null;
}

function formatarDataHora(iso: string | null): string | null {
  if (!iso) return null;
  try {
    const data = new Date(iso);
    if (Number.isNaN(data.getTime())) return null;
    return new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'long',
      timeStyle: 'short',
    }).format(data);
  } catch {
    return null;
  }
}

export default function DescadastrarClient() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token')?.trim() || '';
  const email = searchParams.get('email')?.trim() || '';
  const sig = searchParams.get('sig')?.trim() || '';

  const [estado, setEstado] = useState<EstadoTela>('validando');
  const [dados, setDados] = useState<DadosInscrito>({
    emailMascarado: null,
    descadastradoEm: null,
    mensagem: null,
  });

  const validarLink = useCallback(async () => {
    if (!token && !(email && sig)) {
      setEstado('invalido');
      setDados({
        emailMascarado: null,
        descadastradoEm: null,
        mensagem:
          'Este link de descadastro está incompleto. Por segurança, utilize o link exclusivo disponível no rodapé de qualquer e-mail da nossa newsletter.',
      });
      return;
    }

    setEstado('validando');

    try {
      const qs = new URLSearchParams();
      if (token) {
        qs.set('token', token);
      } else {
        qs.set('email', email);
        qs.set('sig', sig);
      }

      const resposta = await fetch(`/api/newsletter/descadastrar?${qs.toString()}`, {
        method: 'GET',
        cache: 'no-store',
      });
      const json = await resposta.json().catch(() => ({}));

      if (!resposta.ok || !json?.sucesso) {
        if (resposta.status === 400 || resposta.status === 403 || resposta.status === 404) {
          setEstado('invalido');
        } else {
          setEstado('erro');
        }
        setDados({
          emailMascarado: null,
          descadastradoEm: null,
          mensagem:
            json?.erro ||
            'Não foi possível validar o link de descadastro neste momento.',
        });
        return;
      }

      setDados({
        emailMascarado: json.emailMascarado ?? null,
        descadastradoEm: json.descadastradoEm ?? null,
        mensagem: null,
      });

      if (json.jaDescadastrado || json.ativo === false) {
        setEstado('ja_descadastrado');
      } else {
        setEstado('confirmar');
      }
    } catch {
      setEstado('erro');
      setDados({
        emailMascarado: null,
        descadastradoEm: null,
        mensagem:
          'Erro de conexão ao verificar sua inscrição. Verifique sua internet e tente novamente.',
      });
    }
  }, [token, email, sig]);

  useEffect(() => {
    validarLink();
  }, [validarLink]);

  async function handleConfirmarDescadastro() {
    setEstado('processando');

    try {
      const payload = token ? { token } : { email, sig };
      const resposta = await fetch('/api/newsletter/descadastrar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await resposta.json().catch(() => ({}));

      if (!resposta.ok || !json?.sucesso) {
        if (resposta.status === 400 || resposta.status === 403 || resposta.status === 404) {
          setEstado('invalido');
        } else {
          setEstado('erro');
        }
        setDados((prev) => ({
          ...prev,
          mensagem:
            json?.erro || 'Não foi possível cancelar sua inscrição. Tente novamente.',
        }));
        return;
      }

      setDados({
        emailMascarado: json.emailMascarado ?? dados.emailMascarado,
        descadastradoEm: json.descadastradoEm ?? null,
        mensagem: json.mensagem ?? null,
      });
      setEstado(json.jaDescadastrado ? 'ja_descadastrado' : 'concluido');
    } catch {
      setEstado('erro');
      setDados((prev) => ({
        ...prev,
        mensagem: 'Erro de conexão ao processar o cancelamento. Tente novamente.',
      }));
    }
  }

  const dataFormatada = formatarDataHora(dados.descadastradoEm);

  return (
    <main
      className={`${inter.className} min-h-[calc(100vh-12rem)] bg-[#FDFCF7] text-slate-900 pt-28 md:pt-36 pb-20 px-4 sm:px-6`}
    >
      <div className="max-w-xl mx-auto">
        {/* Badge institucional */}
        <div className="flex justify-center mb-6">
          <span
            className={`${jakarta.className} inline-flex items-center gap-2 bg-white border border-slate-200/80 text-[#00577C] px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-[0.2em] shadow-sm`}
          >
            <Mail size={13} className="text-[#009640]" />
            Newsletter Oficial · SagaTurismo
          </span>
        </div>

        {/* Card principal */}
        <div className="bg-white rounded-3xl md:rounded-[2.25rem] border border-slate-200/90 shadow-[0_20px_60px_-20px_rgba(0,87,124,0.12)] overflow-hidden relative">
          {/* Barra superior da identidade visual */}
          <div className="h-1.5 w-full bg-gradient-to-r from-[#00577C] via-[#F9C400] to-[#009640]" />

          <div className="p-7 sm:p-10 md:p-12 text-center">
            {/* ── VALIDANDO ── */}
            {estado === 'validando' && (
              <div className="py-8 flex flex-col items-center">
                <div className="w-16 h-16 rounded-2xl bg-[#00577C]/10 flex items-center justify-center mb-6">
                  <Loader2 className="w-8 h-8 text-[#00577C] animate-spin" />
                </div>
                <h1
                  className={`${jakarta.className} text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mb-2`}
                >
                  Verificando seu link...
                </h1>
                <p className="text-sm sm:text-base text-slate-500 font-medium max-w-sm">
                  Aguarde um instante enquanto validamos com segurança os dados da sua inscrição.
                </p>
              </div>
            )}

            {/* ── CONFIRMAÇÃO ── */}
            {(estado === 'confirmar' || estado === 'processando') && (
              <div className="flex flex-col items-center">
                <div className="w-16 h-16 rounded-2xl bg-[#00577C]/10 text-[#00577C] flex items-center justify-center mb-6">
                  <MailX className="w-8 h-8" strokeWidth={2.2} />
                </div>

                <h1
                  className={`${jakarta.className} text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mb-3`}
                >
                  Cancelar inscrição na newsletter?
                </h1>

                <p className="text-sm sm:text-base text-slate-600 leading-relaxed font-medium mb-6 max-w-md">
                  Você deixará de receber novidades, roteiros e avisos de eventos do portal de
                  turismo de São Geraldo do Araguaia.
                </p>

                {dados.emailMascarado && (
                  <div className="w-full bg-[#FDFCF7] border border-slate-200 rounded-2xl px-5 py-4 mb-6 text-left flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400 mb-0.5">
                        E-mail identificado
                      </p>
                      <p className="text-sm sm:text-base font-bold text-slate-800 truncate">
                        {dados.emailMascarado}
                      </p>
                    </div>
                    <span className="shrink-0 inline-flex items-center gap-1 bg-emerald-50 text-[#009640] border border-emerald-200/70 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider">
                      <ShieldCheck size={12} />
                      Ativo
                    </span>
                  </div>
                )}

                <div className="w-full flex flex-col gap-3">
                  <button
                    type="button"
                    onClick={handleConfirmarDescadastro}
                    disabled={estado === 'processando'}
                    className={`${jakarta.className} w-full bg-[#00577C] hover:bg-[#004a6b] text-white px-6 py-4 rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg shadow-[#00577C]/20 transition-all flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed`}
                  >
                    {estado === 'processando' ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        Processando cancelamento...
                      </>
                    ) : (
                      'Confirmar cancelamento'
                    )}
                  </button>

                  <Link
                    href="/"
                    className={`${jakarta.className} w-full bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 px-6 py-3.5 rounded-2xl font-bold text-xs uppercase tracking-widest transition-colors inline-flex items-center justify-center gap-2`}
                  >
                    <ArrowLeft size={15} />
                    Manter inscrição e voltar ao site
                  </Link>
                </div>

                <p className="text-xs text-slate-400 mt-6 leading-relaxed max-w-md">
                  Comunicações essenciais de serviços públicos solicitados por você (como a
                  Carteira Digital de Residente ou protocolos de suporte) não são afetadas.
                </p>
              </div>
            )}

            {/* ── CONCLUÍDO / JÁ DESCADASTRADO ── */}
            {(estado === 'concluido' || estado === 'ja_descadastrado') && (
              <div className="flex flex-col items-center">
                <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-[#009640] border border-emerald-100 flex items-center justify-center mb-6">
                  <CheckCircle2 className="w-9 h-9" strokeWidth={2.2} />
                </div>

                <h1
                  className={`${jakarta.className} text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mb-3`}
                >
                  {estado === 'ja_descadastrado'
                    ? 'Sua inscrição já está cancelada'
                    : 'Inscrição cancelada com sucesso'}
                </h1>

                <p className="text-sm sm:text-base text-slate-600 leading-relaxed font-medium mb-6 max-w-md">
                  {estado === 'ja_descadastrado'
                    ? 'Este endereço já estava desativado na nossa base de newsletter e não receberá novos informativos.'
                    : 'Pronto! Seu e-mail foi marcado como inativo na nossa lista e não receberá mais campanhas da newsletter.'}
                </p>

                {dados.emailMascarado && (
                  <div className="w-full bg-[#FDFCF7] border border-slate-200 rounded-2xl px-5 py-4 mb-7 text-left space-y-1">
                    <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">
                      Registro atualizado
                    </p>
                    <p className="text-sm sm:text-base font-bold text-slate-800 break-all">
                      {dados.emailMascarado}
                    </p>
                    {dataFormatada && (
                      <p className="text-xs text-slate-500">
                        Cancelado em {dataFormatada}
                      </p>
                    )}
                  </div>
                )}

                <div className="w-full flex flex-col sm:flex-row gap-3">
                  <Link
                    href="/"
                    className={`${jakarta.className} flex-1 bg-[#00577C] hover:bg-[#004a6b] text-white px-6 py-4 rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg shadow-[#00577C]/20 transition-all inline-flex items-center justify-center gap-2`}
                  >
                    <ArrowLeft size={15} />
                    Voltar ao site
                  </Link>

                  <Link
                    href="/atrativos"
                    className={`${jakarta.className} flex-1 bg-slate-50 hover:bg-slate-100 text-[#00577C] border border-slate-200 px-6 py-4 rounded-2xl font-black text-xs uppercase tracking-widest transition-colors inline-flex items-center justify-center gap-2`}
                  >
                    <Compass size={15} />
                    Explorar destino
                  </Link>
                </div>
              </div>
            )}

            {/* ── LINK INVÁLIDO / AUSENTE ── */}
            {estado === 'invalido' && (
              <div className="flex flex-col items-center">
                <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center mb-6">
                  <AlertTriangle className="w-8 h-8" strokeWidth={2.2} />
                </div>

                <h1
                  className={`${jakarta.className} text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mb-3`}
                >
                  Link de descadastro inválido
                </h1>

                <p className="text-sm sm:text-base text-slate-600 leading-relaxed font-medium mb-7 max-w-md">
                  {dados.mensagem ||
                    'Não conseguimos validar este link. Utilize o link exclusivo enviado no rodapé do e-mail da newsletter.'}
                </p>

                <div className="w-full flex flex-col sm:flex-row gap-3">
                  <Link
                    href="/"
                    className={`${jakarta.className} flex-1 bg-[#00577C] hover:bg-[#004a6b] text-white px-6 py-4 rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg shadow-[#00577C]/20 transition-all inline-flex items-center justify-center gap-2`}
                  >
                    <ArrowLeft size={15} />
                    Voltar ao site
                  </Link>

                  <Link
                    href="/suporte"
                    className={`${jakarta.className} flex-1 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 px-6 py-4 rounded-2xl font-black text-xs uppercase tracking-widest transition-colors inline-flex items-center justify-center gap-2`}
                  >
                    Precisa de ajuda?
                  </Link>
                </div>
              </div>
            )}

            {/* ── ERRO TEMPORÁRIO ── */}
            {estado === 'erro' && (
              <div className="flex flex-col items-center">
                <div className="w-16 h-16 rounded-2xl bg-red-50 text-red-600 border border-red-100 flex items-center justify-center mb-6">
                  <AlertTriangle className="w-8 h-8" strokeWidth={2.2} />
                </div>

                <h1
                  className={`${jakarta.className} text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mb-3`}
                >
                  Não foi possível concluir
                </h1>

                <p className="text-sm sm:text-base text-slate-600 leading-relaxed font-medium mb-7 max-w-md">
                  {dados.mensagem ||
                    'Ocorreu uma instabilidade temporária ao processar sua solicitação.'}
                </p>

                <div className="w-full flex flex-col sm:flex-row gap-3">
                  <button
                    type="button"
                    onClick={validarLink}
                    className={`${jakarta.className} flex-1 bg-[#00577C] hover:bg-[#004a6b] text-white px-6 py-4 rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg shadow-[#00577C]/20 transition-all inline-flex items-center justify-center gap-2`}
                  >
                    <RefreshCw size={15} />
                    Tentar novamente
                  </button>

                  <Link
                    href="/"
                    className={`${jakarta.className} flex-1 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 px-6 py-4 rounded-2xl font-black text-xs uppercase tracking-widest transition-colors inline-flex items-center justify-center gap-2`}
                  >
                    <ArrowLeft size={15} />
                    Voltar ao site
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Rodapé informativo LGPD */}
        <p className="text-center text-xs text-slate-400 mt-6 leading-relaxed">
          Seus dados são tratados em conformidade com a{' '}
          <Link
            href="/privacidade"
            className="font-semibold text-[#00577C] hover:underline underline-offset-2"
          >
            Política de Privacidade
          </Link>{' '}
          da Secretaria Municipal de Turismo de São Geraldo do Araguaia.
        </p>
      </div>
    </main>
  );
}

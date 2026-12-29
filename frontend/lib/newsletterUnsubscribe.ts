// lib/newsletterUnsubscribe.ts — USO EXCLUSIVO NO SERVIDOR (Route Handlers / Server Components).
// Não importar em componentes "use client".
import { createHmac, createHash, timingSafeEqual } from 'crypto';

const SITE_URL = (
  process.env.NEXT_PUBLIC_APP_URL ||
  'https://turismo.saogeraldodoaraguaia.pa.gov.br'
).replace(/\/$/, '');

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function getUnsubscribeSecret(): string {
  return process.env.NEWSLETTER_UNSUBSCRIBE_SECRET || '';
}

function compararSeguro(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function normalizarEmail(email: unknown): string {
  return String(email || '').trim().toLowerCase();
}

export function isEmailValido(email: string): boolean {
  return email.length >= 5 && email.length <= 254 && EMAIL_REGEX.test(email);
}

export function isUuidValido(valor: unknown): boolean {
  return UUID_REGEX.test(String(valor || '').trim());
}

/**
 * Gera assinatura HMAC-SHA256 (hex) para o modo ?email=...&sig=...
 * Requer NEWSLETTER_UNSUBSCRIBE_SECRET configurada no servidor.
 */
export function assinarEmailDescadastro(email: string): string {
  const secret = getUnsubscribeSecret();
  if (!secret) {
    throw new Error('NEWSLETTER_UNSUBSCRIBE_SECRET não configurada.');
  }
  const normalizado = normalizarEmail(email);
  return createHmac('sha256', secret)
    .update(`newsletter:unsubscribe:${normalizado}`)
    .digest('hex');
}

/**
 * Valida a assinatura HMAC-SHA256 de um e-mail (suporta hex e base64url).
 */
export function verificarAssinaturaEmail(email: string, sig: string): boolean {
  const secret = getUnsubscribeSecret();
  const assinaturaRecebida = String(sig || '').trim();
  const normalizado = normalizarEmail(email);

  if (!secret || !assinaturaRecebida || !isEmailValido(normalizado)) {
    return false;
  }

  const hmacHex = createHmac('sha256', secret)
    .update(`newsletter:unsubscribe:${normalizado}`)
    .digest('hex');

  const hmacBase64Url = createHmac('sha256', secret)
    .update(`newsletter:unsubscribe:${normalizado}`)
    .digest('base64url');

  return (
    compararSeguro(assinaturaRecebida, hmacHex) ||
    compararSeguro(assinaturaRecebida, hmacBase64Url)
  );
}

/**
 * Mascara o e-mail para exibição segura na tela de confirmação (LGPD).
 * Ex.: "emmanoel.cardoso@gmail.com" -> "em***so@gmail.com"
 */
export function mascararEmail(email: string): string {
  const normalizado = normalizarEmail(email);
  const [local, dominio] = normalizado.split('@');
  if (!local || !dominio) return '***';

  if (local.length <= 2) {
    return `${local[0]}***@${dominio}`;
  }
  if (local.length <= 5) {
    return `${local.slice(0, 2)}***@${dominio}`;
  }
  return `${local.slice(0, 2)}***${local.slice(-2)}@${dominio}`;
}

/**
 * Monta o link oficial de descadastro por token único (formato preferencial para Resend).
 */
export function gerarUrlDescadastroPorToken(token: string): string {
  return `${SITE_URL}/newsletter/descadastrar?token=${encodeURIComponent(token)}`;
}

/**
 * Monta o link oficial de descadastro por e-mail assinado (formato alternativo para Resend).
 */
export function gerarUrlDescadastroAssinada(email: string): string {
  const normalizado = normalizarEmail(email);
  const sig = assinarEmailDescadastro(normalizado);
  return `${SITE_URL}/newsletter/descadastrar?email=${encodeURIComponent(normalizado)}&sig=${encodeURIComponent(sig)}`;
}

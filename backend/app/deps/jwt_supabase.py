"""
Validação local dos access tokens do Supabase Auth.

A assinatura é verificada com a chave pública do projeto (JWKS), mantida em cache,
sem chamada de rede por requisição. Falhas de rede nunca são tratadas como token
inválido: levantam AutenticacaoIndisponivel (503), e não TokenInvalido (401).
"""

import os
import threading
import time
from typing import Any, Dict, Optional

import httpx
import jwt
from supabase import Client
from supabase_auth.errors import AuthApiError

JWKS_TTL = 600  # segundos até tentar renovar as chaves
JWKS_INTERVALO_MINIMO = 30  # evita que tokens com kid desconhecido gerem uma busca cada
JWKS_INTERVALO_SEM_CHAVES = 3
TIMEOUT_REDE = 4.0
TENTATIVAS = 2
TOLERANCIA_RELOGIO = 30

ALGORITMOS_ASSIMETRICOS = {"ES256", "RS256"}


class TokenInvalido(Exception):
    """O token foi analisado e rejeitado."""


class AutenticacaoIndisponivel(Exception):
    """Não foi possível verificar o token (rede/Supabase fora). Nada se sabe sobre a sessão."""


class CacheJWKS:
    def __init__(self, url: str):
        self._url = url
        self._lock = threading.Lock()
        self._chaves: Dict[str, jwt.PyJWK] = {}
        self._renovado_em = float("-inf")
        self._tentado_em = float("-inf")
        self._ultima_falhou = False

    def obter(self, kid: str) -> jwt.PyJWK:
        chave = self._chaves.get(kid)
        if chave and time.monotonic() - self._renovado_em < JWKS_TTL:
            return chave

        if chave:
            # Cache vencido, mas utilizável: só uma thread renova e as outras não esperam.
            if self._lock.acquire(blocking=False):
                try:
                    self._renovar(tentativas=1)
                finally:
                    self._lock.release()
        else:
            with self._lock:
                if kid not in self._chaves:
                    self._renovar(tentativas=TENTATIVAS)

        chave = self._chaves.get(kid)
        if chave:
            return chave
        if self._ultima_falhou:
            raise AutenticacaoIndisponivel("JWKS do Supabase indisponível")
        raise TokenInvalido("chave de assinatura desconhecida")

    def _renovar(self, tentativas: int) -> None:
        intervalo = JWKS_INTERVALO_MINIMO if self._chaves else JWKS_INTERVALO_SEM_CHAVES
        if time.monotonic() - self._tentado_em < intervalo:
            return

        for tentativa in range(1, tentativas + 1):
            try:
                resp = httpx.get(self._url, timeout=TIMEOUT_REDE)
                resp.raise_for_status()
                self._chaves = {
                    item["kid"]: jwt.PyJWK(item)
                    for item in resp.json()["keys"]
                    if item.get("kid") and item.get("alg") in ALGORITMOS_ASSIMETRICOS
                }
                self._renovado_em = time.monotonic()
                self._ultima_falhou = False
                break
            except Exception as e:
                self._ultima_falhou = True
                print(f"[AUTH PORTAL] Falha ao obter JWKS (tentativa {tentativa}/{tentativas}): {e!r}")
        self._tentado_em = time.monotonic()


class ValidadorToken:
    def __init__(self, supabase_url: str, cliente: Client):
        self._jwks = CacheJWKS(f"{supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json")
        self._cliente = cliente

    def validar(self, token: str) -> Dict[str, Any]:
        """Devolve as claims (inclui sub e email) de um token válido."""
        try:
            cabecalho = jwt.get_unverified_header(token)
        except jwt.InvalidTokenError as e:
            raise TokenInvalido(str(e)) from e

        alg, kid = cabecalho.get("alg"), cabecalho.get("kid")

        if alg in ALGORITMOS_ASSIMETRICOS and kid:
            chave = self._jwks.obter(kid)
            return self._decodificar(token, chave.key, chave.algorithm_name)

        if alg == "HS256":
            # Segredo legado do Supabase: usado se o projeto ainda não assinar com a chave do JWKS.
            segredo = os.getenv("SUPABASE_JWT_SECRET", "").strip()
            if segredo:
                return self._decodificar(token, segredo, "HS256")
            return self._validar_remoto(token)

        raise TokenInvalido(f"algoritmo não suportado: {alg}")

    @staticmethod
    def _decodificar(token: str, chave: Any, algoritmo: str) -> Dict[str, Any]:
        try:
            return jwt.decode(
                token,
                chave,
                algorithms=[algoritmo],
                audience="authenticated",
                leeway=TOLERANCIA_RELOGIO,
                options={"require": ["exp", "sub"]},
            )
        except jwt.InvalidTokenError as e:
            raise TokenInvalido(str(e)) from e

    def _validar_remoto(self, token: str) -> Dict[str, Any]:
        erro: Optional[Exception] = None
        for _ in range(TENTATIVAS):
            try:
                resp = self._cliente.auth.get_user(token)
                user = getattr(resp, "user", None)
                if not user:
                    raise TokenInvalido("usuário não encontrado")
                return {"sub": user.id, "email": user.email}
            except TokenInvalido:
                raise
            except AuthApiError as e:
                if e.status < 500 and e.status != 429:
                    raise TokenInvalido(str(e)) from e
                erro = e
            except Exception as e:
                erro = e
        raise AutenticacaoIndisponivel(repr(erro))

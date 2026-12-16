import os
from dataclasses import dataclass
from typing import Optional, Set
from fastapi import Header, HTTPException, status
from supabase import create_client, Client
from dotenv import load_dotenv

from app.deps.jwt_supabase import AutenticacaoIndisponivel, TokenInvalido, ValidadorToken

load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
_supabase_auth: Client = create_client(SUPABASE_URL, SUPABASE_KEY)
_validador = ValidadorToken(SUPABASE_URL, _supabase_auth)

DEFAULT_ADMIN_EMAILS = {
    "emmanoel.cardoso09@gmail.com",
    "planejamentosaga@gmail.com",
}


@dataclass
class OperadorAutenticado:
    user_id: Optional[str]
    email: str


def get_admin_emails() -> Set[str]:
    raw = os.getenv("PORTAL_ADMIN_EMAILS", "").strip()
    if not raw:
        return set(DEFAULT_ADMIN_EMAILS)
    emails = {item.strip().lower() for item in raw.split(",") if item.strip()}
    return emails or set(DEFAULT_ADMIN_EMAILS)


def _extrair_bearer_token(authorization: Optional[str]) -> str:
    if not authorization:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Autenticação obrigatória. Faça login no portal.",
        )
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Cabeçalho Authorization inválido.",
        )
    return parts[1].strip()


def _autenticar(authorization: Optional[str]) -> OperadorAutenticado:
    token = _extrair_bearer_token(authorization)
    try:
        claims = _validador.validar(token)
    except TokenInvalido as e:
        print(f"[AUTH PORTAL] Token inválido ou expirado: {e}")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sessão expirada ou inválida. Faça login novamente no portal.",
        )
    except AutenticacaoIndisponivel as e:
        print(f"[AUTH PORTAL] Verificação de sessão indisponível: {e}")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Não foi possível verificar a sessão neste momento. Aguarde alguns segundos e tente novamente.",
            headers={"Retry-After": "5"},
        )

    email = str(claims.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuário autenticado inválido.",
        )
    return OperadorAutenticado(user_id=str(claims["sub"]), email=email)


# As dependências são "def" (não "async def") para o FastAPI as executar no threadpool:
# uma eventual espera de rede não bloqueia o event loop.

def require_portal_admin(
    authorization: Optional[str] = Header(None),
) -> OperadorAutenticado:
    """
    Valida o JWT da sessão Supabase Auth do portal e garante que o e-mail
    autenticado pertence à lista de administradores configurada em PORTAL_ADMIN_EMAILS.
    """
    operador = _autenticar(authorization)
    if operador.email not in get_admin_emails():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acesso negado: conta sem permissão administrativa para este recurso.",
        )
    return operador


def require_portal_user(
    authorization: Optional[str] = Header(None),
) -> OperadorAutenticado:
    """
    Valida apenas que existe uma sessão Supabase Auth válida (qualquer operador do portal).
    O cadastro público no Supabase Auth está desativado (só entram contas convidadas),
    portanto "autenticado" == operador do portal. Use require_portal_admin para ações críticas.
    """
    return _autenticar(authorization)


def require_cron_or_portal_admin(
    authorization: Optional[str] = Header(None),
    x_cron_secret: Optional[str] = Header(None),
) -> OperadorAutenticado:
    """
    Permite execução por um administrador autenticado no portal OU via header
    x-cron-secret quando CRON_SECRET estiver configurado no ambiente.
    """
    cron_secret = os.getenv("CRON_SECRET", "").strip()
    if cron_secret and x_cron_secret and x_cron_secret.strip() == cron_secret:
        return OperadorAutenticado(user_id=None, email="sistema:cron")

    return require_portal_admin(authorization=authorization)

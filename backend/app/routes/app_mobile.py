"""
Rotas usadas exclusivamente pelo app mobile (sagaturismo-app).

Existem porque, com o RLS ativo, a chave anónima do app NÃO pode ler 'rd_residentes'
e porque a chave do Gemini não pode viajar dentro do bundle do app.
Ambas as rotas são aditivas: não alteram nenhum fluxo do site.
"""
import base64
import binascii
import json
import os
import re
import time
from collections import defaultdict, deque
from threading import Lock
from typing import Deque, Dict

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from supabase import Client, create_client

from app.services.auditoria_service import apenas_digitos, formatar_cpf

router = APIRouter(prefix="/api/v1/app", tags=["App Mobile"])

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)

# ─────────────────────────────────────────────────────────────────────────────
# Rate limit simples em memória (por IP e por rota). Suficiente para uma instância
# no Railway; impede a enumeração de CPF/e-mail e o abuso da moderação.
# ─────────────────────────────────────────────────────────────────────────────
_janelas: Dict[str, Deque[float]] = defaultdict(deque)
_lock = Lock()


def _ip_cliente(request: Request) -> str:
    encaminhado = request.headers.get("x-forwarded-for", "")
    if encaminhado:
        return encaminhado.split(",")[0].strip()
    return request.client.host if request.client else "desconhecido"


def _limitar(request: Request, chave: str, maximo: int, janela_s: int) -> None:
    agora = time.monotonic()
    id_janela = f"{chave}:{_ip_cliente(request)}"
    with _lock:
        fila = _janelas[id_janela]
        while fila and agora - fila[0] > janela_s:
            fila.popleft()
        if len(fila) >= maximo:
            raise HTTPException(status_code=429, detail="Muitas tentativas. Aguarde alguns minutos e tente novamente.")
        fila.append(agora)


# ─────────────────────────────────────────────────────────────────────────────
# 1. Carteira do residente (CPF + e-mail) — substitui o SELECT anónimo em rd_residentes
# ─────────────────────────────────────────────────────────────────────────────
class ConsultaCarteira(BaseModel):
    cpf: str
    email: str


_EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$")


@router.post("/carteira")
async def consultar_carteira_app(payload: ConsultaCarteira, request: Request):
    _limitar(request, "carteira", maximo=10, janela_s=600)

    cpf_digitos = apenas_digitos(payload.cpf)
    email = (payload.email or "").strip().lower()
    if len(cpf_digitos) != 11 or not _EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Informe um CPF com 11 dígitos e um e-mail válido.")

    campos = "id, nome_completo, cpf, email, status, data_expiracao, qrcode_token"
    res = (
        supabase.table("rd_residentes")
        .select(campos)
        .in_("cpf", [cpf_digitos, formatar_cpf(cpf_digitos)])
        .eq("status", "ativo")
        .execute()
    )
    # Compara o e-mail no servidor (sem ilike, para não aceitar curingas % ou _).
    encontrado = next(
        (r for r in (res.data or []) if (r.get("email") or "").strip().lower() == email),
        None,
    )
    if not encontrado:
        # Mensagem única: não revela se o CPF existe.
        raise HTTPException(status_code=404, detail="carteira_nao_encontrada")

    return {
        "sucesso": True,
        "residente": {
            "id": encontrado["id"],
            "nome_completo": encontrado.get("nome_completo"),
            "cpf": formatar_cpf(encontrado.get("cpf")),
            "status": encontrado.get("status"),
            "data_expiracao": encontrado.get("data_expiracao"),
            "qrcode_token": encontrado.get("qrcode_token"),
        },
    }


# ─────────────────────────────────────────────────────────────────────────────
# 2. Moderação de imagem do Mural — a chave do Gemini fica só no servidor
# ─────────────────────────────────────────────────────────────────────────────
class PedidoModeracao(BaseModel):
    imagem_base64: str
    mime_type: str = "image/jpeg"


_MIMES_PERMITIDOS = {"image/jpeg", "image/png", "image/webp", "image/heic"}
_CATEGORIAS = {"paisagem", "cultura", "evento", "gastronomia", "pessoa", "outro"}
_MAX_BYTES = 8 * 1024 * 1024

_PROMPT_MODERACAO = """
És o moderador de um mural comunitário de fotos da cidade de São Geraldo do Araguaia (Pará, Brasil).
A tua função é decidir se uma foto pode ser publicada publicamente neste mural oficial do município.

APROVA se:
- For uma foto da cidade, da natureza, da cultura, de eventos, de comida local ou de moradores/visitantes em contexto respeitoso.
- For uma selfie ou foto de pessoas em contexto turístico ou comunitário.
- Tiver qualidade mínima legível.

REJEITA se:
- Contiver nudez, conteúdo sexual, violência, sangue, armas ou drogas.
- Contiver discurso de ódio, símbolos ofensivos ou conteúdo político-partidário.
- For spam, publicidade comercial, prints de ecrã ou memes.
- For uma imagem claramente gerada por IA (deepfake, arte digital).
- Tiver qualidade tão baixa que não se percebe o que é.
- Não tiver qualquer relação com a cidade, a região ou o turismo local.

Responde APENAS com JSON válido, sem markdown, neste formato exato:
{
  "aprovado": true | false,
  "categoria": "paisagem" | "cultura" | "evento" | "gastronomia" | "pessoa" | "outro",
  "motivo": "explicação curta em português (só se rejeitado)"
}
"""


@router.post("/moderar-imagem")
async def moderar_imagem_app(payload: PedidoModeracao, request: Request):
    _limitar(request, "moderacao", maximo=20, janela_s=600)

    mime = (payload.mime_type or "image/jpeg").lower()
    if mime not in _MIMES_PERMITIDOS:
        raise HTTPException(status_code=400, detail="Formato de imagem não suportado.")
    try:
        imagem = base64.b64decode(payload.imagem_base64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=400, detail="Imagem inválida.")
    if not imagem or len(imagem) > _MAX_BYTES:
        raise HTTPException(status_code=413, detail="Imagem vazia ou maior que 8 MB.")

    chave = os.getenv("GEMINI_API_KEY")
    if not chave:
        raise HTTPException(status_code=503, detail="Moderação indisponível no momento.")

    try:
        from google import genai
        from google.genai import types

        cliente = genai.Client(api_key=chave)
        resposta = cliente.models.generate_content(
            model=os.getenv("GEMINI_MODELO_MODERACAO", "gemini-3.5-flash"),
            contents=[_PROMPT_MODERACAO, types.Part.from_bytes(data=imagem, mime_type=mime)],
        )
        achado = re.search(r"\{.*\}", resposta.text or "", re.DOTALL)
        dados = json.loads(achado.group(0)) if achado else {}
    except Exception as e:
        print(f"[APP MODERAÇÃO] Falha ao moderar imagem: {e}")
        raise HTTPException(status_code=502, detail="Não foi possível verificar a imagem. Tente novamente.")

    categoria = dados.get("categoria") if dados.get("categoria") in _CATEGORIAS else "outro"
    return {
        "aprovado": bool(dados.get("aprovado")),
        "categoria": categoria,
        "motivo": str(dados.get("motivo") or "")[:300],
    }

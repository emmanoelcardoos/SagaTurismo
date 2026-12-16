"""Executar em backend/: python -m unittest tests.test_auth"""
import json
import os
import time
import unittest
from unittest.mock import MagicMock, patch

os.environ["SUPABASE_URL"] = "https://teste.supabase.co"
os.environ["SUPABASE_KEY"] = "chave-de-teste"
os.environ["PORTAL_ADMIN_EMAILS"] = "admin@exemplo.com"
os.environ["SUPABASE_JWT_SECRET"] = ""

import httpx
import jwt
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from supabase_auth.errors import AuthApiError

from app.deps import auth, jwt_supabase

CHAVE = ec.generate_private_key(ec.SECP256R1())
OUTRA_CHAVE = ec.generate_private_key(ec.SECP256R1())
SEGREDO = "segredo-legado-com-pelo-menos-32-bytes"

app = FastAPI()


@app.get("/admin")
async def rota_admin(op=Depends(auth.require_portal_admin)):
    return {"email": op.email, "id": op.user_id}


def jwks_ok(*_, **__):
    jwk = json.loads(jwt.algorithms.ECAlgorithm.to_jwk(CHAVE.public_key()))
    jwk.update(kid="k1", alg="ES256", use="sig")
    return httpx.Response(200, json={"keys": [jwk]}, request=httpx.Request("GET", "https://x"))


def token(chave=CHAVE, alg="ES256", kid="k1", **extra):
    claims = {"sub": "u1", "email": "Admin@exemplo.com", "aud": "authenticated", "exp": time.time() + 600}
    claims.update(extra)
    return jwt.encode(claims, chave, algorithm=alg, headers={"kid": kid})


class AuthTest(unittest.TestCase):
    def setUp(self):
        self.remoto = MagicMock()
        validador = jwt_supabase.ValidadorToken("https://teste.supabase.co", self.remoto)
        self.jwks = validador._jwks
        p = patch.object(auth, "_validador", validador)
        p.start()
        self.addCleanup(p.stop)
        p = patch.object(jwt_supabase.httpx, "get", side_effect=jwks_ok)
        self.get = p.start()
        self.addCleanup(p.stop)
        self.http = TestClient(app)

    def chamar(self, tok):
        return self.http.get("/admin", headers={"Authorization": f"Bearer {tok}"})

    def test_valida_localmente_com_uma_unica_busca(self):
        for _ in range(5):
            r = self.chamar(token())
            self.assertEqual((r.status_code, r.json()), (200, {"email": "admin@exemplo.com", "id": "u1"}))
        self.assertEqual(self.get.call_count, 1)
        self.remoto.auth.get_user.assert_not_called()

    def test_tokens_rejeitados(self):
        casos = {
            "expirado": token(exp=time.time() - 120),
            "assinatura": token(chave=OUTRA_CHAVE),
            "audiencia": token(aud="outra"),
            "kid": token(kid="desconhecido"),
            "sem_email": token(email=""),
            "none": jwt.encode({"sub": "u1", "email": "admin@exemplo.com"}, None, algorithm="none"),
            "lixo": "abc",
        }
        for nome, tok in casos.items():
            with self.subTest(nome):
                self.assertEqual(self.chamar(tok).status_code, 401)

    def test_nao_admin_403(self):
        self.assertEqual(self.chamar(token(email="outro@exemplo.com")).status_code, 403)

    def test_timeout_sem_cache_da_503(self):
        self.get.side_effect = httpx.ReadTimeout("timed out")
        self.assertEqual(self.chamar(token()).status_code, 503)
        self.assertEqual(self.get.call_count, 2)

    def test_timeout_seguido_de_sucesso(self):
        self.get.side_effect = [httpx.ReadTimeout("timed out"), jwks_ok()]
        self.assertEqual(self.chamar(token()).status_code, 200)

    def test_timeout_na_renovacao_usa_cache(self):
        self.assertEqual(self.chamar(token()).status_code, 200)
        self.jwks._renovado_em = self.jwks._tentado_em = float("-inf")
        self.get.side_effect = httpx.ReadTimeout("timed out")
        self.assertEqual(self.chamar(token()).status_code, 200)

    def test_kid_desconhecido_nao_gera_busca_por_requisicao(self):
        self.chamar(token())
        for i in range(5):
            self.chamar(token(kid=f"x{i}"))
        self.assertEqual(self.get.call_count, 1)

    def test_hs256_com_segredo(self):
        with patch.dict(os.environ, SUPABASE_JWT_SECRET=SEGREDO):
            self.assertEqual(self.chamar(token(SEGREDO, "HS256")).status_code, 200)
            self.assertEqual(self.chamar(token("x" * 40, "HS256")).status_code, 401)

    def test_hs256_sem_segredo_distingue_timeout_de_rejeicao(self):
        tok = token(SEGREDO, "HS256")
        self.remoto.auth.get_user.side_effect = httpx.ReadTimeout("timed out")
        self.assertEqual(self.chamar(tok).status_code, 503)
        self.remoto.auth.get_user.side_effect = AuthApiError("bad jwt", 403, "bad_jwt")
        self.assertEqual(self.chamar(tok).status_code, 401)


if __name__ == "__main__":
    unittest.main()

// lib/revalidarVitrine.ts — usado pelos ecrãs do portal ("use client").
// Pede ao servidor que invalide o cache das páginas públicas ligadas às tabelas
// alteradas. Autentica com a sessão do operador; o REVALIDATE_SECRET fica só no servidor.
import { supabase } from "@/lib/supabase";

export async function revalidarVitrine(...tabelas: string[]): Promise<void> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    await fetch("/api/revalidate", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ tables: tabelas }),
    });
  } catch (err) {
    // Não bloqueia o salvamento: o revalidate periódico (60s) cobre falhas pontuais.
    console.warn("[revalidarVitrine] falhou:", err);
  }
}

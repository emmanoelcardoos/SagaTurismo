// app/manutencao/page.tsx
// Página exibida quando MAINTENANCE_MODE=true (servida via rewrite no middleware.ts).
import type { Metadata } from "next";
import Image from "next/image";
import { Wrench } from "lucide-react";
import { jakarta, inter } from "@/lib/fonts";

export const metadata: Metadata = {
  title: "Portal em manutenção",
  description:
    "O portal de Turismo de São Geraldo do Araguaia está passando por atualizações e voltará em breve.",
  robots: { index: false, follow: false },
};

export default function ManutencaoPage() {
  return (
    // Camada fixa em tela cheia: cobre header/footer do layout, que continuam
    // montados porque o rewrite preserva a URL original.
    <main
      className={`${inter.className} fixed inset-0 z-[9999] overflow-y-auto bg-[#FDFCF7] text-slate-700`}
    >
      {/* Faixa institucional */}
      <div className="h-1.5 w-full bg-gradient-to-r from-[#00577C] via-[#00577C] to-[#F9C400]" />

      <div className="mx-auto flex min-h-[calc(100%-6px)] max-w-3xl flex-col items-center justify-center px-6 py-14 text-center">
        <Image
          src="/logop.png"
          alt="SagaTurismo — Turismo de São Geraldo do Araguaia"
          width={220}
          height={123}
          priority
          className="h-auto w-44 object-contain sm:w-56"
        />

        <div className="mt-10 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#00577C]/10">
          <Wrench className="h-8 w-8 text-[#00577C]" aria-hidden />
        </div>

        <p
          className={`${jakarta.className} mt-6 text-[11px] font-black uppercase tracking-[0.25em] text-[#00577C]`}
        >
          Portal em atualização
        </p>

        <h1
          className={`${jakarta.className} mt-3 text-3xl font-extrabold leading-tight text-[#002f40] sm:text-4xl md:text-5xl`}
        >
          Estamos preparando novidades para você
        </h1>

        <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
          O portal de Turismo de São Geraldo do Araguaia está passando por
          atualizações e melhorias para oferecer uma experiência ainda melhor.
          Voltaremos em breve.
        </p>

        <div className="mt-8 inline-flex items-center gap-2 rounded-full bg-[#F9C400]/20 px-4 py-2 text-sm font-semibold text-[#6b5400]">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#F9C400] opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#d9a900]" />
          </span>
          Manutenção programada em andamento
        </div>

        <div className="mt-14 flex items-center gap-6 opacity-90">
          <Image
            src="/prefeitura.png"
            alt="Prefeitura Municipal de São Geraldo do Araguaia"
            width={140}
            height={50}
            className="h-auto w-28 object-contain sm:w-32"
          />
          <div className="h-10 w-px bg-slate-200" />
          <Image
            src="/secretaria.png"
            alt="Secretaria Municipal de Turismo"
            width={140}
            height={50}
            className="h-auto w-28 object-contain sm:w-32"
          />
        </div>

        <p className="mt-8 text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">
          © 2026 Prefeitura Municipal de São Geraldo do Araguaia - PA
        </p>
      </div>
    </main>
  );
}

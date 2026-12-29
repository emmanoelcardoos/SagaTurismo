import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import DescadastrarClient from './DescadastrarClient';

export const metadata: Metadata = {
  title: 'Cancelar inscrição na Newsletter',
  description:
    'Gerencie sua inscrição na newsletter oficial do Portal de Turismo de São Geraldo do Araguaia.',
  robots: {
    index: false,
    follow: false,
  },
};

function CarregandoFallback() {
  return (
    <main className="min-h-[calc(100vh-12rem)] bg-[#FDFCF7] pt-36 pb-20 flex flex-col items-center justify-center px-6">
      <Loader2 className="w-10 h-10 text-[#00577C] animate-spin mb-3" />
      <p className="text-xs font-bold uppercase tracking-widest text-slate-400">
        Carregando...
      </p>
    </main>
  );
}

export default function DescadastrarNewsletterPage() {
  return (
    <Suspense fallback={<CarregandoFallback />}>
      <DescadastrarClient />
    </Suspense>
  );
}

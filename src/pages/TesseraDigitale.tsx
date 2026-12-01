import { Link } from "react-router-dom";
import { Wallet } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import PageMeta from "@/components/PageMeta";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";

export default function TesseraDigitale() {
  const { user } = useAuth();
  const account = "/account?tab=socio";
  return <>
    <PageMeta title="La tessera nel Wallet — Epocar" description="La tessera associativa Epocar su Apple Wallet e Google Wallet: disponibile nell’Area socio quando predisposta dall’associazione." path="/tessera-digitale" />
    <Navbar /><main className="min-h-screen bg-background text-foreground pt-32 pb-24 lg:pt-40"><div className="max-w-3xl mx-auto px-6 lg:px-8 space-y-6">
      <Wallet aria-hidden="true" className="h-10 w-10" /><p className="text-sm uppercase tracking-widest">Disponibile per i soci</p><h1 className="font-headline text-5xl md:text-7xl">LA TESSERA NEL WALLET</h1>
      <p className="text-lg leading-relaxed">Porta la tua tessera associativa Epocar su Apple Wallet o Google Wallet, direttamente sul telefono.</p>
      <p className="leading-relaxed text-muted-foreground">L’associazione predispone la tessera e la rende disponibile nella tua Area socio. Quando è pronta, troverai i pulsanti per aggiungerla al Wallet. Se non è ancora presente, vedrai che è in preparazione.</p>
      <p className="leading-relaxed text-muted-foreground">La predisposizione e gli aggiornamenti sono gestiti dall’associazione: non avvengono automaticamente con la registrazione al sito o il pagamento della quota.</p>
      <Button className="h-auto min-h-11 whitespace-normal" asChild><Link to={user ? account : `/auth?next=${encodeURIComponent(account)}`}>Vai alla tua tessera nell’Area socio</Link></Button>
      <p className="text-sm text-muted-foreground">La registrazione al sito non equivale all’ammissione a socio e non rilascia una tessera associativa.</p>
      <Link to="/associazione" className="inline-flex min-h-11 items-center underline">Scopri l’associazione</Link>
    </div></main><Footer />
  </>;
}

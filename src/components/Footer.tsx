import { Link } from "react-router-dom";
import logoEpocar from "@/assets/logo-epocar.png";
import { useSiteSettings } from "@/hooks/use-cms";
import { SmartLink } from "@/components/cms/CmsContent";

const FALLBACK = {
  text: "La nuova generazione degli appassionati di motori storici. Una community che unisce persone attraverso la passione per auto d'epoca, moto storiche e Vespa.",
  address: "Piacenza, Italia",
  email: "epocarpc@gmail.com",
  social: [
    { label: "Instagram", url: "https://instagram.com/epocar.official" },
    { label: "TikTok", url: "https://tiktok.com/@epocar" },
  ],
};

const linkCls = "text-sm text-primary-foreground/85 hover:text-primary-foreground transition-colors";

export default function Footer() {
  const { data: s } = useSiteSettings();
  const address = s?.address ?? FALLBACK.address;
  const email = s?.email ?? FALLBACK.email;
  const social = s?.social.length ? s.social : FALLBACK.social;
  return (
    <footer className="bg-foreground text-primary-foreground">
      <div className="max-w-7xl mx-auto px-6 lg:px-8 py-16">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-12">
          <div className="md:col-span-2">
            <img src={s?.logo?.url ?? logoEpocar} alt={s?.siteName ?? "Epocar"} className="h-12 w-auto brightness-0 invert mb-4" />
            <p className="text-sm text-primary-foreground/85 max-w-sm leading-relaxed">{s?.footerText ?? FALLBACK.text}</p>
            <p className="text-sm text-primary-foreground/80 mt-3">📍 {address}</p>
          </div>
          <div>
            <h4 className="font-headline text-xl tracking-wider mb-4">NAVIGAZIONE</h4>
            <div className="flex flex-col gap-2">
              <Link to="/" className={linkCls}>Home</Link>
              <Link to="/chi-siamo" className={linkCls}>Chi Siamo</Link>
              <Link to="/associazione" className={linkCls}>Associazione</Link>
              <Link to="/associazione/iscrizione" className={linkCls}>Diventa socio</Link>
              <Link to="/convenzioni" className={linkCls}>Convenzioni per i soci</Link>
              <Link to="/eventi" className={linkCls}>Eventi</Link>
              <Link to="/itinerari" className={linkCls}>Itinerari</Link>
              <Link to="/tessera-digitale" className={linkCls}>La tessera nel Wallet</Link>
              <Link to="/news" className={linkCls}>News</Link>
              <Link to="/gallery" className={linkCls}>Gallery</Link>
              <Link to="/community" className={linkCls}>Community</Link>
              <Link to="/novita" className={linkCls}>Le prossime novità</Link>
              <Link to="/contatti" className={linkCls}>Contatti</Link>
            </div>
          </div>
          <div>
            <h4 className="font-headline text-xl tracking-wider mb-4">CONTATTI</h4>
            <p className="text-sm text-primary-foreground/85">{address}</p>
            <a href={`mailto:${email}`} className={`${linkCls} block w-fit max-w-full break-words underline underline-offset-4 mt-2`}>{email}</a>
            {s?.phone && <a href={`tel:${s.phone}`} className={`${linkCls} block w-fit underline underline-offset-4 mt-2`}>{s.phone}</a>}
            <div className="flex gap-4 mt-6 flex-wrap">
              {social.map((l) => <SmartLink key={l.url} href={l.url} className={linkCls}>{l.label}</SmartLink>)}
            </div>
          </div>
        </div>
        <div className="border-t border-primary-foreground/20 mt-12 pt-8 flex flex-col md:flex-row justify-between items-center gap-4">
          <p className="text-xs text-primary-foreground/80">© {new Date().getFullYear()} Epocar. Tutti i diritti riservati.</p>
          <p className="text-xs text-primary-foreground/80">Sito realizzato da Bruno Pio Cosentini di Aieta, fondatore di CDA Synapse.</p>
          <Link className={linkCls + " underline"} to="/privacy-account">Privacy degli account</Link>
          <p className="text-xs text-primary-foreground/80">Piacenza, Italia — La community dei motori storici</p>
        </div>
      </div>
    </footer>
  );
}

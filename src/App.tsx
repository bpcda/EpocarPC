import { lazy, Suspense } from "react";
import { useLocation } from "react-router-dom";
import RouteBoundary from "./components/RouteBoundary";
import { futureFeatures } from "./lib/future-features";
const ItineraryEditor = lazy(() => import("./components/itineraries/ItineraryEditor"));
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import Index from "./pages/Index.tsx";
const Shooting = lazy(() => import("./pages/Shooting"));
const Eventi = lazy(() => import("./pages/Eventi.tsx"));
const EventoIscrizione = lazy(() => import("./pages/EventoIscrizione.tsx"));
const Convenzioni = lazy(() => import("./pages/Convenzioni"));
const Community = lazy(() => import("./pages/Community.tsx"));
const PrivacyAccount = lazy(() => import("./pages/PrivacyAccount"));
const Contatti = lazy(() => import("./pages/Contatti.tsx"));
const Articoli = lazy(() => import("./pages/Articoli.tsx"));
const QuandoAutoEpoca = lazy(() => import("./pages/QuandoAutoEpoca.tsx"));
const Gallery = lazy(() => import("./pages/Gallery.tsx"));
const ChiSiamo = lazy(() => import("./pages/ChiSiamo.tsx"));
const Associazione = lazy(() => import("./pages/Associazione.tsx"));
const Adesione = lazy(() => import("./pages/Adesione.tsx"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard.tsx"));
const AdminEventEditor = lazy(() => import("./pages/AdminEventEditor.tsx"));
const AdminArticleEditor = lazy(() => import("./pages/AdminArticleEditor.tsx"));
const ShootingPhotos = lazy(() => import("./pages/ShootingPhotos"));
const ShootingFieldSheet = lazy(() => import("./pages/ShootingFieldSheet"));
import ProtectedRoute from "./components/ProtectedRoute.tsx";
import UserProtectedRoute from "./components/UserProtectedRoute.tsx";
const Auth = lazy(() => import("./pages/Auth.tsx"));
const Account = lazy(() => import("./pages/Account.tsx"));
const NotFound = lazy(() => import("./pages/NotFound.tsx"));
const CmsPage = lazy(() => import("./pages/CmsPage.tsx"));
const NewsList = lazy(() => import("./pages/News").then(m => ({ default: m.NewsList })));
const NewsDetail = lazy(() => import("./pages/News").then(m => ({ default: m.NewsDetail })));
const Faq = lazy(() => import("./pages/Faq.tsx"));
const Novita = lazy(() => import("./pages/Novita"));
const InCostruzione = lazy(() => import("./pages/Novita").then(m => ({ default: m.InCostruzione })));
const Itinerari = lazy(() => import("./pages/Itinerari"));
const ItineraryDetail = lazy(() => import("./pages/Itinerari").then(m => ({ default: m.ItineraryDetail })));
const AdminItineraryEditor = lazy(() => import("./pages/AdminItineraryEditor"));
const TesseraDigitale = lazy(() => import("./pages/TesseraDigitale"));
const VerificaTessera = lazy(() => import("./pages/VerificaTessera.tsx"));
const GestioneTessere = lazy(() => import("./pages/GestioneTessere.tsx"));
const Consiglio = lazy(() => import("./pages/Consiglio.tsx"));
import ScrollToTop from "./components/ScrollToTop.tsx";
import { Navigate } from "react-router-dom";
import { AuthProvider } from "./hooks/use-auth.ts";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/react";
import { publicAnalyticsEvent } from "./lib/analytics";

const queryClient = new QueryClient();

function AppRoutes() {
  const location = useLocation();
  return <RouteBoundary key={location.pathname}><Suspense fallback={<div role="status" className="min-h-[60vh] flex items-center justify-center p-8">Caricamento della pagina…</div>}>
<Routes>
          <Route path="/" element={<Index />} />
          <Route path="/chi-siamo" element={<ChiSiamo />} />
           <Route path="/associazione" element={<Associazione />} />
           <Route path="/associazione/iscrizione" element={<Adesione />} />
          <Route path="/gallery" element={<Gallery />} />
          <Route path="/shooting/foto" element={<UserProtectedRoute><ShootingPhotos /></UserProtectedRoute>} />
          <Route path="/natale-su-ruote/shooting" element={<Shooting />} />
          <Route path="/natale-su-ruote/shooting/richiesta" element={<UserProtectedRoute><Shooting booking /></UserProtectedRoute>} />
          <Route path="/eventi" element={<Eventi />} />
          <Route path="/eventi/:id/iscrizione" element={<EventoIscrizione />} />
          <Route path="/convenzioni" element={<Convenzioni />} />
          <Route path="/community" element={<Community />} />
          <Route path="/novita" element={<Novita />} />
          <Route path="/tessera-digitale" element={<TesseraDigitale />} />
          <Route path="/itinerari" element={<Itinerari />} />
          <Route path="/itinerari/:slug" element={<ItineraryDetail />} />
          <Route path="/account/itinerari/:id" element={<UserProtectedRoute><ItineraryEditor community /></UserProtectedRoute>} />
          <Route path="/admin/itinerari/:id" element={<ProtectedRoute adminOnly><AdminItineraryEditor /></ProtectedRoute>} />
          <Route path="/verifica-tessera" element={<VerificaTessera />} />
          <Route path="/gestione-tessere" element={<UserProtectedRoute><GestioneTessere /></UserProtectedRoute>} />
          {futureFeatures.map(feature => <Route key={feature.path} path={feature.path} element={<InCostruzione feature={feature} />} />)}
          <Route path="/privacy-account" element={<PrivacyAccount />} />
          <Route path="/contatti" element={<Contatti />} />
          <Route path="/articoli" element={<Navigate to="/news" replace />} />
          <Route path="/articoli/quando-auto-diventa-epoca" element={<QuandoAutoEpoca />} />
          <Route path="/articoli/:id" element={<Articoli />} />
          <Route path="/news" element={<NewsList />} />
          <Route path="/news/:slug" element={<NewsDetail />} />
          <Route path="/pagine/:slug" element={<CmsPage />} />
          <Route path="/faq" element={<Faq />} />
          <Route path="/consiglio-direttivo" element={<Consiglio />} />
          <Route path="/auth" element={<Auth />} />
          <Route
            path="/account"
            element={
              <UserProtectedRoute>
                <Account />
              </UserProtectedRoute>
            }
          />
          <Route path="/admin/shooting/:day/foglio-fotografo" element={<ProtectedRoute adminOnly><ShootingFieldSheet /></ProtectedRoute>} />
          <Route path="/admin/login" element={<Navigate to="/auth?next=/admin" replace />} />
          <Route
            path="/admin"
            element={
              <ProtectedRoute>
                <AdminDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/eventi/:id"
            element={
              <ProtectedRoute adminOnly>
                <AdminEventEditor />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/articoli/:id"
            element={
              <ProtectedRoute adminOnly>
                <AdminArticleEditor />
              </ProtectedRoute>
            }
          />
            <Route path="*" element={<NotFound />} />
          </Routes>
  </Suspense></RouteBoundary>;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <ScrollToTop />
          {import.meta.env.PROD && <>
            <Analytics beforeSend={publicAnalyticsEvent} />
            <SpeedInsights beforeSend={publicAnalyticsEvent} />
          </>}
          <AppRoutes />
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;

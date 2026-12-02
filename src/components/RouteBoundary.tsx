import { Component, type PropsWithChildren } from "react";
export default class RouteBoundary extends Component<PropsWithChildren, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="min-h-[60vh] flex items-center justify-center p-6"><section role="alert" className="max-w-lg space-y-4 border bg-card p-6">
      <h1 className="font-headline text-3xl">Pagina non disponibile</h1>
      <p>Non riusciamo ad aprire questa pagina. Controlla la connessione e riprova. Le bozze già salvate restano disponibili.</p>
      <button type="button" className="min-h-11 border border-primary px-4 font-semibold" onClick={() => window.location.reload()}>Ricarica la pagina</button>
      <a href="/" className="ml-4 inline-block min-h-11 py-3 underline">Torna alla home</a>
    </section></main>;
  }
}

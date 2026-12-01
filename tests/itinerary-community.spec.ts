import { expect, test, type Page } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";

const authorId = "10000000-0000-4000-8000-000000000001", voterId = "10000000-0000-4000-8000-000000000002", adminId = "10000000-0000-4000-8000-000000000003";
const reviewId = "30000000-0000-4000-8000-000000000003", reportId = "40000000-0000-4000-8000-000000000004";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB1sAAAAASUVORK5CYII=", "base64");
function session(id: string) {
  const user = { id, email: "synthetic@example.invalid", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} };
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const encode = (data: object) => Buffer.from(JSON.stringify(data)).toString("base64url");
  return { access_token: [encode({ alg: "HS256" }), encode({ sub: id, exp: expires, role: user.role }), "synthetic"].join("."), refresh_token: "synthetic", expires_in: 3600, expires_at: expires, token_type: "bearer", user };
}
async function backend(page: Page, mode: "author" | "voter" | "admin") {
  const actor = mode === "author" ? authorId : mode === "voter" ? voterId : adminId;
  const auth = session(actor);
  await page.addInitScript(value => localStorage.setItem("sb-itineraries-auth-token", JSON.stringify(value)), auth);
  const state = {
    application: { id: "50000000-0000-4000-8000-000000000005", user_id: authorId, full_name: "Mario Demo", email: "applicant@example.invalid", file_path: null, filename: null, created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z", status: "draft", application_kind: "electronic", assistance_revision: 0, first_name: "Mario", last_name: "Demo", birth_date: "1980-05-01", birth_place: "Piacenza", tax_code: "RSSMRA80E01G535X", phone: "+39 3331234567", address: "Via Roma 1", postal_code: "29121", city: "Piacenza", province: "PC", requested_category: "Ordinario", motivation: "", applicant_notes: "", statute_accepted_at: "2026-10-01", regulation_accepted_at: "2026-10-01", admission_requested_at: "2026-10-01", rules_commitment_at: "2026-10-01", privacy_accepted_at: null, communications_consent_at: null },
    alias: mode === "author" ? "" : "Viaggiatore", row: mode === "author" ? null : {
      id: "20000000-0000-4000-8000-000000000002", title: "Percorso della community", slug: "percorso-community", summary: "Un percorso dimostrativo locale.", content: "<p>Paesaggio dimostrativo</p>", area: "Piacenza", start: "A", finish: "B", vehicles: ["auto"], image_url: "", cover_path: "", map_url: "https://maps.google.com/?q=B", stops: [], distance_km: null, duration_minutes: null, published: mode !== "admin", revision: 1, created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z", source: "community", author_name: "Guida dei colli", is_owner: false, community_state: mode === "admin" ? "orphan" : "normal", rating_average: null, rating_count: 0,
    } as Record<string, unknown> | null,
    review: null as Record<string, unknown> | null, resolved: false, reports: 0, signed: 0,
  };
  if (mode === "admin") state.review = { id: reviewId, score: 2, comment: "Consiglio da verificare", revision: 1, hidden: false, deleted: false };
  await page.route("https://itineraries.invalid/**", async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (path === "/auth/v1/user") return route.fulfill({ json: auth.user });
    if (path === "/rest/v1/user_roles") return route.fulfill({ json: mode === "admin" ? [{ role: "admin" }] : [] });
    if (path.startsWith("/storage/v1/object/sign/itinerary-community-images/")) {
      if (request.method() === "POST") {
        expect(request.postDataJSON().expiresIn).toBe(60); state.signed++;
        return route.fulfill({ json: { signedURL: path.replace("/storage/v1", "") + "?token=synthetic" } });
      }
      return route.fulfill({ contentType: "image/png", body: png });
    }
    if (path.startsWith("/storage/v1/object/membership-assistance/")) return route.fulfill({ json: { Key: path, Id: "synthetic" } });
    if (path.startsWith("/storage/v1/object/itinerary-community-images/")) {
      expect(path).toContain(actor + "/"); return route.fulfill({ json: { Key: path, Id: "synthetic" } });
    }
    if (!path.startsWith("/rest/v1/rpc/")) return route.fulfill({ json: [] });
    const fn = path.split("/").pop(), args = request.postDataJSON();
    let data: unknown = null;
    switch (fn) {
      case "membership_assistance_list": data = { rows: [state.application], count: 1 }; break;
      case "membership_assistance_detail": data = state.application; break;
      case "membership_assistance_history": data = []; break;
      case "membership_assistance_save": expect(args._revision).toBe(state.application.assistance_revision); Object.assign(state.application, args._data, { assistance_revision: state.application.assistance_revision + 1 }); data = state.application; break;
      case "membership_assistance_submit": expect(args._declarations).toEqual(["privacy_accepted_at"]); expect(args._path).toContain(adminId + "/" + state.application.id); Object.assign(state.application, { status: "submitted", submission_method: "assisted", assistance_revision: state.application.assistance_revision + 1 }); data = state.application; break;
      case "itinerary_capabilities": data = 2; break;
      case "itinerary_identity": data = { display_name: state.alias || null, verified: true }; break;
      case "itinerary_set_name": state.alias = args._name; break;
      case "itinerary_list": {
        const row = state.row;
        const visible = row && (args._scope !== "public" || row.published) && (!args._status || args._status === "published" && row.published || args._status === "draft" && !row.published && row.community_state === "normal" || args._status === row.community_state);
        data = { rows: visible ? [row] : [], count: visible ? 1 : 0 }; break;
      }
      case "itinerary_get": data = state.row && (args._scope !== "public" || state.row.published) ? state.row : null; break;
      case "itinerary_save": {
        expect(args._scope).toBe(mode === "admin" ? "admin" : "mine");
        expect(args._data).not.toHaveProperty("author_id"); expect(args._data).not.toHaveProperty("source");
        if (state.row) expect(args._revision).toBe(state.row.revision);
        const meta = state.row ?? { source: "community", community_state: "normal", author_name: state.alias, is_owner: true, rating_average: null, rating_count: 0 };
        state.row = { ...meta, ...args._data, revision: Number(state.row?.revision ?? 0) + 1, created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z" }; data = state.row; break;
      }
      case "itinerary_feedback": data = { count: state.review && !state.review.hidden && !state.review.deleted ? 1 : 0, mine: mode === "voter" ? state.review : null, rows: state.review && !state.review.hidden && !state.review.deleted ? [{ ...state.review, author_name: state.alias, created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z", is_mine: mode === "voter" }] : [] }; break;
      case "itinerary_review_save":
        state.review = { id: args._id, score: args._score, comment: args._comment, revision: Number(state.review?.revision ?? 0) + 1, hidden: false, deleted: false };
        Object.assign(state.row!, { rating_count: 1, rating_average: args._score }); data = args._id; break;
      case "itinerary_report": expect(args._note).toBe("Segnalazione di collaudo"); state.reports++; data = args._id; break;
      case "itinerary_adopt": expect(args._revision).toBe(state.row!.revision); Object.assign(state.row!, { source: "adopted", community_state: "normal", author_name: "Proposto da un utente della community", revision: Number(state.row!.revision) + 1, published: false }); break;
      case "itinerary_report_list": data = { count: state.resolved ? 0 : 1, rows: state.resolved ? [] : [{ id: reportId, itinerary_id: state.row!.id, review_id: reviewId, title: state.row!.title, slug: state.row!.slug, reason: "incorrect", note: "Nota di collaudo privata", revision: 1, itinerary_revision: state.row!.revision, review_revision: state.review!.revision, review_hidden: state.review!.hidden, comment: state.review!.comment, score: state.review!.score, community_state: state.row!.community_state, reporter_name: "Viaggiatore", created_at: "2026-12-01T10:00:00Z" }] }; break;
      case "itinerary_moderate": expect(args._reason).toBe("Verifica della redazione"); expect(args._review).toBe(reviewId); expect(args._revision).toBe(state.review!.revision); Object.assign(state.review!, { hidden: args._hide, revision: Number(state.review!.revision) + 1 }); break;
      case "itinerary_report_resolve": state.resolved = true; break;
      case "itinerary_history": data = { count: 0, rows: [] }; break;
      default: return route.fulfill({ status: 404, json: { code: "PGRST202", message: "Unmocked RPC" } });
    }
    return route.fulfill({ json: data });
  });
  return state;
}
async function screenshot(page: Page, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await mkdir("work/itinerary-community-preview", { recursive: true });
  await page.screenshot({ path: `work/itinerary-community-preview/${name}.png`, fullPage: true });
}
test("verified site user chooses a public name and publishes from the personal area", async ({ page }, info) => {
  const state = await backend(page, "author");
  await page.goto("/account?tab=itinerari");
  await page.getByLabel("Firma pubblica").fill("Guida dei colli");
  await page.getByRole("button", { name: "Salva nome pubblico" }).click();
  await expect(page.getByText("Nome pubblico salvato.")).toBeVisible();
  await page.getByRole("link", { name: "Crea un itinerario", exact: true }).click();
  await page.getByLabel("Titolo *", { exact: true }).fill("Giro personale di prova");
  await page.getByLabel("Descrizione breve", { exact: true }).fill("Una proposta della community");
  await page.getByRole("textbox", { name: "Descrizione del percorso", exact: true }).fill("Un giro dimostrativo, senza dati reali.");
  await page.getByLabel("Partenza", { exact: true }).fill("Piacenza"); await page.getByLabel("Arrivo", { exact: true }).fill("Bobbio");
  await page.getByLabel("Collegamento al percorso sulla mappa").fill("https://maps.google.com/?q=Bobbio");
  await page.getByLabel("Carica copertina").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Aggiungi consiglio" }).click();
  await page.getByLabel("Nome consiglio 1 *", { exact: true }).fill("Trattoria del borgo");
  await page.getByLabel("Descrizione consiglio 1", { exact: true }).fill("<b>Consiglio personale</b>");
  await page.getByLabel("Mappa consiglio 1", { exact: true }).fill("https://example.com/trattoria");
  await page.getByRole("button", { name: "Aggiungi consiglio" }).click();
  await page.getByLabel("Categoria consiglio 2").selectOption("experience");
  await page.getByLabel("Nome consiglio 2 *", { exact: true }).fill("Museo della valle");
  await page.getByRole("button", { name: "Sposta su consiglio 2" }).click();
  await expect(page.getByLabel("Nome consiglio 1 *", { exact: true })).toHaveValue("Museo della valle");
  await screenshot(page, `recommendation-editor-${info.project.name}`);
  await page.getByLabel("Visibilità").selectOption("published");
  await page.getByRole("button", { name: "Salva e pubblica" }).click();
  await expect(page).toHaveURL(/\/account\?tab=itinerari$/);
  expect(state.row?.published).toBe(true); expect(state.row?.cover_path).toContain(authorId + "/");
  await screenshot(page, `personal-${info.project.name}`);
  await page.getByRole("link", { name: "Vedi sul sito" }).click();
  await expect(page.getByRole("heading", { name: "Giro personale di prova" })).toBeVisible();
  await expect(page.getByText(/Questo è un tuo itinerario/)).toBeVisible();
  await expect.poll(() => state.signed).toBeGreaterThan(0);
  await expect(page.getByRole("img", { name: "Giro personale di prova" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Dove mangiare ed esperienze" }).getByRole("heading", { level: 3 })).toHaveText(["Museo della valle", "Trattoria del borgo"]);
  await expect(page.getByText("<b>Consiglio personale</b>", { exact: true })).toBeVisible();
  await screenshot(page, `recommendation-detail-${info.project.name}`);
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Scarica PDF" }).click();
  const pdf = await downloaded;
  expect(pdf.suggestedFilename()).toBe("Epocar_Itinerario_giro-personale-di-prova.pdf");
  expect((await readFile((await pdf.path())!)).subarray(0,4).toString()).toBe("%PDF");


});
test("a verified reader rates and sends a private report without automatic hiding", async ({ page }, info) => {
  const state = await backend(page, "voter");
  await page.goto("/itinerari/percorso-community");
  await page.getByLabel("Il tuo voto").selectOption("4");
  await page.getByLabel(/Un consiglio per chi farà/).fill("Una sosta utile");
  await page.getByRole("button", { name: "Salva valutazione" }).click();
  await expect(page.getByText("Valutazione salvata.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Consigli della community" }).getByText("Una sosta utile", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Segnala itinerario", exact: true }).click();
  await page.getByLabel("Nota riservata alla redazione").fill("Segnalazione di collaudo");
  await page.getByRole("button", { name: "Invia segnalazione" }).click();
  await expect(page.getByText(/Segnalazione inviata/)).toBeVisible(); expect(state.reports).toBe(1); expect(state.row?.published).toBe(true);
  await screenshot(page, `feedback-${info.project.name}`);
});
test("redaction adopts an orphan as a draft, publishes it and moderates a reported review", async ({ page }, info) => {
  const state = await backend(page, "admin");
  page.on("dialog", dialog => dialog.accept(dialog.type() === "prompt" ? "Verifica della redazione" : undefined));
  await page.goto("/admin?tab=itinerari");
  await page.getByRole("button", { name: "Da adottare", exact: true }).click();
  await page.getByRole("button", { name: "Adotta come bozza" }).click();
  await expect.poll(() => state.row?.source).toBe("adopted"); expect(state.row?.published).toBe(false);
  await page.getByRole("combobox", { name: "Stato", exact: true }).selectOption("draft");
  await page.getByRole("link", { name: "Modifica Percorso della community" }).click();
  await page.getByLabel("Visibilità").selectOption("published"); await page.getByRole("button", { name: "Salva e pubblica" }).click();
  await expect(page).toHaveURL(/\/admin\?tab=itinerari$/);
  await page.getByRole("button", { name: "Segnalazioni", exact: true }).click();
  await page.getByRole("button", { name: "Nascondi valutazione" }).click();
  await expect(page.getByRole("button", { name: "Ripristina valutazione" })).toBeVisible();
  await screenshot(page, `moderation-${info.project.name}`);
  await page.getByRole("button", { name: "Chiudi segnalazione" }).click();
  await expect(page.getByText("Nessuna segnalazione aperta.")).toBeVisible();
  await page.goto("/itinerari/percorso-community");
  await expect(page.getByText("Proposto da un utente della community", { exact: true })).toBeVisible();
});

test("admin completes a draft and submits using documentary evidence on the dashboard", async ({ page }, info) => {
 const state=await backend(page,"admin");
 await page.goto("/admin?tab=association");
 await page.getByRole("button",{name:/Mario Demo · Apri domanda/}).click();
 await expect(page.getByRole("region",{name:"Dettaglio domanda"})).toBeVisible();
 await page.getByRole("textbox",{name:"Nome",exact:true}).fill("Mario corretto");
 await page.getByRole("button",{name:"Salva correzioni"}).click();
 await expect(page.getByText("Correzioni salvate.")).toBeVisible();
 await page.getByLabel("Motivo dell’assistenza *").fill("Richiesta scritta ricevuta dalla segreteria");
 await page.getByLabel(/Domanda o richiesta documentata/).setInputFiles({name:"richiesta.pdf",mimeType:"application/pdf",buffer:Buffer.from("%PDF-synthetic")});
 await page.getByRole("checkbox",{name:/Il documento attesta/}).check();
 await screenshot(page,`assistance-${info.project.name}`);
 await page.getByRole("button",{name:"Rivedi e prepara invio"}).click();
 await page.getByRole("button",{name:"Conferma e invia domanda"}).click();
 await expect(page.getByText(/Domanda inviata con assistenza/)).toBeVisible();
 expect(state.application.status).toBe("submitted");expect(state.application.privacy_accepted_at).toBeNull();
});

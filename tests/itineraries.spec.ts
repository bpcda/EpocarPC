import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const published = { id: "20000000-0000-4000-8000-000000000001", title: "Giro dei borghi", slug: "giro-dei-borghi", summary: "Un percorso dimostrativo per il collaudo locale.", content: "<p>Paesaggio e luoghi da scoprire.</p>", area: "Colli piacentini", start: "Piacenza", finish: "Bobbio", vehicles: ["auto", "vespa"], image_url: "", map_url: "https://maps.google.com/?q=Bobbio", distance_km: 65, duration_minutes: 90, stops: [{ name: "Ponte", location: "Bobbio", description: "Sosta dimostrativa", map_url: "" }], published: true, revision: 1, created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z" };
function session() {
  const id = "10000000-0000-4000-8000-000000000001";
  const user = { id, email: "editor@example.invalid", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} };
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const encode = (data: object) => Buffer.from(JSON.stringify(data)).toString("base64url");
  return { access_token: [encode({ alg: "HS256" }), encode({ sub: id, exp: expires, role: user.role }), "synthetic"].join("."), refresh_token: "synthetic", expires_in: 3600, expires_at: expires, token_type: "bearer", user };
}
async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}
test("public catalog, detail and available Wallet", async ({ page }, info) => {
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  await page.route("https://itineraries.invalid/**", async route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/rest/v1/rpc/")) return route.fulfill({ status: 404, json: { code: "PGRST202", message: "Legacy read-only fixture" } });
    if (url.pathname === "/rest/v1/itineraries") {
      expect(url.searchParams.get("published")).toBe("eq.true");
      return route.fulfill({ json: [published], headers: { "content-range": "0-0/1", "access-control-expose-headers": "content-range" } });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto("/itinerari");
  await expect(page.getByRole("heading", { name: "ITINERARI", exact: true })).toBeVisible();
  await page.getByRole("link", { name: /Giro dei borghi/ }).click();
  await expect(page.getByRole("heading", { name: "Giro dei borghi", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Apri il percorso sulla mappa/ })).toHaveAttribute("href", published.map_url);
  await expect(page.getByRole("heading", { name: "1. Ponte" })).toBeVisible(); await noOverflow(page);
  await mkdir("work/itineraries-preview", { recursive: true });
  await page.screenshot({ path: `work/itineraries-preview/detail-${info.project.name}.png`, fullPage: true });
  await page.goto("/novita");
  await expect(page.locator("main").getByRole("link", { name: "La tessera nel Wallet" })).toHaveCount(0);
  await page.goto("/tessera-digitale");
  await expect(page.getByText("Disponibile per i soci", { exact: true })).toBeVisible();
  await noOverflow(page);
  await page.getByRole("link", { name: /Vai alla tua tessera/ }).click();
  expect(new URL(page.url()).searchParams.get("next")).toBe("/account?tab=socio");
  expect(errors).toEqual([]);
});

test("admin draft, publication and withdrawal through real routes", async ({ page }, info) => {
  const auth = session();
  await page.addInitScript(value => localStorage.setItem("sb-itineraries-auth-token", JSON.stringify(value)), auth);
  let created: Record<string, unknown> | null = null;
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  await page.route("https://itineraries.invalid/**", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname === "/auth/v1/user") return route.fulfill({ json: auth.user });
    if (url.pathname === "/rest/v1/user_roles") return route.fulfill({ json: [{ role: "admin" }] });
    if (url.pathname === "/rest/v1/rpc/itinerary_capabilities") return route.fulfill({ json: 2 });
    if (url.pathname === "/rest/v1/rpc/itinerary_list") { const visible = created && (request.postDataJSON()._scope !== "public" || created.published); return route.fulfill({ json: { rows: visible ? [created] : [], count: visible ? 1 : 0 } }); }
    if (url.pathname === "/rest/v1/rpc/itinerary_get") return route.fulfill({ json: request.postDataJSON()._scope === "public" && !created?.published ? null : created });
    if (url.pathname === "/rest/v1/rpc/itinerary_save") {
      const body = request.postDataJSON(); expect(body._scope).toBe("admin");
      if (created) expect(body._revision).toBe(created.revision);
      created = { ...body._data, revision: Number(created?.revision ?? 0) + 1, created_at: published.created_at, updated_at: published.updated_at };
      return route.fulfill({ json: created });
    }
    if (url.pathname !== "/rest/v1/itineraries") return route.fulfill({ json: [] });
    if (request.method() === "POST") {
      created = { ...request.postDataJSON(), revision: 1, created_at: published.created_at, updated_at: published.updated_at };
      return route.fulfill({ json: created });
    }
    if (request.method() === "PATCH") {
      expect(url.searchParams.get("revision")).toBe(`eq.${created?.revision}`);
      created = { ...created, ...request.postDataJSON(), revision: Number(created?.revision) + 1 };
      return route.fulfill({ json: created });
    }
    const rows = created ? [created] : [];
    const filtered = url.searchParams.get("published") === "eq.true" ? rows.filter(row => row.published) : rows;
    return route.fulfill({ json: filtered, headers: { "content-range": filtered.length ? "0-0/1" : "*/0", "access-control-expose-headers": "content-range" } });
  });
  await page.goto("/admin?tab=itinerari");
  await page.getByRole("link", { name: "Nuovo itinerario" }).click();
  await page.getByLabel("Titolo *", { exact: true }).fill("Giro di collaudo");
  await page.getByLabel("Descrizione breve", { exact: true }).fill("Descrizione dimostrativa locale");
  await page.getByRole("textbox", { name: "Descrizione del percorso", exact: true }).fill("Un giro per verificare il flusso editoriale.");
  await page.getByLabel("Partenza", { exact: true }).fill("Piacenza");
  await page.getByLabel("Arrivo", { exact: true }).fill("Bobbio");
  await page.getByLabel("Collegamento al percorso sulla mappa").fill("https://maps.google.com/?q=Bobbio");
  await page.getByRole("button", { name: "Aggiungi tappa" }).click();
  await page.getByLabel("Nome tappa 1", { exact: true }).fill("Sosta test");
  await noOverflow(page);
  await mkdir("work/itineraries-preview", { recursive: true });
  await page.screenshot({ path: `work/itineraries-preview/editor-${info.project.name}.png`, fullPage: true });
  await page.getByRole("button", { name: "Salva bozza", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\?tab=itinerari$/);
  expect(created?.published).toBe(false);
  await page.getByRole("link", { name: "Modifica Giro di collaudo" }).click();
  await expect(page.getByLabel("Titolo *", { exact: true })).toHaveValue("Giro di collaudo");
  await page.getByLabel("Visibilità").selectOption("published");
  await page.getByRole("button", { name: "Salva e pubblica" }).click();
  await expect(page).toHaveURL(/\/admin\?tab=itinerari$/); expect(created?.published).toBe(true);
  await page.getByRole("link", { name: "Modifica Giro di collaudo" }).click();
  await page.getByLabel("Visibilità").selectOption("draft");
  await page.getByRole("button", { name: "Ritira e salva bozza" }).click();
  await expect(page).toHaveURL(/\/admin\?tab=itinerari$/); expect(created?.published).toBe(false);
  await page.goto("/itinerari");
  await expect(page.getByRole("heading", { name: "Il prossimo giro parte da qui" })).toBeVisible();
  expect(errors).toEqual([]);
});

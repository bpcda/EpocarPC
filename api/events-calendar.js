import { createHash } from "node:crypto";
import sanitizeHtml from "sanitize-html";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const plain = value => sanitizeHtml(value ?? "", { allowedTags: [], allowedAttributes: {} });
const escape = value => plain(value).replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");
const stamp = value => new Date(value).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
function fold(line) {
  const lines = []; let part = "", bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    if (bytes + size > 75) { lines.push(part); part = " "; bytes = 1; }
    part += char; bytes += size;
  }
  lines.push(part); return lines.join("\r\n");
}
export function calendarText(events) {
  const lines = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//EPOCAR//Eventi pubblici//IT","CALSCALE:GREGORIAN","X-WR-CALNAME:Eventi EPOCAR","X-WR-TIMEZONE:Europe/Rome"];
  for (const e of events) {
    if (!uuid.test(e.id) || !Number.isInteger(e.revision) || e.revision < 0 || typeof e.cancelled !== "boolean"
      || !Number.isFinite(Date.parse(e.starts)) || !Number.isFinite(Date.parse(e.changed_at))
      || (e.ends !== null && (!Number.isFinite(Date.parse(e.ends)) || Date.parse(e.ends) < Date.parse(e.starts)))
      || typeof e.title !== "string" || (e.description !== null && typeof e.description !== "string")
      || (e.location !== null && typeof e.location !== "string")) throw new Error("Invalid calendar data");
    lines.push("BEGIN:VEVENT",`UID:${e.id}@epocarpc.com`,`SEQUENCE:${e.revision}`,`DTSTAMP:${stamp(e.changed_at)}`,`LAST-MODIFIED:${stamp(e.changed_at)}`,`DTSTART:${stamp(e.starts)}`);
    if (e.ends) lines.push(`DTEND:${stamp(e.ends)}`);
    lines.push(`SUMMARY:${e.cancelled ? "Evento non più disponibile" : escape(e.title)}`,`STATUS:${e.cancelled ? "CANCELLED" : "CONFIRMED"}`);
    if (!e.cancelled) {
      if (e.description) lines.push(`DESCRIPTION:${escape(e.description)}`);
      if (e.location) lines.push(`LOCATION:${escape(e.location)}`);
      lines.push(`URL:https://epocarpc.com/eventi#evento-${e.id}`);
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR"); return lines.map(fold).join("\r\n") + "\r\n";
}
export default async function handler(req, res) {
  if (!["GET","HEAD"].includes(req.method)) {res.setHeader("Allow","GET, HEAD");return res.status(405).end();}
  const host = process.env.VITE_SUPABASE_URL, key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  try {
    if (!host || !key) throw new Error("not_configured");
    const events = []; let after;
    for (;;) {
      const url = new URL("/rest/v1/rpc/public_events_calendar",host);
      url.searchParams.set("_limit","200");if(after)url.searchParams.set("_after",after);
      const result = await fetch(url,{headers:{apikey:key},signal:AbortSignal.timeout(8000)});
      if (!result.ok) throw new Error("unavailable");
      const page = await result.json();
      if (!Array.isArray(page) || page.length > 200) throw new Error("invalid_page");
      for (const row of page) {
        if (!uuid.test(row.id) || (after && row.id <= after)) throw new Error("invalid_order");
        after = row.id; events.push(row);
      }
      if (page.length < 200) break;
    }
    const body = calendarText(events), etag = '"' + createHash("sha256").update(body).digest("hex") + '"';
    res.setHeader("Content-Type","text/calendar; charset=utf-8");
    res.setHeader("Cache-Control","public, max-age=60, s-maxage=900");res.setHeader("ETag",etag);
    if (req.headers["if-none-match"] === etag) return res.status(304).end();
    res.status(200);return res.end(req.method === "HEAD" ? undefined : body);
  } catch {
    res.setHeader("Cache-Control","no-store");return res.status(503).end("Calendario temporaneamente non disponibile. Riprova più tardi.");
  }
}

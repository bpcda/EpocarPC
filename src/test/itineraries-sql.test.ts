// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { expect, it } from "vitest";

it("keeps drafts private, validates published routes and protects addresses and revisions", async () => {
  const name = "epocar-itineraries-" + randomUUID().slice(0, 8);
  const docker = (args: string[], input?: string) => execFileSync("docker", args, { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
  const sql = (input: string) => docker(["exec", "-i", name, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-qAt"], input);
  const admin = randomUUID(), staff = randomUUID(), board = randomUUID();
  const user = (actor: string, query: string) => sql(`set role authenticated; set test.uid='${actor}'; ${query}`);
  const draft = randomUUID(), published = randomUUID();
  const insert = (id: string, slug: string, fields = "", values = "") => `insert into itineraries(id,title,slug${fields}) values('${id}','Percorso test','${slug}'${values})`;
  docker(["run", "--rm", "-d", "--network", "none", "--name", name, "-e", "POSTGRES_HOST_AUTH_METHOD=trust", "postgres:17"]);
  try {
    let ready = false;
    for (let n = 0; n < 100 && !ready; n++) {
      try { ready = sql("select split_part(pg_read_file('postmaster.pid'),chr(10),1)='1'") === "t"; } catch { /* Startup. */ }
      if (!ready) await delay(150);
    }
    expect(ready).toBe(true);
    sql(`create role anon; create role authenticated; create schema auth;
      create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
      grant usage on schema auth to authenticated;
      create function has_role(uuid,text) returns boolean language sql as $$select $1='${admin}'::uuid and $2='admin'$$;`);
    const migration = readFileSync("setup/itineraries.sql", "utf8");
    sql(migration); sql(migration);
    user(admin, insert(draft, "bozza"));
    expect(sql("set role anon; select count(*) from itineraries")).toBe("0");
    expect(user(staff, "select count(*) from itineraries")).toBe("0");
    expect(user(board, "select count(*) from itineraries")).toBe("0");
    expect(() => user(staff, insert(randomUUID(), "vietato"))).toThrow();
    expect(() => user(board, insert(randomUUID(), "vietato"))).toThrow();
    expect(() => sql(`set role anon; ${insert(randomUUID(), "vietato")}`)).toThrow();
    expect(() => user(admin, `update itineraries set published=true where id='${draft}'`)).toThrow();
    expect(() => user(admin, insert(randomUUID(), "bad", ",map_url", ",'javascript:alert(1)'"))).toThrow();
    expect(() => user(admin, insert(randomUUID(), "bad", ",map_url", ",'https://user:pass@example.invalid'"))).toThrow();
    for (const stops of ["{}", '[{"name":""}]', '[{"name":"Tappa","location":1,"description":"","map_url":""}]', '[{"name":"Tappa","location":"","description":"","map_url":"javascript:alert(1)"}]']) {
      expect(() => user(admin, insert(randomUUID(), "bad", ",stops", `,'${stops}'::jsonb`))).toThrow();
    }
    expect(() => user(admin, insert(randomUUID(), "bad", ",vehicles", ",array['aereo']"))).toThrow();
    expect(() => user(admin, insert(randomUUID(), "bad", ",vehicles", ",array[null]::text[]"))).toThrow();
    expect(() => user(admin, insert(randomUUID(), "bad", ",distance_km", ",-1"))).toThrow();
    const complete = ",summary,content,start,finish,map_url,stops,published";
    const valid = `,'Descrizione breve','<p>Paesaggio</p>','Piacenza','Bobbio','https://maps.google.com/?q=Bobbio','[{"name":"Sosta","location":"Bobbio","description":"","map_url":"https://maps.google.com/?q=Bobbio"}]'::jsonb,true`;
    expect(() => user(admin, insert(randomUUID(), "vuoto", complete, valid.replace("<p>Paesaggio</p>", "<p>&nbsp;</p>")))).toThrow();
    user(admin, insert(published, "giro-test", complete, valid));
    expect(sql("set role anon; select slug from itineraries")).toBe("giro-test");
    expect(user(staff, "select slug from itineraries")).toBe("giro-test");
    expect(user(admin, "select count(*) from itineraries")).toBe("2");
    expect(() => user(admin, insert(randomUUID(), "giro-test"))).toThrow();
    expect(() => user(admin, insert(draft, "id-duplicato"))).toThrow();
    expect(user(staff, `with changed as(update itineraries set title='Cambio' where id='${published}' returning id) select count(*) from changed`)).toBe("0");
    expect(() => user(admin, `update itineraries set slug='nuovo-url' where id='${published}'`)).toThrow();
    expect(() => user(admin, `update itineraries set revision=999 where id='${published}'`)).toThrow();
    user(admin, `update itineraries set title='Titolo nuovo' where id='${published}' and revision=1`);
    expect(sql(`select slug,revision from itineraries where id='${published}'`)).toBe("giro-test|2");
    expect(user(admin, `with changed as(update itineraries set title='Perso' where id='${published}' and revision=1 returning id) select count(*) from changed`)).toBe("0");
    expect(user(admin, `with removed as(delete from itineraries where id='${published}' and revision=1 returning id) select count(*) from removed`)).toBe("0");
    user(admin, `update itineraries set published=false where id='${published}' and revision=2`);
    expect(sql("set role anon; select count(*) from itineraries")).toBe("0");
    user(admin, `delete from itineraries where id='${published}' and revision=3`);
    expect(user(admin, "select count(*) from itineraries")).toBe("1");
  } finally { docker(["rm", "-f", name]); }
}, 120000);

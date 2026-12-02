-- EPOCAR public event calendar. Apply to the external EPOCAR database after events-v10.sql.
-- Additive and rerunnable. No registrations, members or private documents are exposed.
BEGIN;
CREATE TABLE IF NOT EXISTS public.event_calendar_entries (
  event_id uuid PRIMARY KEY,
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  starts timestamptz NOT NULL,
  ends timestamptz,
  changed_at timestamptz NOT NULL DEFAULT now(),
  cancelled boolean NOT NULL DEFAULT false
);
ALTER TABLE public.event_calendar_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_calendar_entries FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.event_calendar_track() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE public.event_calendar_entries SET cancelled = true, revision = revision + 1, changed_at = now()
    WHERE event_id = OLD.id AND NOT cancelled;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF ROW(NEW.published,NEW.title,NEW.description,NEW.location,NEW.date,NEW.end_date)
       IS NOT DISTINCT FROM ROW(OLD.published,OLD.title,OLD.description,OLD.location,OLD.date,OLD.end_date) THEN
      RETURN NEW;
    END IF;
  END IF;
  IF NEW.published IS TRUE AND NEW.date IS NOT NULL AND (NEW.end_date IS NULL OR NEW.end_date >= NEW.date) THEN
    INSERT INTO public.event_calendar_entries(event_id,starts,ends) VALUES(NEW.id,NEW.date,NEW.end_date)
    ON CONFLICT(event_id) DO UPDATE SET starts = EXCLUDED.starts, ends = EXCLUDED.ends,
      cancelled = false, revision = public.event_calendar_entries.revision + 1, changed_at = now();
  ELSE
    UPDATE public.event_calendar_entries SET cancelled = true, revision = revision + 1, changed_at = now()
    WHERE event_id = NEW.id AND NOT cancelled;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.event_calendar_track() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS event_calendar_track ON public.events;
CREATE TRIGGER event_calendar_track AFTER INSERT OR UPDATE OR DELETE ON public.events
FOR EACH ROW EXECUTE FUNCTION public.event_calendar_track();

INSERT INTO public.event_calendar_entries(event_id,starts,ends,changed_at)
SELECT id,date,end_date,coalesce(updated_at,created_at,now()) FROM public.events
WHERE published IS TRUE AND date IS NOT NULL AND (end_date IS NULL OR end_date >= date)
ON CONFLICT(event_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.public_events_calendar(_after uuid DEFAULT NULL, _limit integer DEFAULT 200)
RETURNS TABLE(id uuid,title text,description text,location text,starts timestamptz,ends timestamptz,
  revision integer,changed_at timestamptz,cancelled boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.event_id,
    CASE WHEN c.cancelled THEN 'Evento non più disponibile' ELSE e.title END,
    CASE WHEN c.cancelled THEN NULL::text ELSE e.description END,
    CASE WHEN c.cancelled THEN NULL::text ELSE e.location END,
    c.starts,c.ends,c.revision,c.changed_at,c.cancelled
  FROM public.event_calendar_entries c LEFT JOIN public.events e ON e.id = c.event_id
  WHERE (_after IS NULL OR c.event_id > _after)
    AND (c.cancelled OR (e.published IS TRUE AND e.date IS NOT NULL AND (e.end_date IS NULL OR e.end_date >= e.date)))
  ORDER BY c.event_id LIMIT least(greatest(coalesce(_limit,200),1),500)
$$;
REVOKE ALL ON FUNCTION public.public_events_calendar(uuid,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_events_calendar(uuid,integer) TO anon,authenticated;
COMMIT;

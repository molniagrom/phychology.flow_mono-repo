export const up=pgm=>pgm.sql(`
  ALTER TABLE test_templates ADD COLUMN draft_revision_floor integer NOT NULL DEFAULT 0 CHECK(draft_revision_floor>=0);
  UPDATE test_templates t SET draft_revision_floor=d.revision FROM test_template_drafts d WHERE d.template_id=t.id;

  CREATE FUNCTION guard_test_template_revision_floor() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_OP='INSERT' THEN
      IF NEW.draft_revision_floor<>0 THEN RAISE EXCEPTION 'New template draft revision floor must start at zero' USING ERRCODE='23514'; END IF;
      RETURN NEW;
    END IF;
    IF NEW.draft_revision_floor IS DISTINCT FROM OLD.draft_revision_floor AND
       (pg_trigger_depth()<2 OR NEW.draft_revision_floor::bigint<>OLD.draft_revision_floor::bigint+1) THEN
      RAISE EXCEPTION 'Draft revision floor may advance only through draft reservation' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END;
  $$;
  CREATE TRIGGER test_template_revision_floor_guard BEFORE INSERT OR UPDATE OF draft_revision_floor ON test_templates
    FOR EACH ROW EXECUTE FUNCTION guard_test_template_revision_floor();

  CREATE FUNCTION check_test_draft_revision_pair() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF EXISTS(SELECT 1 FROM test_templates t JOIN test_template_drafts d ON d.template_id=t.id
              WHERE t.id=NEW.id AND t.draft_revision_floor<>d.revision) THEN
      RAISE EXCEPTION 'Draft revision floor differs from live draft' USING ERRCODE='23514';
    END IF;
    RETURN NULL;
  END;
  $$;
  CREATE CONSTRAINT TRIGGER test_draft_revision_pair_guard AFTER UPDATE ON test_templates
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
    WHEN (OLD.draft_revision_floor IS DISTINCT FROM NEW.draft_revision_floor)
    EXECUTE FUNCTION check_test_draft_revision_pair();

  CREATE FUNCTION reserve_test_draft_revision() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE next_revision integer;
  BEGIN
    IF TG_OP='INSERT' THEN
      UPDATE test_templates SET draft_revision_floor=draft_revision_floor+1
      WHERE id=NEW.template_id AND draft_revision_floor<2147483647
      RETURNING draft_revision_floor INTO next_revision;
      IF NOT FOUND THEN RAISE EXCEPTION 'Draft revision exhausted' USING ERRCODE='23514'; END IF;
      NEW.revision:=next_revision;
    ELSE
      IF NEW.template_id IS DISTINCT FROM OLD.template_id OR
         NEW.revision::bigint<>OLD.revision::bigint+1 THEN
        RAISE EXCEPTION 'Draft revision conflict' USING ERRCODE='23514';
      END IF;
      UPDATE test_templates SET draft_revision_floor=draft_revision_floor+1
      WHERE id=OLD.template_id AND draft_revision_floor=OLD.revision AND draft_revision_floor<2147483647
      RETURNING draft_revision_floor INTO next_revision;
      IF NOT FOUND OR next_revision<>NEW.revision THEN
        RAISE EXCEPTION 'Draft revision conflict' USING ERRCODE='23514';
      END IF;
    END IF;
    RETURN NEW;
  END;
  $$;
  CREATE TRIGGER test_draft_epoch_guard BEFORE INSERT OR UPDATE ON test_template_drafts
    FOR EACH ROW EXECUTE FUNCTION reserve_test_draft_revision();
`)
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}

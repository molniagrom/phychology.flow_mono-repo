export const up=pgm=>pgm.sql(`
  CREATE TABLE client_test_continuations (
    owner_psychologist_id uuid NOT NULL REFERENCES users(id),
    card_id uuid NOT NULL REFERENCES client_cards(id),
    client_request_id uuid NOT NULL,
    kind text NOT NULL CHECK(kind IN ('EXTEND','NEW')),
    source_assignment_id uuid NOT NULL REFERENCES client_test_assignments(id),
    assignment_id uuid NOT NULL REFERENCES client_test_assignments(id),
    previous_total integer NOT NULL CHECK(previous_total BETWEEN 2 AND 60),
    total integer NOT NULL CHECK(total BETWEEN 2 AND 60),
    preview_hash text NOT NULL CHECK(preview_hash ~ '^[0-9a-f]{64}$'),
    input_hash text NOT NULL CHECK(input_hash ~ '^[0-9a-f]{64}$'),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(owner_psychologist_id,card_id,client_request_id),
    UNIQUE(source_assignment_id,previous_total),
    CHECK((kind='EXTEND' AND source_assignment_id=assignment_id AND total>previous_total)
       OR (kind='NEW' AND source_assignment_id<>assignment_id))
  );
  CREATE UNIQUE INDEX continuation_new_target ON client_test_continuations(assignment_id) WHERE kind='NEW';

  -- Keep the existing INSERT checks intact. Only a receipt trigger may advance the plan.
  CREATE OR REPLACE TRIGGER client_test_assignment_guard BEFORE INSERT ON client_test_assignments
    FOR EACH ROW EXECUTE FUNCTION guard_client_test_assignment();
  CREATE FUNCTION guard_assignment_extension() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_OP='UPDATE' AND pg_trigger_depth()=2
      AND (to_jsonb(NEW)-'total_slots'-'opens_on')=(to_jsonb(OLD)-'total_slots'-'opens_on')
      AND EXISTS(SELECT 1 FROM client_test_continuations r WHERE r.source_assignment_id=OLD.id
        AND r.kind='EXTEND' AND r.previous_total=OLD.total_slots AND r.total=NEW.total_slots)
    THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'Assignment history is immutable' USING ERRCODE='23514';
  END;
  $$;
  CREATE TRIGGER assignment_extension_guard BEFORE UPDATE OR DELETE ON client_test_assignments
    FOR EACH ROW EXECUTE FUNCTION guard_assignment_extension();

  CREATE FUNCTION guard_client_test_continuation() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE a client_test_assignments%ROWTYPE; c client_cards%ROWTYPE;
  BEGIN
    IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Continuation history is immutable' USING ERRCODE='23514'; END IF;
    SELECT * INTO c FROM client_cards WHERE id=NEW.card_id AND owner_psychologist_id=NEW.owner_psychologist_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Continuation unavailable' USING ERRCODE='23514'; END IF;
    SELECT * INTO a FROM client_test_assignments WHERE id=NEW.source_assignment_id AND card_id=c.id
      AND owner_psychologist_id=c.owner_psychologist_id AND kind='BUILT_IN' AND schedule_mode<>'single' FOR UPDATE;
    IF NOT FOUND OR a.total_slots<>NEW.previous_total
      OR EXISTS(SELECT 1 FROM client_test_assignment_finishes WHERE assignment_id=a.id)
      OR (SELECT count(*) FROM client_test_attempts WHERE assignment_id=a.id AND status='SUBMITTED')<>a.total_slots
    THEN RAISE EXCEPTION 'Continuation unavailable' USING ERRCODE='23514'; END IF;
    IF NEW.kind='NEW' AND NOT EXISTS(
      SELECT 1 FROM client_test_assignments n WHERE n.id=NEW.assignment_id AND n.card_id=c.id
        AND n.owner_psychologist_id=c.owner_psychologist_id AND n.test_version_id=a.test_version_id
        AND n.stage_id=c.stage_id AND n.protocol_version_id=c.protocol_version_id AND n.schedule_mode<>'single'
        AND n.total_slots=NEW.total AND n.client_request_id=NEW.client_request_id
        AND NOT EXISTS(SELECT 1 FROM client_test_attempts WHERE assignment_id=n.id)
        AND NOT EXISTS(SELECT 1 FROM client_test_assignment_finishes WHERE assignment_id=n.id)
    ) THEN RAISE EXCEPTION 'Invalid continuation target' USING ERRCODE='23514'; END IF;
    NEW.created_at:=clock_timestamp();
    RETURN NEW;
  END;
  $$;
  CREATE TRIGGER continuation_guard BEFORE INSERT OR UPDATE OR DELETE ON client_test_continuations
    FOR EACH ROW EXECUTE FUNCTION guard_client_test_continuation();

  CREATE FUNCTION apply_client_test_extension() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE a client_test_assignments%ROWTYPE; planned date;
  BEGIN
    UPDATE client_test_assignments SET total_slots=NEW.total WHERE id=NEW.source_assignment_id
      AND total_slots=NEW.previous_total RETURNING * INTO a;
    IF NOT FOUND THEN RAISE EXCEPTION 'Continuation unavailable' USING ERRCODE='23514'; END IF;
    IF a.schedule_mode='calendar' THEN
      IF a.first_date+NEW.previous_total*a.interval_days < (clock_timestamp() AT TIME ZONE a.time_zone)::date
      THEN RAISE EXCEPTION 'Continuation unavailable' USING ERRCODE='23514'; END IF;
      INSERT INTO client_test_occurrences(assignment_id,slot_no,planned_date,opens_on)
        SELECT a.id,n,a.first_date+(n-1)*a.interval_days,a.first_date+(n-1)*a.interval_days-a.early_opening_days
        FROM generate_series(NEW.previous_total+1,NEW.total) n;
    ELSE
      SELECT (submitted_at AT TIME ZONE a.time_zone)::date+a.interval_days INTO STRICT planned
        FROM client_test_attempts WHERE assignment_id=a.id AND slot_no=NEW.previous_total AND status='SUBMITTED';
      INSERT INTO client_test_occurrences(assignment_id,slot_no,planned_date,opens_on)
        VALUES(a.id,NEW.previous_total+1,planned,planned-a.early_opening_days);
    END IF;
    RETURN NEW;
  END;
  $$;
  CREATE TRIGGER apply_extension AFTER INSERT ON client_test_continuations
    FOR EACH ROW WHEN (NEW.kind='EXTEND') EXECUTE FUNCTION apply_client_test_extension();
`)
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}

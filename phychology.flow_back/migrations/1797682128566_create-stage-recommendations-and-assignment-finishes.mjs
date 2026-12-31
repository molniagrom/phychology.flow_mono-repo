export const up=pgm=>pgm.sql(`
  CREATE TABLE psychologist_stage_recommendations(
    owner_psychologist_id uuid NOT NULL REFERENCES users(id), protocol_version_id uuid NOT NULL, stage_id uuid NOT NULL,
    revision integer NOT NULL CHECK(revision>0), items jsonb NOT NULL CHECK(jsonb_typeof(items)='array' AND jsonb_array_length(items)<=20),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(owner_psychologist_id,protocol_version_id,stage_id),
    FOREIGN KEY(protocol_version_id,stage_id) REFERENCES protocol_stages(version_id,id)
  );
  CREATE TABLE client_stage_transition_confirmations(
    transition_id uuid PRIMARY KEY REFERENCES client_card_stage_transitions(id),
    request_digest text NOT NULL CHECK(request_digest ~ '^[a-f0-9]{64}$'),
    created_assignment_ids uuid[] NOT NULL, continued_assignment_ids uuid[] NOT NULL, finished_assignment_ids uuid[] NOT NULL,
    CHECK(cardinality(created_assignment_ids)<=20 AND cardinality(continued_assignment_ids)<=20 AND cardinality(finished_assignment_ids)<=20)
  );
  CREATE TABLE client_test_assignment_finishes(
    assignment_id uuid PRIMARY KEY REFERENCES client_test_assignments(id),
    transition_id uuid NOT NULL REFERENCES client_card_stage_transitions(id),
    finished_at timestamptz NOT NULL DEFAULT clock_timestamp()
  );
  CREATE FUNCTION stage_confirmation_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN RAISE EXCEPTION 'Stage confirmation history is immutable' USING ERRCODE='23514'; END;
  $$;
  CREATE TRIGGER stage_confirmation_guard BEFORE UPDATE OR DELETE ON client_stage_transition_confirmations FOR EACH ROW EXECUTE FUNCTION stage_confirmation_immutable();
  CREATE TRIGGER assignment_finish_immutable BEFORE UPDATE OR DELETE ON client_test_assignment_finishes FOR EACH ROW EXECUTE FUNCTION stage_confirmation_immutable();
  CREATE FUNCTION guard_assignment_finish() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF NOT EXISTS(SELECT 1 FROM client_test_assignments a JOIN client_card_stage_transitions t ON t.id=NEW.transition_id
      WHERE a.id=NEW.assignment_id AND a.card_id=t.card_id AND a.owner_psychologist_id=t.owner_psychologist_id
      AND (a.kind='BUILT_IN' OR a.external_method_version_id IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM client_external_results r WHERE r.assignment_id=a.id)
      AND (SELECT count(*) FROM client_test_attempts p WHERE p.assignment_id=a.id AND p.status='SUBMITTED')<a.total_slots
      FOR UPDATE OF a) THEN RAISE EXCEPTION 'Assignment cannot finish' USING ERRCODE='23514'; END IF;
    NEW.finished_at:=clock_timestamp(); RETURN NEW;
  END;
  $$;
  CREATE TRIGGER assignment_finish_guard BEFORE INSERT ON client_test_assignment_finishes FOR EACH ROW EXECUTE FUNCTION guard_assignment_finish();
  CREATE FUNCTION guard_stage_confirmation() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE t client_card_stage_transitions%ROWTYPE;
  BEGIN
    SELECT * INTO t FROM client_card_stage_transitions WHERE id=NEW.transition_id;
    IF NOT FOUND OR EXISTS(
      SELECT 1 FROM unnest(NEW.created_assignment_ids||NEW.continued_assignment_ids||NEW.finished_assignment_ids) ids(id)
      GROUP BY id HAVING id IS NULL OR count(*)>1
    ) OR EXISTS(
      SELECT 1 FROM unnest(NEW.created_assignment_ids) x(id) LEFT JOIN client_test_assignments a ON a.id=x.id
      WHERE a.id IS NULL OR a.card_id<>t.card_id OR a.owner_psychologist_id<>t.owner_psychologist_id
        OR a.protocol_version_id<>t.protocol_version_id OR a.stage_id<>t.to_stage_id
        OR a.created_at<t.changed_at
    ) OR EXISTS(
      SELECT 1 FROM unnest(NEW.continued_assignment_ids) x(id) LEFT JOIN client_test_assignments a ON a.id=x.id
      WHERE a.id IS NULL OR a.card_id<>t.card_id OR a.owner_psychologist_id<>t.owner_psychologist_id
        OR EXISTS(SELECT 1 FROM client_test_assignment_finishes f WHERE f.assignment_id=a.id)
    ) OR EXISTS(
      SELECT 1 FROM unnest(NEW.finished_assignment_ids) x(id) LEFT JOIN client_test_assignment_finishes f ON f.assignment_id=x.id AND f.transition_id=t.id
      WHERE f.assignment_id IS NULL
    ) THEN RAISE EXCEPTION 'Invalid stage confirmation receipt' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END;
  $$;
  CREATE TRIGGER stage_confirmation_insert_guard BEFORE INSERT ON client_stage_transition_confirmations FOR EACH ROW EXECUTE FUNCTION guard_stage_confirmation();
    CREATE OR REPLACE FUNCTION client_test_occurrence_is_current(p_assignment uuid,p_slot integer) RETURNS boolean LANGUAGE sql AS $$
      WITH context AS (
        SELECT a.id,a.schedule_mode,a.missed_policy,(clock_timestamp() AT TIME ZONE a.time_zone)::date today FROM client_test_assignments a WHERE a.id=p_assignment AND NOT EXISTS(SELECT 1 FROM client_test_assignment_finishes f WHERE f.assignment_id=a.id)
      ), effective AS (
        SELECT o.slot_no,c.today,c.schedule_mode,c.missed_policy,
          COALESCE(d.planned_date,o.planned_date) planned_date,COALESCE(d.opens_on,o.opens_on) opens_on,
          COALESCE(d.deadline_date,n.planned_date) deadline_date,
          COALESCE(t.status='SUBMITTED',false) submitted,COALESCE(d.kind='CANCEL',false) cancelled
        FROM client_test_occurrences o JOIN context c ON c.id=o.assignment_id
        LEFT JOIN client_test_occurrences n ON n.assignment_id=o.assignment_id AND n.slot_no=o.slot_no+1
        LEFT JOIN client_test_attempts t ON t.assignment_id=o.assignment_id AND t.slot_no=o.slot_no
        LEFT JOIN LATERAL (SELECT kind,planned_date,opens_on,deadline_date FROM client_test_occurrence_decisions
          WHERE occurrence_id=o.id ORDER BY revision DESC LIMIT 1) d ON true
      ), classified AS (
        SELECT *,COALESCE(schedule_mode='calendar' AND NOT submitted AND NOT cancelled AND deadline_date<=today,false) missed FROM effective
      ), eligible AS (
        SELECT slot_no,opens_on,today FROM classified
        WHERE NOT submitted AND NOT cancelled AND NOT missed
          AND NOT(missed_policy IS NOT DISTINCT FROM 'pause' AND EXISTS(SELECT 1 FROM classified WHERE missed))
        ORDER BY planned_date,slot_no LIMIT 1
      )
      SELECT COALESCE((SELECT slot_no=p_slot AND opens_on<=today FROM eligible),false)
    $$;
  CREATE FUNCTION guard_finished_assignment_write() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF EXISTS(SELECT 1 FROM client_test_assignment_finishes f WHERE f.assignment_id=NEW.assignment_id)
    THEN RAISE EXCEPTION 'Assignment finished' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END;
  $$;
  CREATE TRIGGER finished_occurrence_decision_guard BEFORE INSERT ON client_test_occurrence_decisions FOR EACH ROW EXECUTE FUNCTION guard_finished_assignment_write();
  CREATE TRIGGER finished_external_result_guard BEFORE INSERT ON client_external_results FOR EACH ROW EXECUTE FUNCTION guard_finished_assignment_write();
`)
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}

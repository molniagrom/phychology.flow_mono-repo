export const up=pgm=>pgm.sql(`
  -- A direct SQL INSERT/UPDATE can arrive without the application's row locks.
  -- Obtain card then assignment and re-read terminal state after any wait.
  CREATE OR REPLACE FUNCTION guard_finished_assignment_write() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    PERFORM c.id FROM client_test_assignments a JOIN client_cards c ON c.id=a.card_id
      WHERE a.id=NEW.assignment_id FOR UPDATE OF c;
    IF NOT FOUND THEN RAISE EXCEPTION 'Assignment unavailable' USING ERRCODE='23514'; END IF;
    PERFORM a.id FROM client_test_assignments a WHERE a.id=NEW.assignment_id FOR UPDATE OF a;
    IF NOT FOUND OR EXISTS(SELECT 1 FROM client_test_assignment_finishes f WHERE f.assignment_id=NEW.assignment_id)
    THEN RAISE EXCEPTION 'Assignment finished' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END;
  $$;
  CREATE TRIGGER a_finished_attempt_guard BEFORE INSERT OR UPDATE ON client_test_attempts FOR EACH ROW EXECUTE FUNCTION guard_finished_assignment_write();
  CREATE TRIGGER a_finished_occurrence_guard BEFORE INSERT ON client_test_occurrences FOR EACH ROW EXECUTE FUNCTION guard_finished_assignment_write();
  CREATE FUNCTION require_assignment_finish_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF NOT EXISTS(SELECT 1 FROM client_stage_transition_confirmations r
      WHERE r.transition_id=NEW.transition_id AND NEW.assignment_id=ANY(r.finished_assignment_ids))
    THEN RAISE EXCEPTION 'Assignment finish requires confirmation receipt' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END;
  $$;
  CREATE CONSTRAINT TRIGGER assignment_finish_receipt_guard AFTER INSERT ON client_test_assignment_finishes
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION require_assignment_finish_receipt();
`)
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}

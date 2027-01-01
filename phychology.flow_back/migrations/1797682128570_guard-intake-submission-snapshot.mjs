export const up=pgm=>pgm.sql(`
  ALTER TABLE client_intakes ADD CONSTRAINT intake_consultation_pair CHECK(
    (answers->'q4'='"NOT_APPLICABLE"'::jsonb)=(answers->'q5'='"NOT_APPLICABLE"'::jsonb));
  -- Match ECMAScript trim exactly for the accepted text characters; preserve
  -- every number, explicit N/A and the order of the three independent texts.
  CREATE FUNCTION canonical_intake_submission(a jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
  DECLARE spaces text:=chr(9)||chr(10)||chr(13)||chr(32)||chr(160)||chr(5760)||
    chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||
    chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288);
  BEGIN
    RETURN a||jsonb_build_object('q1',btrim(a->>'q1',spaces),'q7',btrim(a->>'q7',spaces),'q8',jsonb_build_array(
      btrim(a->'q8'->>0,spaces),btrim(a->'q8'->>1,spaces),btrim(a->'q8'->>2,spaces)));
  END;
  $$;
  CREATE FUNCTION guard_intake_submission_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF OLD.status='DRAFT' AND NEW.status='SUBMITTED' AND
      (NEW.position IS DISTINCT FROM OLD.position OR NEW.answers IS DISTINCT FROM canonical_intake_submission(OLD.answers))
    THEN RAISE EXCEPTION 'Submit exact persisted intake snapshot' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END;
  $$;
  CREATE TRIGGER intake_submission_snapshot_guard BEFORE UPDATE ON client_intakes FOR EACH ROW EXECUTE FUNCTION guard_intake_submission_snapshot();
`)
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}

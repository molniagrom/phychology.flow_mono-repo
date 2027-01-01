export const up=pgm=>pgm.sql(`
  ALTER TABLE client_memberships ADD CONSTRAINT client_membership_intake_scope UNIQUE(id,card_id);
  CREATE FUNCTION valid_intake_answers(a jsonb,terminal boolean) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
  DECLARE k text; v jsonb; n numeric;
  BEGIN
    IF jsonb_typeof(a)<>'object' OR NOT a ?& ARRAY['q1','q2','q3','q4','q5','q6','q7','q8']
      OR (SELECT count(*) FROM jsonb_object_keys(a))<>8 THEN RETURN false; END IF;
    FOREACH k IN ARRAY ARRAY['q1','q7'] LOOP
      v:=a->k;
      IF v='null'::jsonb AND NOT terminal THEN CONTINUE; END IF;
      IF jsonb_typeof(v)<>'string' OR char_length(v#>>'{}')>500 OR (terminal AND (v#>>'{}') !~ '[^[:space:]]') THEN RETURN false; END IF;
    END LOOP;
    FOREACH k IN ARRAY ARRAY['q2','q3','q4','q5','q6'] LOOP
      v:=a->k;
      IF v='null'::jsonb AND NOT terminal THEN CONTINUE; END IF;
      IF k IN('q4','q5') AND v='"NOT_APPLICABLE"'::jsonb THEN CONTINUE; END IF;
      IF jsonb_typeof(v)<>'number' THEN RETURN false; END IF;
      n:=(v#>>'{}')::numeric;
      IF n<0 OR n>100 OR trunc(n)<>n THEN RETURN false; END IF;
    END LOOP;
    IF terminal AND ((a->'q4'='"NOT_APPLICABLE"'::jsonb)<>(a->'q5'='"NOT_APPLICABLE"'::jsonb)) THEN RETURN false; END IF;
    IF jsonb_typeof(a->'q8')<>'array' OR jsonb_array_length(a->'q8')<>3 THEN RETURN false; END IF;
    FOR v IN SELECT value FROM jsonb_array_elements(a->'q8') LOOP
      IF v='null'::jsonb AND NOT terminal THEN CONTINUE; END IF;
      IF jsonb_typeof(v)<>'string' OR char_length(v#>>'{}')>500 OR (terminal AND (v#>>'{}') !~ '[^[:space:]]') THEN RETURN false; END IF;
    END LOOP;
    RETURN true;
  END;
  $$;
  CREATE TABLE client_intakes(
    membership_id uuid PRIMARY KEY, card_id uuid NOT NULL UNIQUE,
    schema_version integer NOT NULL DEFAULT 1 CHECK(schema_version=1),
    status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN('DRAFT','SUBMITTED')),
    revision integer NOT NULL CHECK(revision>0), position integer NOT NULL CHECK(position BETWEEN 1 AND 8),
    answers jsonb NOT NULL CHECK(jsonb_typeof(answers)='object' AND octet_length(answers::text)<=16384 AND valid_intake_answers(answers,status='SUBMITTED')),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    submitted_at timestamptz,
    FOREIGN KEY(membership_id,card_id) REFERENCES client_memberships(id,card_id),
    CHECK((status='DRAFT' AND submitted_at IS NULL) OR (status='SUBMITTED' AND submitted_at IS NOT NULL))
  );
  CREATE FUNCTION guard_client_intake() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Intake history protected' USING ERRCODE='23514'; END IF;
    IF TG_OP='INSERT' THEN
      IF NEW.status<>'DRAFT' OR NEW.revision<>1 OR NEW.submitted_at IS NOT NULL
      THEN RAISE EXCEPTION 'Intake must start as draft' USING ERRCODE='23514'; END IF;
      NEW.created_at:=clock_timestamp(); NEW.updated_at:=NEW.created_at; RETURN NEW;
    END IF;
    IF OLD.status='SUBMITTED' OR NEW.membership_id IS DISTINCT FROM OLD.membership_id OR NEW.card_id IS DISTINCT FROM OLD.card_id
      OR NEW.schema_version IS DISTINCT FROM OLD.schema_version OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.revision<>OLD.revision+1
    THEN RAISE EXCEPTION 'Intake revision protected' USING ERRCODE='23514'; END IF;
    NEW.updated_at:=clock_timestamp();
    IF NEW.status='SUBMITTED' THEN NEW.submitted_at:=NEW.updated_at; ELSE NEW.submitted_at:=NULL; END IF;
    RETURN NEW;
  END;
  $$;
  CREATE TRIGGER client_intake_guard BEFORE INSERT OR UPDATE OR DELETE ON client_intakes FOR EACH ROW EXECUTE FUNCTION guard_client_intake();
`)
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}

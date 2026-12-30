export const up=pgm=>{
  pgm.sql(`
    CREATE TABLE client_test_attempts (
      id uuid PRIMARY KEY,
      assignment_id uuid NOT NULL UNIQUE REFERENCES client_test_assignments(id),
      membership_id uuid NOT NULL REFERENCES client_memberships(id),
      test_version_id uuid NOT NULL REFERENCES test_template_versions(id),
      protocol_version_id uuid NOT NULL,
      stage_id uuid NOT NULL,
      status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN('DRAFT','SUBMITTED')),
      revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
      position integer NOT NULL DEFAULT 0 CHECK(position BETWEEN 0 AND 59),
      answers jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(CASE WHEN jsonb_typeof(answers)='array' THEN jsonb_array_length(answers)<=60 ELSE false END),
      started_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
      submitted_at timestamptz,
      FOREIGN KEY(protocol_version_id,stage_id) REFERENCES protocol_stages(version_id,id),
      CHECK(updated_at>=started_at),
      CHECK((status='DRAFT' AND submitted_at IS NULL) OR (status='SUBMITTED' AND submitted_at IS NOT NULL AND submitted_at=updated_at))
    );
    CREATE FUNCTION guard_client_test_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP='INSERT' THEN
        IF NEW.status<>'DRAFT' OR NEW.revision<>1 OR NEW.position<>0 OR NEW.answers<>'[]'::jsonb OR NEW.submitted_at IS NOT NULL THEN
          RAISE EXCEPTION 'Attempt must start as an empty draft' USING ERRCODE='23514';
        END IF;
        IF NOT EXISTS(
          SELECT 1 FROM client_test_assignments a JOIN client_memberships m ON m.card_id=a.card_id
          JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=m.card_id
          WHERE a.id=NEW.assignment_id AND m.id=NEW.membership_id AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL
            AND a.kind='BUILT_IN' AND a.test_version_id=NEW.test_version_id
            AND a.protocol_version_id=NEW.protocol_version_id AND a.stage_id=NEW.stage_id
            AND (clock_timestamp() AT TIME ZONE a.time_zone)::date>=a.opens_on
        ) THEN RAISE EXCEPTION 'Attempt requires an open assigned built-in version' USING ERRCODE='23514'; END IF;
        NEW.started_at:=clock_timestamp(); NEW.updated_at:=NEW.started_at;
        RETURN NEW;
      END IF;
      IF TG_OP='DELETE' OR OLD.status='SUBMITTED' THEN
        RAISE EXCEPTION 'Attempt history is immutable' USING ERRCODE='23514';
      END IF;
      IF NEW.id IS DISTINCT FROM OLD.id OR NEW.assignment_id IS DISTINCT FROM OLD.assignment_id OR NEW.membership_id IS DISTINCT FROM OLD.membership_id
        OR NEW.test_version_id IS DISTINCT FROM OLD.test_version_id OR NEW.protocol_version_id IS DISTINCT FROM OLD.protocol_version_id
        OR NEW.stage_id IS DISTINCT FROM OLD.stage_id OR NEW.started_at IS DISTINCT FROM OLD.started_at
        OR NEW.revision<>OLD.revision+1 THEN
        RAISE EXCEPTION 'Attempt identity and revision are protected' USING ERRCODE='23514';
      END IF;
      IF NEW.status='SUBMITTED' AND (NEW.answers IS DISTINCT FROM OLD.answers OR NEW.position IS DISTINCT FROM OLD.position) THEN
        RAISE EXCEPTION 'Submit the persisted draft' USING ERRCODE='23514';
      END IF;
      NEW.updated_at:=clock_timestamp();
      IF NEW.status='SUBMITTED' THEN NEW.submitted_at:=NEW.updated_at; ELSE NEW.submitted_at:=NULL; END IF;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER client_test_attempt_guard BEFORE INSERT OR UPDATE OR DELETE ON client_test_attempts
      FOR EACH ROW EXECUTE FUNCTION guard_client_test_attempt();
  `)
}
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}
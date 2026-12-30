export const up=pgm=>{
  pgm.sql(`
    ALTER TABLE client_test_attempts ADD UNIQUE(id,assignment_id,slot_no,test_version_id,submitted_at);
    ALTER TABLE client_test_occurrences ADD UNIQUE(id,assignment_id,slot_no);

    CREATE TABLE client_test_results (
      attempt_id uuid PRIMARY KEY,
      assignment_id uuid NOT NULL,
      occurrence_id uuid NOT NULL UNIQUE,
      slot_no integer NOT NULL,
      test_version_id uuid NOT NULL,
      submitted_at timestamptz NOT NULL,
      snapshot jsonb NOT NULL CHECK(
        snapshot @> '{"schemaVersion":1}'::jsonb AND snapshot ? 'scales'
        AND jsonb_typeof(snapshot->'scales')='array'
        AND jsonb_array_length(snapshot->'scales') BETWEEN 1 AND 10
        AND octet_length(snapshot::text)<=8192
      ),
      FOREIGN KEY(attempt_id,assignment_id,slot_no,test_version_id,submitted_at)
        REFERENCES client_test_attempts(id,assignment_id,slot_no,test_version_id,submitted_at),
      FOREIGN KEY(occurrence_id,assignment_id,slot_no)
        REFERENCES client_test_occurrences(id,assignment_id,slot_no)
    );
    CREATE TABLE client_test_result_releases (
      attempt_id uuid PRIMARY KEY REFERENCES client_test_results(attempt_id),
      owner_psychologist_id uuid NOT NULL REFERENCES users(id),
      released_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );

    CREATE FUNCTION guard_client_test_result() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP<>'INSERT' THEN
        RAISE EXCEPTION 'Result history is immutable' USING ERRCODE='23514';
      END IF;
      IF NOT EXISTS(
        SELECT 1 FROM client_test_attempts t JOIN test_template_versions v ON v.id=t.test_version_id
        WHERE t.id=NEW.attempt_id AND t.status='SUBMITTED' AND v.kind='SCORED'
      ) THEN RAISE EXCEPTION 'Result requires scored submission' USING ERRCODE='23514'; END IF;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER client_test_result_guard BEFORE INSERT OR UPDATE OR DELETE ON client_test_results
      FOR EACH ROW EXECUTE FUNCTION guard_client_test_result();

    -- A scored submission cannot commit without its snapshot, even on a direct update.
    CREATE FUNCTION require_client_test_result() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF EXISTS(SELECT 1 FROM test_template_versions WHERE id=NEW.test_version_id AND kind='SCORED')
        AND NOT EXISTS(SELECT 1 FROM client_test_results WHERE attempt_id=NEW.id) THEN
        RAISE EXCEPTION 'Scored submission requires result' USING ERRCODE='23514';
      END IF;
      RETURN NEW;
    END;
    $$;
    CREATE CONSTRAINT TRIGGER client_test_result_required AFTER UPDATE ON client_test_attempts
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.status='SUBMITTED')
      EXECUTE FUNCTION require_client_test_result();

    CREATE FUNCTION guard_client_test_result_release() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP<>'INSERT' THEN
        RAISE EXCEPTION 'Release history is immutable' USING ERRCODE='23514';
      END IF;
      IF NOT EXISTS(
        SELECT 1 FROM client_test_results r JOIN client_test_assignments a ON a.id=r.assignment_id
        JOIN client_cards c ON c.id=a.card_id AND c.owner_psychologist_id=a.owner_psychologist_id
        WHERE r.attempt_id=NEW.attempt_id AND a.result_visibility='AFTER_REVIEW'
          AND a.owner_psychologist_id=NEW.owner_psychologist_id
      ) THEN RAISE EXCEPTION 'Release requires owned result for review' USING ERRCODE='23514'; END IF;
      NEW.released_at:=clock_timestamp();
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER client_test_result_release_guard BEFORE INSERT OR UPDATE OR DELETE ON client_test_result_releases
      FOR EACH ROW EXECUTE FUNCTION guard_client_test_result_release();

    ALTER TABLE client_test_assignments DROP CONSTRAINT client_test_assignments_result_visibility_check,
      ADD CONSTRAINT client_test_assignments_result_visibility_check CHECK(result_visibility IN('FULL','AFTER_REVIEW','SCORES_ONLY'));
    CREATE OR REPLACE FUNCTION guard_client_test_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP<>'INSERT' THEN
        RAISE EXCEPTION 'Assignment history is immutable' USING ERRCODE='23514';
      END IF;
      IF NOT EXISTS(
        SELECT 1 FROM client_cards c JOIN client_memberships m ON m.card_id=c.id
        JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=c.id
        WHERE c.id=NEW.card_id AND c.owner_psychologist_id=NEW.owner_psychologist_id
          AND c.protocol_version_id=NEW.protocol_version_id AND c.stage_id=NEW.stage_id
          AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL
      ) THEN RAISE EXCEPTION 'Assignment requires owned linked card' USING ERRCODE='23514'; END IF;
      IF NEW.kind='BUILT_IN' AND NOT EXISTS(
        SELECT 1 FROM test_template_versions v JOIN test_templates t ON t.id=v.template_id
        WHERE v.id=NEW.test_version_id AND (t.scope='GLOBAL' OR
          (t.scope='PERSONAL' AND t.owner_psychologist_id=NEW.owner_psychologist_id))
          AND ((v.kind='UNSCORED' AND NEW.result_visibility IN('FULL','AFTER_REVIEW'))
            OR (v.kind='SCORED' AND NEW.result_visibility IN('SCORES_ONLY','AFTER_REVIEW')))
      ) THEN RAISE EXCEPTION 'Assignment requires accessible published test version and valid visibility' USING ERRCODE='23514'; END IF;
      IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=NEW.time_zone) THEN
        RAISE EXCEPTION 'Unknown assignment calendar time zone' USING ERRCODE='23514';
      END IF;
      RETURN NEW;
    END;
    $$;
  `)
}
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}

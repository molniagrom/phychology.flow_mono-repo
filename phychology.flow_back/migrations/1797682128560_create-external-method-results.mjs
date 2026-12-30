export const up=pgm=>{
  pgm.sql(`

    CREATE TABLE external_methods (
      id uuid PRIMARY KEY, owner_psychologist_id uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    CREATE TABLE external_method_versions (
      id uuid PRIMARY KEY, method_id uuid NOT NULL REFERENCES external_methods(id), version_number integer NOT NULL CHECK(version_number>0),
      title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 200 AND title ~ '[^[:space:]]'),
      fields jsonb NOT NULL CHECK(jsonb_typeof(fields)='array' AND jsonb_array_length(fields) BETWEEN 1 AND 10 AND octet_length(fields::text)<=16384),
      created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(method_id,version_number)
    );
    CREATE FUNCTION guard_external_method_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'External method history immutable' USING ERRCODE='23514'; END;
    $$;
    CREATE TRIGGER external_method_immutable BEFORE UPDATE OR DELETE ON external_methods FOR EACH ROW EXECUTE FUNCTION guard_external_method_immutable();
    CREATE TRIGGER external_method_version_immutable BEFORE UPDATE OR DELETE ON external_method_versions FOR EACH ROW EXECUTE FUNCTION guard_external_method_immutable();
    ALTER TABLE client_test_assignments ADD COLUMN external_method_version_id uuid REFERENCES external_method_versions(id),
      ADD CONSTRAINT assignment_external_method_kind CHECK(external_method_version_id IS NULL OR (kind='EXTERNAL' AND schedule_mode='single'));
    CREATE TABLE client_external_results (
      id uuid PRIMARY KEY,
      assignment_id uuid NOT NULL UNIQUE REFERENCES client_test_assignments(id),
      occurrence_id uuid NOT NULL UNIQUE,slot_no integer NOT NULL CHECK(slot_no=1),
      method_version_id uuid NOT NULL REFERENCES external_method_versions(id),
      membership_id uuid NOT NULL REFERENCES client_memberships(id),
      protocol_version_id uuid NOT NULL,stage_id uuid NOT NULL,
      author_role text NOT NULL CHECK(author_role IN('CLIENT','PSYCHOLOGIST')),
      author_psychologist_id uuid REFERENCES users(id),author_client_id uuid REFERENCES client_accounts(id),
      client_request_id uuid NOT NULL,
      actual_date date NOT NULL CHECK(actual_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
      values_snapshot jsonb NOT NULL CHECK(jsonb_typeof(values_snapshot)='array' AND jsonb_array_length(values_snapshot) BETWEEN 1 AND 10 AND octet_length(values_snapshot::text)<=8192),
      entered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      CHECK((author_role='CLIENT' AND author_client_id IS NOT NULL AND author_psychologist_id IS NULL) OR
        (author_role='PSYCHOLOGIST' AND author_psychologist_id IS NOT NULL AND author_client_id IS NULL)),
      FOREIGN KEY(occurrence_id,assignment_id,slot_no) REFERENCES client_test_occurrences(id,assignment_id,slot_no),
      FOREIGN KEY(protocol_version_id,stage_id) REFERENCES protocol_stages(version_id,id)
    );
    CREATE TABLE client_external_result_corrections (
      record_id uuid NOT NULL REFERENCES client_external_results(id),revision integer NOT NULL CHECK(revision>=2),
      actor_role text NOT NULL CHECK(actor_role IN('CLIENT','PSYCHOLOGIST')),
      actor_psychologist_id uuid REFERENCES users(id),actor_client_id uuid REFERENCES client_accounts(id),
      client_request_id uuid NOT NULL,previous_values jsonb NOT NULL,
      values_snapshot jsonb NOT NULL CHECK(jsonb_typeof(values_snapshot)='array' AND jsonb_array_length(values_snapshot) BETWEEN 1 AND 10 AND octet_length(values_snapshot::text)<=8192),
      entered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      PRIMARY KEY(record_id,revision),UNIQUE(record_id,client_request_id),
      CHECK((actor_role='CLIENT' AND actor_client_id IS NOT NULL AND actor_psychologist_id IS NULL) OR
        (actor_role='PSYCHOLOGIST' AND actor_psychologist_id IS NOT NULL AND actor_client_id IS NULL))
    );
    CREATE FUNCTION guard_external_result() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE a client_test_assignments%ROWTYPE;
    BEGIN
      IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'External result immutable' USING ERRCODE='23514'; END IF;
      SELECT * INTO a FROM client_test_assignments WHERE id=NEW.assignment_id FOR UPDATE;
      IF NOT FOUND OR a.kind<>'EXTERNAL' OR a.schedule_mode<>'single' OR a.external_method_version_id IS DISTINCT FROM NEW.method_version_id THEN
        RAISE EXCEPTION 'External result requires configured assignment' USING ERRCODE='23514'; END IF;
      IF NOT EXISTS(SELECT 1 FROM client_cards c JOIN client_memberships m ON m.card_id=c.id
        JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=c.id
        WHERE c.id=a.card_id AND c.owner_psychologist_id=a.owner_psychologist_id AND m.id=NEW.membership_id
          AND c.protocol_version_id=NEW.protocol_version_id AND c.stage_id=NEW.stage_id
          AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL
          AND ((NEW.author_role='CLIENT' AND NEW.author_client_id=m.client_id) OR
            (NEW.author_role='PSYCHOLOGIST' AND NEW.author_psychologist_id=c.owner_psychologist_id)))
      THEN RAISE EXCEPTION 'External result requires linked actor and current stage' USING ERRCODE='23514'; END IF;
      IF (clock_timestamp() AT TIME ZONE a.time_zone)::date<a.opens_on OR NEW.actual_date<a.opens_on OR NEW.actual_date>(clock_timestamp() AT TIME ZONE a.time_zone)::date
      THEN RAISE EXCEPTION 'External result date unavailable' USING ERRCODE='23514'; END IF;
      NEW.entered_at:=clock_timestamp();RETURN NEW;
    END;
    $$;
    CREATE TRIGGER external_result_guard BEFORE INSERT OR UPDATE OR DELETE ON client_external_results FOR EACH ROW EXECUTE FUNCTION guard_external_result();
    CREATE FUNCTION guard_external_result_correction() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE r client_external_results%ROWTYPE; a client_test_assignments%ROWTYPE; prior client_external_result_corrections%ROWTYPE;
    BEGIN
      IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'External correction history immutable' USING ERRCODE='23514'; END IF;
      SELECT * INTO r FROM client_external_results WHERE id=NEW.record_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'External record unavailable' USING ERRCODE='23514'; END IF;
      SELECT * INTO a FROM client_test_assignments WHERE id=r.assignment_id FOR UPDATE;
      IF NOT EXISTS(SELECT 1 FROM client_cards c JOIN client_memberships m ON m.card_id=c.id
        JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=c.id
        WHERE c.id=a.card_id AND m.id=r.membership_id AND c.owner_psychologist_id=a.owner_psychologist_id
          AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL
          AND ((NEW.actor_role='PSYCHOLOGIST' AND NEW.actor_psychologist_id=c.owner_psychologist_id) OR
            (NEW.actor_role='CLIENT' AND r.author_role='CLIENT' AND NEW.actor_client_id=r.author_client_id AND NEW.actor_client_id=m.client_id)))
      THEN RAISE EXCEPTION 'External correction requires authorized actor' USING ERRCODE='23514'; END IF;
      SELECT * INTO prior FROM client_external_result_corrections WHERE record_id=r.id ORDER BY revision DESC LIMIT 1;
      IF FOUND THEN
        IF NEW.revision<>prior.revision+1 OR NEW.previous_values IS DISTINCT FROM prior.values_snapshot
        THEN RAISE EXCEPTION 'External correction revision conflict' USING ERRCODE='23514'; END IF;
      ELSIF NEW.revision<>2 OR NEW.previous_values IS DISTINCT FROM r.values_snapshot THEN
        RAISE EXCEPTION 'External correction revision conflict' USING ERRCODE='23514'; END IF;
      NEW.entered_at:=clock_timestamp();RETURN NEW;
    END;
    $$;
    CREATE TRIGGER external_correction_guard BEFORE INSERT OR UPDATE OR DELETE ON client_external_result_corrections FOR EACH ROW EXECUTE FUNCTION guard_external_result_correction();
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
      IF NEW.external_method_version_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM external_method_versions v JOIN external_methods m ON m.id=v.method_id WHERE v.id=NEW.external_method_version_id AND m.owner_psychologist_id=NEW.owner_psychologist_id) THEN RAISE EXCEPTION 'External method requires owner' USING ERRCODE='23514'; END IF;
      IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=NEW.time_zone) THEN
        RAISE EXCEPTION 'Unknown assignment calendar time zone' USING ERRCODE='23514';
      END IF;
      RETURN NEW;
    END;
    $$;
  `)
}
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}

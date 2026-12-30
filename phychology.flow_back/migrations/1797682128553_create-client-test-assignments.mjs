export const up=pgm=>{
  pgm.sql(`
    CREATE TABLE client_test_assignments (
      id uuid PRIMARY KEY,
      card_id uuid NOT NULL REFERENCES client_memberships(card_id),
      owner_psychologist_id uuid NOT NULL REFERENCES users(id),
      client_request_id uuid NOT NULL,
      protocol_version_id uuid NOT NULL,
      stage_id uuid NOT NULL,
      kind text NOT NULL CHECK(kind IN('BUILT_IN','EXTERNAL')),
      test_version_id uuid REFERENCES test_template_versions(id),
      result_visibility text CHECK(result_visibility IN('FULL','AFTER_REVIEW')),
      external_title text,
      external_url text,
      external_source_note text,
      first_date date NOT NULL CHECK(first_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
      time_zone text NOT NULL CHECK(char_length(time_zone) BETWEEN 1 AND 128),
      early_opening_days integer NOT NULL CHECK(early_opening_days BETWEEN 0 AND 30),
      opens_on date GENERATED ALWAYS AS (first_date-early_opening_days) STORED,
      created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      UNIQUE(card_id,client_request_id),
      FOREIGN KEY(protocol_version_id,stage_id) REFERENCES protocol_stages(version_id,id),
      CHECK(opens_on>=DATE '0001-01-01'),
      CHECK(
        (kind='BUILT_IN' AND test_version_id IS NOT NULL AND result_visibility IS NOT NULL
          AND external_title IS NULL AND external_url IS NULL AND external_source_note IS NULL)
        OR
        (kind='EXTERNAL' AND test_version_id IS NULL AND result_visibility IS NULL
          AND external_title IS NOT NULL AND char_length(external_title) BETWEEN 1 AND 200 AND external_title ~ '[^[:space:]]'
          AND external_url IS NOT NULL AND char_length(external_url) BETWEEN 1 AND 2048 AND external_url LIKE 'https://%'
          AND external_source_note IS NOT NULL AND char_length(external_source_note)<=500)
      )
    );
    CREATE INDEX client_test_assignments_card_order ON client_test_assignments(card_id,created_at DESC,id DESC);
    CREATE FUNCTION guard_client_test_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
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
      ) THEN RAISE EXCEPTION 'Assignment requires accessible published test version' USING ERRCODE='23514'; END IF;
      IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=NEW.time_zone) THEN
        RAISE EXCEPTION 'Unknown assignment calendar time zone' USING ERRCODE='23514';
      END IF;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER client_test_assignment_guard BEFORE INSERT OR UPDATE OR DELETE ON client_test_assignments
      FOR EACH ROW EXECUTE FUNCTION guard_client_test_assignment();
  `)
}
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}
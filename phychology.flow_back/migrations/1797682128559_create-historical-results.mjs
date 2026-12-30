export const up=pgm=>{
  pgm.sql(`
    CREATE TABLE client_historical_results (
      id uuid PRIMARY KEY,
      card_id uuid NOT NULL REFERENCES client_memberships(card_id),
      owner_psychologist_id uuid NOT NULL REFERENCES users(id),
      client_request_id uuid NOT NULL,
      protocol_version_id uuid NOT NULL,
      stage_id uuid NOT NULL,
      test_version_id uuid NOT NULL REFERENCES test_template_versions(id),
      actual_date date NOT NULL CHECK(actual_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
      time_zone text NOT NULL CHECK(char_length(time_zone) BETWEEN 1 AND 128),
      visibility text NOT NULL CHECK(visibility IN('OWNER_ONLY','CLIENT_VISIBLE')),
      snapshot jsonb NOT NULL CHECK(snapshot @> '{"schemaVersion":1}'::jsonb AND snapshot ? 'scales'
        AND jsonb_typeof(snapshot->'scales')='array'
        AND jsonb_array_length(snapshot->'scales') BETWEEN 1 AND 10 AND octet_length(snapshot::text)<=8192),
      entered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      UNIQUE(card_id,client_request_id),
      FOREIGN KEY(protocol_version_id,stage_id) REFERENCES protocol_stages(version_id,id)
    );
    CREATE INDEX client_historical_results_card_order ON client_historical_results(card_id,actual_date DESC,entered_at DESC,id DESC);
    CREATE TABLE client_historical_result_releases (
      record_id uuid PRIMARY KEY REFERENCES client_historical_results(id),
      owner_psychologist_id uuid NOT NULL REFERENCES users(id),
      released_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    CREATE FUNCTION guard_historical_result() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Historical result immutable' USING ERRCODE='23514'; END IF;
      IF NOT EXISTS(
        SELECT 1 FROM client_cards c JOIN client_memberships m ON m.card_id=c.id
        JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=c.id
        WHERE c.id=NEW.card_id AND c.owner_psychologist_id=NEW.owner_psychologist_id
          AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL
      ) THEN RAISE EXCEPTION 'Historical result requires owned linked card' USING ERRCODE='23514'; END IF;
      IF NOT EXISTS(SELECT 1 FROM protocol_versions v JOIN protocol_templates p ON p.id=v.template_id
        WHERE v.id=NEW.protocol_version_id AND v.published_at IS NOT NULL
        AND (p.scope='GLOBAL' OR (p.scope='PERSONAL' AND p.owner_psychologist_id=NEW.owner_psychologist_id)))
      THEN RAISE EXCEPTION 'Historical result requires accessible protocol version' USING ERRCODE='23514'; END IF;
      IF NOT EXISTS(SELECT 1 FROM test_template_versions v JOIN test_templates t ON t.id=v.template_id
        WHERE v.id=NEW.test_version_id AND v.kind='SCORED'
        AND (t.scope='GLOBAL' OR (t.scope='PERSONAL' AND t.owner_psychologist_id=NEW.owner_psychologist_id)))
      THEN RAISE EXCEPTION 'Historical result requires accessible scored version' USING ERRCODE='23514'; END IF;
      IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=NEW.time_zone) THEN
        RAISE EXCEPTION 'Unknown history calendar zone' USING ERRCODE='23514'; END IF;
      IF NEW.actual_date>(clock_timestamp() AT TIME ZONE NEW.time_zone)::date THEN
        RAISE EXCEPTION 'Historical result date is future' USING ERRCODE='23514'; END IF;
      NEW.entered_at:=clock_timestamp();RETURN NEW;
    END;
    $$;
    CREATE TRIGGER historical_result_guard BEFORE INSERT OR UPDATE OR DELETE ON client_historical_results
      FOR EACH ROW EXECUTE FUNCTION guard_historical_result();
    CREATE FUNCTION guard_historical_result_release() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Historical release immutable' USING ERRCODE='23514'; END IF;
      IF NOT EXISTS(SELECT 1 FROM client_historical_results r JOIN client_cards c ON c.id=r.card_id
        WHERE r.id=NEW.record_id AND r.owner_psychologist_id=NEW.owner_psychologist_id
          AND c.owner_psychologist_id=r.owner_psychologist_id AND r.visibility='OWNER_ONLY')
      THEN RAISE EXCEPTION 'Historical release requires owned hidden record' USING ERRCODE='23514'; END IF;
      NEW.released_at:=clock_timestamp();RETURN NEW;
    END;
    $$;
    CREATE TRIGGER historical_result_release_guard BEFORE INSERT OR UPDATE OR DELETE ON client_historical_result_releases
      FOR EACH ROW EXECUTE FUNCTION guard_historical_result_release();
  `)
}
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}
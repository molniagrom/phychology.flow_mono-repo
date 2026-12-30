export const up=pgm=>{
  pgm.sql(`

    ALTER TABLE test_template_drafts DROP CONSTRAINT test_template_drafts_kind_check,
      ADD COLUMN scoring_plan jsonb,
      ADD CONSTRAINT test_template_draft_scoring_shape CHECK (
        (kind='UNSCORED' AND scoring_plan IS NULL) OR
        (kind='SCORED' AND scoring_plan IS NOT NULL AND jsonb_typeof(scoring_plan)='object'
          AND scoring_plan @> '{"schemaVersion":1}'::jsonb AND NOT scoring_plan ? 'templateVersionId'
          AND octet_length(scoring_plan::text)<=262144)
      );
    ALTER TABLE test_template_versions DROP CONSTRAINT test_template_versions_kind_check,
      ADD COLUMN scoring_plan jsonb,
      ADD CONSTRAINT test_template_version_scoring_shape CHECK (
        (kind='UNSCORED' AND scoring_plan IS NULL) OR
        (kind='SCORED' AND scoring_plan IS NOT NULL AND jsonb_typeof(scoring_plan)='object'
          AND scoring_plan @> '{"schemaVersion":1}'::jsonb
          AND scoring_plan @> jsonb_build_object('templateVersionId',id::text)
          AND octet_length(scoring_plan::text)<=262144)
      );
    CREATE OR REPLACE FUNCTION guard_test_template_draft_revision() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.template_id IS DISTINCT FROM OLD.template_id
        OR NEW.base_version_id IS DISTINCT FROM OLD.base_version_id
        OR NEW.revision <> OLD.revision+1 THEN
        RAISE EXCEPTION 'A draft update must advance its revision and preserve its identity' USING ERRCODE='23514';
      END IF;
      NEW.updated_at := clock_timestamp();
      RETURN NEW;
    END;
    $$;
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
        WHERE v.id=NEW.test_version_id AND v.kind='UNSCORED' AND (t.scope='GLOBAL' OR
          (t.scope='PERSONAL' AND t.owner_psychologist_id=NEW.owner_psychologist_id))
      ) THEN RAISE EXCEPTION 'Assignment requires accessible published test version' USING ERRCODE='23514'; END IF;
      IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=NEW.time_zone) THEN
        RAISE EXCEPTION 'Unknown assignment calendar time zone' USING ERRCODE='23514';
      END IF;
      RETURN NEW;
    END;
    $$;
  `)
}
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}

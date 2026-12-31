export const up=pgm=>pgm.sql(`
  ALTER TABLE client_cards ADD COLUMN stage_revision integer NOT NULL DEFAULT 1 CHECK(stage_revision>0);
  CREATE TABLE client_card_stage_transitions (
    id uuid PRIMARY KEY, card_id uuid NOT NULL REFERENCES client_cards(id),
    owner_psychologist_id uuid NOT NULL REFERENCES users(id), client_request_id uuid NOT NULL,
    protocol_version_id uuid NOT NULL, from_stage_id uuid NOT NULL, to_stage_id uuid NOT NULL,
    from_revision integer NOT NULL CHECK(from_revision>0), to_revision integer NOT NULL CHECK(to_revision=from_revision+1),
    changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(card_id,client_request_id), UNIQUE(card_id,to_revision),
    FOREIGN KEY(protocol_version_id,from_stage_id) REFERENCES protocol_stages(version_id,id),
    FOREIGN KEY(protocol_version_id,to_stage_id) REFERENCES protocol_stages(version_id,id),
    CHECK(from_stage_id<>to_stage_id)
  );
  CREATE OR REPLACE FUNCTION guard_client_card() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_OP='UPDATE' THEN
      IF NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
      IF NEW.id IS DISTINCT FROM OLD.id OR NEW.owner_psychologist_id IS DISTINCT FROM OLD.owner_psychologist_id
       OR NEW.number IS DISTINCT FROM OLD.number OR NEW.client_create_request_id IS DISTINCT FROM OLD.client_create_request_id
       OR NEW.protocol_version_id IS DISTINCT FROM OLD.protocol_version_id OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.stage_revision<>OLD.stage_revision+1 OR NEW.stage_id=OLD.stage_id
       OR NOT EXISTS(SELECT 1 FROM client_card_stage_transitions e WHERE e.card_id=OLD.id AND e.owner_psychologist_id=OLD.owner_psychologist_id
         AND e.protocol_version_id=OLD.protocol_version_id AND e.from_stage_id=OLD.stage_id AND e.to_stage_id=NEW.stage_id
         AND e.from_revision=OLD.stage_revision AND e.to_revision=NEW.stage_revision)
      THEN RAISE EXCEPTION 'Card identity or stage revision is protected' USING ERRCODE='23514'; END IF;
      RETURN NEW;
    END IF;
    IF NEW.stage_revision<>1 OR NOT EXISTS(
      SELECT 1 FROM protocol_versions v JOIN protocol_templates t ON t.id=v.template_id
      WHERE v.id=NEW.protocol_version_id AND v.published_at IS NOT NULL
        AND (t.scope='GLOBAL' OR (t.scope='PERSONAL' AND t.owner_psychologist_id=NEW.owner_psychologist_id))
    ) THEN RAISE EXCEPTION 'Card requires accessible published protocol' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END;
  $$;
  CREATE FUNCTION guard_card_stage_transition() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Stage transition history is immutable' USING ERRCODE='23514'; END IF;
    IF NOT EXISTS(SELECT 1 FROM client_cards c JOIN client_memberships m ON m.card_id=c.id
      JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=c.id
      WHERE c.id=NEW.card_id AND c.owner_psychologist_id=NEW.owner_psychologist_id AND c.protocol_version_id=NEW.protocol_version_id
        AND c.stage_id=NEW.from_stage_id AND c.stage_revision=NEW.from_revision AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL
      FOR UPDATE OF c)
    THEN RAISE EXCEPTION 'Stage transition conflict' USING ERRCODE='23514'; END IF;
    NEW.changed_at:=clock_timestamp(); RETURN NEW;
  END;
  $$;
  CREATE TRIGGER card_stage_transition_guard BEFORE INSERT OR UPDATE OR DELETE ON client_card_stage_transitions
    FOR EACH ROW EXECUTE FUNCTION guard_card_stage_transition();
  CREATE FUNCTION apply_card_stage_transition() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    UPDATE client_cards SET stage_id=NEW.to_stage_id,stage_revision=NEW.to_revision
      WHERE id=NEW.card_id AND stage_revision=NEW.from_revision;
    IF NOT FOUND THEN RAISE EXCEPTION 'Stage transition conflict' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END;
  $$;
  CREATE TRIGGER card_stage_transition_apply AFTER INSERT ON client_card_stage_transitions FOR EACH ROW EXECUTE FUNCTION apply_card_stage_transition();
  CREATE TABLE client_test_attempt_completion_context (
    attempt_id uuid PRIMARY KEY REFERENCES client_test_attempts(id),
    card_id uuid NOT NULL REFERENCES client_cards(id), protocol_version_id uuid NOT NULL, stage_id uuid NOT NULL,
    stage_revision integer NOT NULL CHECK(stage_revision>0),
    FOREIGN KEY(protocol_version_id,stage_id) REFERENCES protocol_stages(version_id,id)
  );
  CREATE FUNCTION guard_attempt_completion_context() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_OP<>'INSERT' OR pg_trigger_depth()<2 THEN RAISE EXCEPTION 'Attempt completion context is immutable' USING ERRCODE='23514'; END IF;
    IF NOT EXISTS(SELECT 1 FROM client_test_attempts t JOIN client_test_assignments a ON a.id=t.assignment_id
      JOIN client_cards c ON c.id=a.card_id WHERE t.id=NEW.attempt_id AND t.status='SUBMITTED'
       AND c.id=NEW.card_id AND c.protocol_version_id=NEW.protocol_version_id AND c.stage_id=NEW.stage_id AND c.stage_revision=NEW.stage_revision)
      THEN RAISE EXCEPTION 'Invalid attempt completion context' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END;
  $$;
  CREATE TRIGGER attempt_completion_context_guard BEFORE INSERT OR UPDATE OR DELETE ON client_test_attempt_completion_context
    FOR EACH ROW EXECUTE FUNCTION guard_attempt_completion_context();
  CREATE FUNCTION capture_attempt_completion_context() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF OLD.status='DRAFT' AND NEW.status='SUBMITTED' THEN
      INSERT INTO client_test_attempt_completion_context(attempt_id,card_id,protocol_version_id,stage_id,stage_revision)
      SELECT NEW.id,c.id,c.protocol_version_id,c.stage_id,c.stage_revision FROM client_test_assignments a
        JOIN client_cards c ON c.id=a.card_id WHERE a.id=NEW.assignment_id FOR SHARE OF c;
      IF NOT FOUND THEN RAISE EXCEPTION 'Attempt completion context unavailable' USING ERRCODE='23514'; END IF;
    END IF;
    RETURN NEW;
  END;
  $$;
  CREATE TRIGGER attempt_completion_context_capture AFTER UPDATE OF status ON client_test_attempts FOR EACH ROW EXECUTE FUNCTION capture_attempt_completion_context();
`)
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}

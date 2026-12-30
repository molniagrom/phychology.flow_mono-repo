export const up=pgm=>pgm.sql(`
  CREATE TABLE client_history_import_batches (
    id uuid PRIMARY KEY,
    card_id uuid NOT NULL REFERENCES client_memberships(card_id),
    owner_psychologist_id uuid NOT NULL REFERENCES users(id),
    batch_request_id uuid NOT NULL,
    request_digest text NOT NULL CHECK(request_digest ~ '^[0-9a-f]{64}$'),
    inserted_count integer NOT NULL CHECK(inserted_count BETWEEN 1 AND 50),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(card_id,batch_request_id)
  );
  CREATE TABLE client_history_import_items (
    batch_id uuid NOT NULL REFERENCES client_history_import_batches(id),
    row_number integer NOT NULL CHECK(row_number BETWEEN 2 AND 51),
    historical_record_id uuid UNIQUE REFERENCES client_historical_results(id),
    external_historical_record_id uuid UNIQUE REFERENCES client_external_historical_results(id),
    PRIMARY KEY(batch_id,row_number),
    CHECK((historical_record_id IS NOT NULL) <> (external_historical_record_id IS NOT NULL))
  );
  CREATE FUNCTION guard_history_import_batch() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Import batch immutable' USING ERRCODE='23514'; END IF;
    IF NOT EXISTS(SELECT 1 FROM client_cards c JOIN client_memberships m ON m.card_id=c.id
      JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=c.id
      WHERE c.id=NEW.card_id AND c.owner_psychologist_id=NEW.owner_psychologist_id
      AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL)
    THEN RAISE EXCEPTION 'Import batch requires owned linked card' USING ERRCODE='23514'; END IF;
    NEW.created_at:=clock_timestamp();RETURN NEW;
  END;
  $$;
  CREATE TRIGGER history_import_batch_guard BEFORE INSERT OR UPDATE OR DELETE ON client_history_import_batches
    FOR EACH ROW EXECUTE FUNCTION guard_history_import_batch();

  CREATE FUNCTION guard_history_import_item() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE b client_history_import_batches%ROWTYPE;
  BEGIN
    IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Import item immutable' USING ERRCODE='23514'; END IF;
    SELECT * INTO b FROM client_history_import_batches WHERE id=NEW.batch_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Import item requires batch' USING ERRCODE='23514'; END IF;
    IF NEW.historical_record_id IS NOT NULL THEN
      IF NOT EXISTS(SELECT 1 FROM client_historical_results r WHERE r.id=NEW.historical_record_id
        AND r.card_id=b.card_id AND r.owner_psychologist_id=b.owner_psychologist_id)
      THEN RAISE EXCEPTION 'Import item scope mismatch' USING ERRCODE='23514'; END IF;
    ELSE
      IF NOT EXISTS(SELECT 1 FROM client_external_historical_results r WHERE r.id=NEW.external_historical_record_id
        AND r.card_id=b.card_id AND r.owner_psychologist_id=b.owner_psychologist_id)
      THEN RAISE EXCEPTION 'Import item scope mismatch' USING ERRCODE='23514'; END IF;
    END IF;
    RETURN NEW;
  END;
  $$;
  CREATE TRIGGER history_import_item_guard BEFORE INSERT OR UPDATE OR DELETE ON client_history_import_items
    FOR EACH ROW EXECUTE FUNCTION guard_history_import_item();

  CREATE FUNCTION guard_history_import_count() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE target uuid; expected integer; actual integer;
  BEGIN
    IF TG_TABLE_NAME='client_history_import_batches' THEN target:=NEW.id;
    ELSE target:=NEW.batch_id; END IF;
    SELECT inserted_count INTO expected FROM client_history_import_batches WHERE id=target;
    SELECT count(*) INTO actual FROM client_history_import_items WHERE batch_id=target;
    IF expected IS NULL OR actual<>expected THEN RAISE EXCEPTION 'Import batch incomplete' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END;
  $$;
  CREATE CONSTRAINT TRIGGER history_import_batch_count AFTER INSERT ON client_history_import_batches
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION guard_history_import_count();
  CREATE CONSTRAINT TRIGGER history_import_item_count AFTER INSERT ON client_history_import_items
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION guard_history_import_count();
`)
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}

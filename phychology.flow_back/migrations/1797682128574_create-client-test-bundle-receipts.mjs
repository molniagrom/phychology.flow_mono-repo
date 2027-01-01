export const up=pgm=>pgm.sql(`
  CREATE TABLE client_test_bundle_receipts(
    id uuid PRIMARY KEY,
    owner_psychologist_id uuid NOT NULL REFERENCES users(id),
    card_id uuid NOT NULL REFERENCES client_cards(id),
    client_request_id uuid NOT NULL,
    stage_revision integer NOT NULL CHECK(stage_revision>0),
    request_digest text NOT NULL CHECK(request_digest~'^[a-f0-9]{64}$'),
    assignment_ids uuid[] NOT NULL CHECK(cardinality(assignment_ids) BETWEEN 1 AND 20 AND array_position(assignment_ids,NULL) IS NULL),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(owner_psychologist_id,card_id,client_request_id)
  );
  CREATE FUNCTION guard_client_test_bundle_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE c client_cards%ROWTYPE;
  BEGIN
    IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Bundle receipt immutable' USING ERRCODE='23514'; END IF;
    SELECT * INTO c FROM client_cards WHERE id=NEW.card_id AND owner_psychologist_id=NEW.owner_psychologist_id FOR UPDATE;
    IF NOT FOUND OR c.stage_revision<>NEW.stage_revision OR
      (SELECT count(DISTINCT id) FROM unnest(NEW.assignment_ids) AS item(id))<>cardinality(NEW.assignment_ids) OR
      (SELECT count(*) FROM client_test_assignments a WHERE a.id=ANY(NEW.assignment_ids) AND a.card_id=c.id
        AND a.owner_psychologist_id=c.owner_psychologist_id AND a.protocol_version_id=c.protocol_version_id AND a.stage_id=c.stage_id
        AND a.schedule_mode='single')<>cardinality(NEW.assignment_ids) OR
      EXISTS(SELECT 1 FROM client_test_bundle_receipts r WHERE r.assignment_ids && NEW.assignment_ids)
      THEN RAISE EXCEPTION 'Bundle receipt mismatch' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END; $$;
  CREATE TRIGGER client_test_bundle_receipt_guard BEFORE INSERT OR UPDATE OR DELETE ON client_test_bundle_receipts
    FOR EACH ROW EXECUTE FUNCTION guard_client_test_bundle_receipt();
`)
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}

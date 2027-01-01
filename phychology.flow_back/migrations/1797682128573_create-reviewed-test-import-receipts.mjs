export const up=pgm=>pgm.sql(`
  CREATE TABLE test_template_import_receipts(
    id uuid PRIMARY KEY, actor_role text NOT NULL CHECK(actor_role IN('ADMIN','PSYCHOLOGIST')),
    admin_id uuid REFERENCES admin_accounts(id), owner_psychologist_id uuid REFERENCES users(id),
    client_request_id uuid NOT NULL, request_digest text NOT NULL CHECK(request_digest~'^[a-f0-9]{64}$'),
    template_id uuid NOT NULL UNIQUE REFERENCES test_templates(id), created_revision integer NOT NULL CHECK(created_revision>0),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK((actor_role='ADMIN' AND admin_id IS NOT NULL AND owner_psychologist_id IS NULL) OR
      (actor_role='PSYCHOLOGIST' AND admin_id IS NULL AND owner_psychologist_id IS NOT NULL))
  );
  CREATE UNIQUE INDEX test_template_import_admin_request ON test_template_import_receipts(admin_id,client_request_id) WHERE actor_role='ADMIN';
  CREATE UNIQUE INDEX test_template_import_psych_request ON test_template_import_receipts(owner_psychologist_id,client_request_id) WHERE actor_role='PSYCHOLOGIST';
  CREATE FUNCTION guard_test_template_import_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Import receipt history is immutable' USING ERRCODE='23514'; END IF;
    IF NOT EXISTS(SELECT 1 FROM test_templates t JOIN test_template_drafts d ON d.template_id=t.id
      WHERE t.id=NEW.template_id AND t.copy_allowed=false AND t.source_version_id IS NULL AND d.base_version_id IS NULL
        AND d.kind='UNSCORED' AND d.scoring_plan IS NULL AND d.revision=NEW.created_revision
        AND ((NEW.actor_role='ADMIN' AND t.scope='GLOBAL' AND t.created_by_admin_id=NEW.admin_id) OR
          (NEW.actor_role='PSYCHOLOGIST' AND t.scope='PERSONAL' AND t.owner_psychologist_id=NEW.owner_psychologist_id)))
      THEN RAISE EXCEPTION 'Import receipt requires exact new draft' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END; $$;
  CREATE TRIGGER test_template_import_receipt_guard BEFORE INSERT OR UPDATE OR DELETE ON test_template_import_receipts
    FOR EACH ROW EXECUTE FUNCTION guard_test_template_import_receipt();
`)
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}

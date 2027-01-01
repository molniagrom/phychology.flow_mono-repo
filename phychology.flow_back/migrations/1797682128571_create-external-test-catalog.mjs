export const up=pgm=>pgm.sql(`
  CREATE TABLE external_catalog_tests(
    id uuid PRIMARY KEY, created_by_admin_id uuid NOT NULL REFERENCES admin_accounts(id),
    status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN('DRAFT','ACTIVE','ARCHIVED')),
    revision integer NOT NULL DEFAULT 1 CHECK(revision>0),current_version_id uuid, active_url text UNIQUE,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK((status='DRAFT' AND current_version_id IS NULL AND active_url IS NULL) OR
      (status='ACTIVE' AND current_version_id IS NOT NULL AND active_url IS NOT NULL) OR
      (status='ARCHIVED' AND current_version_id IS NOT NULL AND active_url IS NULL))
  );
  CREATE TABLE external_catalog_test_versions(
    id uuid PRIMARY KEY, test_id uuid NOT NULL REFERENCES external_catalog_tests(id),version_number integer NOT NULL CHECK(version_number>0),
    title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 200),url text NOT NULL CHECK(char_length(url) BETWEEN 1 AND 2048 AND url LIKE 'https://%'),
    source_note text NOT NULL CHECK(char_length(source_note)<=500),cover_key text NOT NULL DEFAULT 'DEFAULT' CHECK(cover_key='DEFAULT'),
    published_at timestamptz NOT NULL DEFAULT clock_timestamp(),published_by_admin_id uuid NOT NULL REFERENCES admin_accounts(id),
    UNIQUE(test_id,id),UNIQUE(test_id,version_number)
  );
  ALTER TABLE external_catalog_tests ADD FOREIGN KEY(id,current_version_id) REFERENCES external_catalog_test_versions(test_id,id);
  CREATE TABLE external_catalog_test_drafts(
    test_id uuid PRIMARY KEY REFERENCES external_catalog_tests(id),base_version_id uuid,revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
    title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 200),url text NOT NULL CHECK(char_length(url) BETWEEN 1 AND 2048 AND url LIKE 'https://%'),
    source_note text NOT NULL CHECK(char_length(source_note)<=500),cover_key text NOT NULL DEFAULT 'DEFAULT' CHECK(cover_key='DEFAULT'),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(test_id,base_version_id) REFERENCES external_catalog_test_versions(test_id,id)
  );
  CREATE TABLE external_catalog_blocked_urls(
    id uuid PRIMARY KEY,url text NOT NULL CHECK(char_length(url) BETWEEN 1 AND 2048 AND url LIKE 'https://%'),
    reason text NOT NULL CHECK(char_length(reason) BETWEEN 1 AND 200),revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
    blocked_at timestamptz NOT NULL DEFAULT clock_timestamp(),blocked_by_admin_id uuid NOT NULL REFERENCES admin_accounts(id),
    released_at timestamptz,released_by_admin_id uuid REFERENCES admin_accounts(id),
    CHECK((released_at IS NULL)=(released_by_admin_id IS NULL))
  );
  CREATE UNIQUE INDEX external_catalog_active_block_idx ON external_catalog_blocked_urls(url) WHERE released_at IS NULL;
  CREATE TABLE external_catalog_mutation_receipts(
    admin_id uuid NOT NULL REFERENCES admin_accounts(id),request_id uuid NOT NULL,digest text NOT NULL CHECK(digest~'^[a-f0-9]{64}$'),
    response jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(admin_id,request_id)
  );
  CREATE TABLE psychologist_saved_tests(
    id uuid PRIMARY KEY,owner_psychologist_id uuid NOT NULL REFERENCES users(id),kind text NOT NULL CHECK(kind IN('BUILT_IN','EXTERNAL')),
    template_id uuid REFERENCES test_templates(id),external_test_id uuid REFERENCES external_catalog_tests(id),saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    CHECK((kind='BUILT_IN' AND template_id IS NOT NULL AND external_test_id IS NULL) OR (kind='EXTERNAL' AND template_id IS NULL AND external_test_id IS NOT NULL))
  );
  CREATE UNIQUE INDEX psychologist_saved_builtin_idx ON psychologist_saved_tests(owner_psychologist_id,template_id) WHERE kind='BUILT_IN';
  CREATE UNIQUE INDEX psychologist_saved_external_idx ON psychologist_saved_tests(owner_psychologist_id,external_test_id) WHERE kind='EXTERNAL';
  CREATE FUNCTION lock_external_catalog_url(p_url text) RETURNS void LANGUAGE sql AS $$
    SELECT pg_advisory_xact_lock(hashtextextended('external-catalog-url-v1:'||p_url,0));
  $$;
  CREATE FUNCTION guard_external_catalog_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN RAISE EXCEPTION 'External catalog history is immutable' USING ERRCODE='23514'; END; $$;
  CREATE TRIGGER external_catalog_version_immutable BEFORE UPDATE OR DELETE ON external_catalog_test_versions FOR EACH ROW EXECUTE FUNCTION guard_external_catalog_immutable();
  CREATE TRIGGER external_catalog_receipt_immutable BEFORE UPDATE OR DELETE ON external_catalog_mutation_receipts FOR EACH ROW EXECUTE FUNCTION guard_external_catalog_immutable();
  CREATE FUNCTION guard_external_catalog_card() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_OP='DELETE' OR NEW.id<>OLD.id OR NEW.created_by_admin_id<>OLD.created_by_admin_id OR NEW.created_at<>OLD.created_at OR NEW.revision<>OLD.revision+1
      THEN RAISE EXCEPTION 'External catalog card identity protected' USING ERRCODE='23514'; END IF;
    IF NEW.status='ACTIVE' AND NOT EXISTS(SELECT 1 FROM external_catalog_test_versions v WHERE v.id=NEW.current_version_id AND v.test_id=NEW.id AND v.url=NEW.active_url)
      THEN RAISE EXCEPTION 'External catalog active snapshot mismatch' USING ERRCODE='23514'; END IF;
    IF NEW.status='ACTIVE' THEN
      PERFORM lock_external_catalog_url(NEW.active_url);
      IF EXISTS(SELECT 1 FROM external_catalog_blocked_urls b WHERE b.url=NEW.active_url AND b.released_at IS NULL)
      THEN RAISE EXCEPTION 'External URL blocked' USING ERRCODE='23514'; END IF;
    END IF;
    NEW.updated_at:=clock_timestamp(); RETURN NEW;
  END; $$;
  CREATE TRIGGER external_catalog_card_guard BEFORE UPDATE OR DELETE ON external_catalog_tests FOR EACH ROW EXECUTE FUNCTION guard_external_catalog_card();
  CREATE FUNCTION guard_external_catalog_block() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_OP='DELETE' THEN RAISE EXCEPTION 'External URL block history protected' USING ERRCODE='23514'; END IF;
    PERFORM lock_external_catalog_url(NEW.url);
    IF TG_OP='INSERT' THEN
      IF NEW.revision<>1 OR NEW.released_at IS NOT NULL THEN RAISE EXCEPTION 'Invalid URL block' USING ERRCODE='23514'; END IF;
    ELSIF OLD.released_at IS NOT NULL OR NEW.released_at IS NULL OR NEW.revision<>OLD.revision+1 OR NEW.id<>OLD.id OR NEW.url<>OLD.url OR NEW.reason<>OLD.reason
      OR NEW.blocked_at<>OLD.blocked_at OR NEW.blocked_by_admin_id<>OLD.blocked_by_admin_id
      THEN RAISE EXCEPTION 'External URL block history protected' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END; $$;
  CREATE TRIGGER external_catalog_block_guard BEFORE INSERT OR UPDATE OR DELETE ON external_catalog_blocked_urls FOR EACH ROW EXECUTE FUNCTION guard_external_catalog_block();
  ALTER TABLE client_test_assignments ADD COLUMN external_catalog_version_id uuid REFERENCES external_catalog_test_versions(id),
    ADD CHECK(external_catalog_version_id IS NULL OR (kind='EXTERNAL' AND schedule_mode='single'));
  CREATE FUNCTION guard_external_catalog_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.kind<>'EXTERNAL' THEN RETURN NEW; END IF;
    PERFORM c.id FROM client_cards c WHERE c.id=NEW.card_id FOR UPDATE;
    IF NEW.external_catalog_version_id IS NOT NULL THEN
      PERFORM t.id FROM external_catalog_tests t JOIN external_catalog_test_versions v ON v.id=NEW.external_catalog_version_id AND v.test_id=t.id
      WHERE t.status='ACTIVE' AND t.current_version_id=v.id AND v.url=NEW.external_url AND v.title=NEW.external_title AND v.source_note=NEW.external_source_note FOR UPDATE OF t;
      IF NOT FOUND THEN RAISE EXCEPTION 'External catalog version unavailable' USING ERRCODE='23514'; END IF;
    END IF;
    PERFORM lock_external_catalog_url(NEW.external_url);
    IF EXISTS(SELECT 1 FROM external_catalog_blocked_urls b WHERE b.url=NEW.external_url AND b.released_at IS NULL)
      THEN RAISE EXCEPTION 'External URL blocked' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END; $$;
  CREATE TRIGGER external_catalog_assignment_guard BEFORE INSERT ON client_test_assignments FOR EACH ROW EXECUTE FUNCTION guard_external_catalog_assignment();
  CREATE FUNCTION guard_external_reference_url() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    PERFORM lock_external_catalog_url(NEW.url);
    IF EXISTS(SELECT 1 FROM external_catalog_blocked_urls b WHERE b.url=NEW.url AND b.released_at IS NULL)
    THEN RAISE EXCEPTION 'External URL blocked' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END; $$;
  CREATE TRIGGER external_reference_url_guard BEFORE INSERT ON external_test_links FOR EACH ROW EXECUTE FUNCTION guard_external_reference_url();
`)
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}

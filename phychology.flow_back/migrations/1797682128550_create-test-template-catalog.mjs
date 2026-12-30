export const up = (pgm) => {
  pgm.sql(`
    CREATE TABLE test_templates (
      id uuid PRIMARY KEY,
      scope text NOT NULL CHECK (scope IN ('GLOBAL','PERSONAL')),
      created_by_admin_id uuid REFERENCES admin_accounts(id),
      owner_psychologist_id uuid REFERENCES users(id),
      copy_allowed boolean NOT NULL DEFAULT false,
      source_version_id uuid,
      created_at timestamptz NOT NULL DEFAULT now(),
      CHECK ((scope='GLOBAL' AND created_by_admin_id IS NOT NULL AND owner_psychologist_id IS NULL AND source_version_id IS NULL)
        OR (scope='PERSONAL' AND created_by_admin_id IS NULL AND owner_psychologist_id IS NOT NULL AND NOT copy_allowed))
    );
    CREATE INDEX test_templates_personal_owner_idx ON test_templates(owner_psychologist_id) WHERE scope='PERSONAL';

    CREATE TABLE test_template_versions (
      id uuid PRIMARY KEY,
      template_id uuid NOT NULL REFERENCES test_templates(id),
      version_number integer NOT NULL CHECK (version_number > 0),
      kind text NOT NULL DEFAULT 'UNSCORED' CHECK (kind='UNSCORED'),
      title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200 AND title ~ '[^[:space:]]'),
      author text NOT NULL DEFAULT '' CHECK (char_length(author) <= 200),
      instructions text NOT NULL DEFAULT '' CHECK (char_length(instructions) <= 2000),
      questions jsonb NOT NULL CHECK (CASE WHEN jsonb_typeof(questions)='array'
        THEN jsonb_array_length(questions) BETWEEN 1 AND 60 ELSE false END),
      published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      UNIQUE (template_id,version_number),
      UNIQUE (template_id,id)
    );
    ALTER TABLE test_templates ADD CONSTRAINT test_template_copy_source_fk
      FOREIGN KEY (source_version_id) REFERENCES test_template_versions(id);

    CREATE TABLE test_template_drafts (
      template_id uuid PRIMARY KEY REFERENCES test_templates(id),
      revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
      base_version_id uuid,
      kind text NOT NULL DEFAULT 'UNSCORED' CHECK (kind='UNSCORED'),
      title text NOT NULL DEFAULT '' CHECK (char_length(title) <= 200),
      author text NOT NULL DEFAULT '' CHECK (char_length(author) <= 200),
      instructions text NOT NULL DEFAULT '' CHECK (char_length(instructions) <= 2000),
      questions jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (CASE WHEN jsonb_typeof(questions)='array'
        THEN jsonb_array_length(questions) BETWEEN 0 AND 60 ELSE false END),
      updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      FOREIGN KEY (template_id,base_version_id) REFERENCES test_template_versions(template_id,id)
    );

    CREATE TABLE external_test_links (
      id uuid PRIMARY KEY,
      owner_psychologist_id uuid NOT NULL REFERENCES users(id),
      title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200 AND title ~ '[^[:space:]]'),
      url text NOT NULL CHECK (char_length(url) BETWEEN 1 AND 2048 AND url LIKE 'https://%'),
      source_note text NOT NULL DEFAULT '' CHECK (char_length(source_note) <= 500),
      created_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    CREATE INDEX external_test_links_owner_title_idx ON external_test_links(owner_psychologist_id,title,id);

    CREATE FUNCTION guard_test_template() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP='INSERT' THEN
        IF NEW.source_version_id IS NOT NULL THEN
          PERFORM 1 FROM test_template_versions v JOIN test_templates t ON t.id=v.template_id
            WHERE v.id=NEW.source_version_id AND t.scope='GLOBAL' AND t.copy_allowed
            FOR UPDATE OF t;
          IF NOT FOUND THEN
            RAISE EXCEPTION 'Source is not an allowed shared version' USING ERRCODE='23514';
          END IF;
        END IF;
        RETURN NEW;
      END IF;
      IF NEW.id IS DISTINCT FROM OLD.id OR NEW.scope IS DISTINCT FROM OLD.scope
        OR NEW.created_by_admin_id IS DISTINCT FROM OLD.created_by_admin_id
        OR NEW.owner_psychologist_id IS DISTINCT FROM OLD.owner_psychologist_id
        OR NEW.source_version_id IS DISTINCT FROM OLD.source_version_id
        OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'Test template identity is immutable' USING ERRCODE='23514';
      END IF;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER test_template_guard BEFORE INSERT OR UPDATE ON test_templates
      FOR EACH ROW EXECUTE FUNCTION guard_test_template();

    CREATE FUNCTION guard_test_template_version() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'Published test versions are immutable' USING ERRCODE='23514';
    END;
    $$;
    CREATE TRIGGER test_version_immutable BEFORE UPDATE OR DELETE ON test_template_versions
      FOR EACH ROW EXECUTE FUNCTION guard_test_template_version();

    CREATE FUNCTION guard_test_template_draft_revision() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.template_id IS DISTINCT FROM OLD.template_id
        OR NEW.base_version_id IS DISTINCT FROM OLD.base_version_id OR NEW.kind IS DISTINCT FROM OLD.kind
        OR NEW.revision <> OLD.revision+1 THEN
        RAISE EXCEPTION 'A draft update must advance its revision and preserve its identity' USING ERRCODE='23514';
      END IF;
      NEW.updated_at := clock_timestamp();
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER test_draft_revision_guard BEFORE UPDATE ON test_template_drafts
      FOR EACH ROW EXECUTE FUNCTION guard_test_template_draft_revision();
  `)
}

export const down = () => {
  throw new Error('Destructive rollback requires a separate reviewed plan')
}

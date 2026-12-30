export const up = (pgm) => {
  pgm.sql(`
    CREATE TABLE protocol_templates (
      id uuid PRIMARY KEY,
      scope text NOT NULL CHECK (scope IN ('GLOBAL', 'PERSONAL')),
      created_by_admin_id uuid REFERENCES admin_accounts(id),
      owner_psychologist_id uuid REFERENCES users(id),
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT protocol_template_scope_owner CHECK (
        (scope = 'GLOBAL' AND created_by_admin_id IS NOT NULL AND owner_psychologist_id IS NULL)
        OR
        (scope = 'PERSONAL' AND created_by_admin_id IS NULL AND owner_psychologist_id IS NOT NULL)
      )
    );
    CREATE INDEX protocol_templates_personal_owner_idx
      ON protocol_templates(owner_psychologist_id) WHERE scope = 'PERSONAL';

    CREATE TABLE protocol_versions (
      id uuid PRIMARY KEY,
      template_id uuid NOT NULL REFERENCES protocol_templates(id),
      version_number integer NOT NULL CHECK (version_number > 0),
      title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200 AND title ~ '[^[:space:]]'),
      published_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT protocol_versions_number_key UNIQUE (template_id, version_number)
    );

    CREATE TABLE protocol_stages (
      id uuid PRIMARY KEY,
      version_id uuid NOT NULL REFERENCES protocol_versions(id),
      position integer NOT NULL CHECK (position > 0),
      title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200 AND title ~ '[^[:space:]]'),
      CONSTRAINT protocol_stages_position_key UNIQUE (version_id, position),
      CONSTRAINT protocol_stages_version_id_key UNIQUE (version_id, id)
    );

    CREATE FUNCTION guard_protocol_template_identity() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW IS DISTINCT FROM OLD THEN
        RAISE EXCEPTION 'Protocol template identity is immutable' USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER protocol_template_identity_guard
      BEFORE UPDATE ON protocol_templates
      FOR EACH ROW EXECUTE FUNCTION guard_protocol_template_identity();

    CREATE FUNCTION guard_protocol_version() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE
      stage_count bigint;
      first_position integer;
      last_position integer;
    BEGIN
      IF TG_OP = 'INSERT' THEN
        IF NEW.published_at IS NOT NULL THEN
          RAISE EXCEPTION 'Create the version before publication' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END IF;

      IF OLD.published_at IS NOT NULL THEN
        RAISE EXCEPTION 'Published protocol versions are immutable' USING ERRCODE = '23514';
      END IF;
      IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;

      IF NEW.id IS DISTINCT FROM OLD.id
        OR NEW.template_id IS DISTINCT FROM OLD.template_id
        OR NEW.version_number IS DISTINCT FROM OLD.version_number
        OR NEW.title IS DISTINCT FROM OLD.title
        OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'Protocol version content is immutable' USING ERRCODE = '23514';
      END IF;

      -- Stage changes acquire the same row and create an MVCC revision without
      -- changing business fields. A stale repeatable-read seal cannot silently
      -- validate an earlier stage snapshot after a concurrent stage change.
      IF NEW.published_at IS NULL THEN RETURN NEW; END IF;

      SELECT count(*), min(position), max(position)
        INTO stage_count, first_position, last_position
        FROM protocol_stages WHERE version_id = OLD.id;
      IF stage_count = 0 OR first_position <> 1 OR last_position <> stage_count THEN
        RAISE EXCEPTION 'Protocol publication requires contiguous nonempty stages' USING ERRCODE = '23514';
      END IF;
      NEW.published_at := clock_timestamp();
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER protocol_version_guard
      BEFORE INSERT OR UPDATE OR DELETE ON protocol_versions
      FOR EACH ROW EXECUTE FUNCTION guard_protocol_version();

    CREATE FUNCTION guard_protocol_stage() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE parent_id uuid;
    BEGIN
      IF TG_OP = 'UPDATE' THEN
        IF NEW.id IS DISTINCT FROM OLD.id OR NEW.version_id IS DISTINCT FROM OLD.version_id THEN
          RAISE EXCEPTION 'Protocol stage identity is immutable' USING ERRCODE = '23514';
        END IF;
      END IF;

      IF TG_OP = 'DELETE' THEN parent_id := OLD.version_id;
      ELSE parent_id := NEW.version_id;
      END IF;

      -- All stage changes and sealing serialize on the parent row. This
      -- no-op update is a real row revision for snapshot-conflict detection.
      UPDATE protocol_versions SET published_at = published_at
        WHERE id = parent_id AND published_at IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Protocol stage requires an unsealed parent version' USING ERRCODE = '23514';
      END IF;

      IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER protocol_stage_guard
      BEFORE INSERT OR UPDATE OR DELETE ON protocol_stages
      FOR EACH ROW EXECUTE FUNCTION guard_protocol_stage();
  `)
}

export const down = () => {
  throw new Error('Destructive rollback requires a separate reviewed plan')
}

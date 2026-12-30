export const up = pgm => {
  pgm.sql(`
    CREATE TABLE client_cards (
      id uuid PRIMARY KEY,
      owner_psychologist_id uuid NOT NULL REFERENCES users(id),
      number integer NOT NULL CHECK (number > 0),
      client_create_request_id uuid NOT NULL,
      protocol_version_id uuid NOT NULL,
      stage_id uuid NOT NULL,
      created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      UNIQUE (owner_psychologist_id, number),
      UNIQUE (owner_psychologist_id, client_create_request_id),
      FOREIGN KEY (protocol_version_id, stage_id) REFERENCES protocol_stages(version_id,id)
    );
    CREATE FUNCTION guard_client_card() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'UPDATE' THEN
        IF NEW IS DISTINCT FROM OLD THEN
          RAISE EXCEPTION 'Card identity is immutable' USING ERRCODE='23514';
        END IF;
        RETURN NEW;
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM protocol_versions v JOIN protocol_templates t ON t.id=v.template_id
        WHERE v.id=NEW.protocol_version_id AND v.published_at IS NOT NULL
          AND (t.scope='GLOBAL' OR (t.scope='PERSONAL' AND t.owner_psychologist_id=NEW.owner_psychologist_id))
      ) THEN RAISE EXCEPTION 'Card requires accessible published protocol' USING ERRCODE='23514'; END IF;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER client_card_guard BEFORE INSERT OR UPDATE ON client_cards
      FOR EACH ROW EXECUTE FUNCTION guard_client_card();
    CREATE TABLE client_invitations (
      id uuid PRIMARY KEY,
      card_id uuid NOT NULL REFERENCES client_cards(id),
      generation integer NOT NULL CHECK (generation > 0),
      token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash)=32),
      code_hash bytea NOT NULL CHECK (octet_length(code_hash)=32),
      created_at timestamptz NOT NULL,
      expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
      revoked_at timestamptz CHECK (revoked_at >= created_at),
      UNIQUE(card_id,generation)
    );
    CREATE UNIQUE INDEX client_invitations_unrevoked ON client_invitations(card_id) WHERE revoked_at IS NULL;
    CREATE FUNCTION guard_client_invitation() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP='DELETE' THEN
        RAISE EXCEPTION 'Invitation history is immutable' USING ERRCODE='23514';
      END IF;
      IF NEW.id IS DISTINCT FROM OLD.id OR NEW.card_id IS DISTINCT FROM OLD.card_id
        OR NEW.generation IS DISTINCT FROM OLD.generation
        OR NEW.token_hash IS DISTINCT FROM OLD.token_hash OR NEW.code_hash IS DISTINCT FROM OLD.code_hash
        OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
        OR OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL THEN
        RAISE EXCEPTION 'Invitation history is immutable' USING ERRCODE='23514';
      END IF;
      NEW.revoked_at := clock_timestamp();
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER client_invitation_guard BEFORE UPDATE OR DELETE ON client_invitations
      FOR EACH ROW EXECUTE FUNCTION guard_client_invitation();
  `)
}
export const down = () => { throw new Error('Destructive rollback requires a separate reviewed plan') }
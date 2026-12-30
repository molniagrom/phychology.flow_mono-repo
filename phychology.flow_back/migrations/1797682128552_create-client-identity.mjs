export const up = pgm => {
  pgm.sql(`
    ALTER TABLE client_invitations ADD COLUMN consumed_at timestamptz CHECK (consumed_at >= created_at),
      ADD COLUMN failed_code_attempts integer NOT NULL DEFAULT 0 CHECK(failed_code_attempts BETWEEN 0 AND 5),
      ADD CONSTRAINT invitation_terminal_exclusive CHECK (revoked_at IS NULL OR consumed_at IS NULL),
      ADD CONSTRAINT invitation_card_identity UNIQUE (card_id,id);
    DROP INDEX client_invitations_unrevoked;
    CREATE UNIQUE INDEX client_invitations_unrevoked ON client_invitations(card_id) WHERE revoked_at IS NULL AND consumed_at IS NULL;
    CREATE OR REPLACE FUNCTION guard_client_invitation() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Invitation history is immutable' USING ERRCODE='23514'; END IF;
      IF NEW.id IS DISTINCT FROM OLD.id OR NEW.card_id IS DISTINCT FROM OLD.card_id
        OR NEW.generation IS DISTINCT FROM OLD.generation
        OR NEW.token_hash IS DISTINCT FROM OLD.token_hash OR NEW.code_hash IS DISTINCT FROM OLD.code_hash
        OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
        OR OLD.revoked_at IS NOT NULL OR OLD.consumed_at IS NOT NULL THEN
        RAISE EXCEPTION 'Invitation history is immutable' USING ERRCODE='23514';
      END IF;
      IF NEW.revoked_at IS NOT NULL AND NEW.consumed_at IS NULL AND NEW.failed_code_attempts=OLD.failed_code_attempts THEN
        NEW.revoked_at:=clock_timestamp(); RETURN NEW;
      END IF;
      IF NEW.consumed_at IS NOT NULL AND NEW.revoked_at IS NULL AND NEW.failed_code_attempts=OLD.failed_code_attempts
        AND OLD.failed_code_attempts<5 AND OLD.expires_at>clock_timestamp() THEN
        NEW.consumed_at:=clock_timestamp(); RETURN NEW;
      END IF;
      IF NEW.revoked_at IS NULL AND NEW.consumed_at IS NULL AND NEW.failed_code_attempts=OLD.failed_code_attempts+1
        AND OLD.failed_code_attempts<5 AND OLD.expires_at>clock_timestamp() THEN RETURN NEW; END IF;
      RAISE EXCEPTION 'Invalid invitation transition' USING ERRCODE='23514';
    END;
    $$;
    CREATE TABLE client_login_reservations (
      login text PRIMARY KEY CHECK(login ~ '^CL-[0-9A-HJKMNP-TV-Z]{16}$')
    );
    CREATE TABLE client_accounts (
      id uuid PRIMARY KEY,
      login text NOT NULL UNIQUE REFERENCES client_login_reservations(login),
      password_hash text NOT NULL CHECK(password_hash LIKE '$argon2id$%'),
      recovery_hash text NOT NULL CHECK(recovery_hash LIKE '$argon2id$%'),
      credential_version integer NOT NULL DEFAULT 1 CHECK(credential_version>0),
      created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    CREATE TABLE client_memberships (
      id uuid PRIMARY KEY,
      card_id uuid NOT NULL UNIQUE,
      invitation_id uuid NOT NULL UNIQUE,
      client_id uuid NOT NULL REFERENCES client_accounts(id),
      pseudonym text NOT NULL CHECK(char_length(pseudonym) BETWEEN 1 AND 60 AND pseudonym ~ '[^[:space:]]' AND pseudonym !~ '[[:cntrl:]]'),
      joined_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      FOREIGN KEY(card_id,invitation_id) REFERENCES client_invitations(card_id,id)
    );
    CREATE INDEX client_memberships_client_idx ON client_memberships(client_id,joined_at,id);
    CREATE TABLE client_sessions (
      id uuid PRIMARY KEY,
      client_id uuid NOT NULL REFERENCES client_accounts(id),
      token_hash bytea NOT NULL UNIQUE CHECK(octet_length(token_hash)=32),
      credential_version integer NOT NULL CHECK(credential_version>0),
      created_at timestamptz NOT NULL,
      expires_at timestamptz NOT NULL CHECK(expires_at>created_at),
      revoked_at timestamptz CHECK(revoked_at>=created_at)
    );
    CREATE INDEX client_sessions_client_idx ON client_sessions(client_id) WHERE revoked_at IS NULL;
    CREATE TABLE client_invitation_setups (
      invitation_id uuid PRIMARY KEY REFERENCES client_invitations(id),
      setup_hash bytea NOT NULL UNIQUE CHECK(octet_length(setup_hash)=32),
      login text NOT NULL UNIQUE REFERENCES client_login_reservations(login),
      recovery_hash text NOT NULL CHECK(recovery_hash LIKE '$argon2id$%'),
      created_at timestamptz NOT NULL,
      expires_at timestamptz NOT NULL CHECK(expires_at>created_at)
    );
    CREATE TABLE client_credential_throttles (
      action text NOT NULL CHECK(action IN('LOGIN','RECOVER','ROTATE')),
      login_hash bytea NOT NULL CHECK(octet_length(login_hash)=32),
      failed_attempts integer NOT NULL DEFAULT 0 CHECK(failed_attempts BETWEEN 0 AND 5),
      window_start timestamptz NOT NULL DEFAULT clock_timestamp(),
      blocked_until timestamptz,
      PRIMARY KEY(action,login_hash)
    );
  `)
}
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}
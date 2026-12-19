export const up = (pgm) => {
  pgm.sql(`
    CREATE TABLE admin_sessions (
      id uuid PRIMARY KEY,
      admin_id uuid NOT NULL REFERENCES admin_accounts(id),
      token_hash text NOT NULL UNIQUE CHECK (char_length(token_hash) = 64),
      created_at timestamptz NOT NULL DEFAULT now(),
      last_activity_at timestamptz NOT NULL DEFAULT now(),
      expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
      revoked_at timestamptz
    );
    CREATE INDEX admin_sessions_admin_idx ON admin_sessions(admin_id);
  `)
}

export const down = () => {
  throw new Error('Destructive rollback requires a separate reviewed plan')
}

export const up = (pgm) => {
  pgm.sql(
    'CREATE TABLE users (' +
      'id UUID PRIMARY KEY,' +
      'email_normalized TEXT NOT NULL,' +
      'display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 100),' +
      'password_hash TEXT NOT NULL,' +
      "role TEXT NOT NULL DEFAULT 'PSYCHOLOGIST' CHECK (role = 'PSYCHOLOGIST')," +
      'created_at TIMESTAMPTZ NOT NULL DEFAULT now(),' +
      'CONSTRAINT users_email_normalized_key UNIQUE (email_normalized)' +
    ');',
  )

  pgm.sql(
    'CREATE TABLE auth_sessions (' +
      'id UUID PRIMARY KEY,' +
      'user_id UUID NOT NULL REFERENCES users(id),' +
      'token_hash TEXT NOT NULL UNIQUE CHECK (char_length(token_hash) = 64),' +
      'expires_at TIMESTAMPTZ NOT NULL,' +
      'revoked_at TIMESTAMPTZ,' +
      'created_at TIMESTAMPTZ NOT NULL DEFAULT now(),' +
      'CHECK (expires_at > created_at)' +
    ');' +
    'CREATE INDEX auth_sessions_user_id_idx ON auth_sessions(user_id);',
  )
}

export const down = () => {
  throw new Error('Destructive rollback requires a separate reviewed plan')
}

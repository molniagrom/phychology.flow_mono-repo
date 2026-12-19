export const up = (pgm) => {
  pgm.sql(`
    CREATE TABLE admin_accounts (
      id uuid PRIMARY KEY,
      email_normalized text NOT NULL UNIQUE,
      display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 100),
      password_hash text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `)
}

export const down = () => {
  throw new Error('Destructive rollback requires a separate reviewed plan')
}

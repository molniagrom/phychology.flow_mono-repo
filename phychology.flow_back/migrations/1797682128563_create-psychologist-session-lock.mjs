export const up=pgm=>pgm.sql(`
  CREATE TABLE psychologist_settings (
    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    auto_lock_mode text NOT NULL DEFAULT 'OFF' CHECK(auto_lock_mode IN('OFF','MIN_1','MIN_3','MIN_5','MIN_10','MIN_15')),
    revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
  );
  INSERT INTO psychologist_settings(user_id) SELECT id FROM users;
  CREATE FUNCTION create_psychologist_settings() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN INSERT INTO psychologist_settings(user_id) VALUES(NEW.id);RETURN NEW;END;$$;
  CREATE TRIGGER psychologist_settings_default AFTER INSERT ON users FOR EACH ROW EXECUTE FUNCTION create_psychologist_settings();
  ALTER TABLE auth_sessions ADD COLUMN last_activity_at timestamptz, ADD COLUMN locked_at timestamptz, ADD COLUMN lock_generation uuid;
  UPDATE auth_sessions SET last_activity_at=created_at;
  ALTER TABLE auth_sessions ALTER COLUMN last_activity_at SET NOT NULL, ALTER COLUMN last_activity_at SET DEFAULT clock_timestamp(),
    ADD CONSTRAINT auth_session_lock_generation CHECK((locked_at IS NULL)=(lock_generation IS NULL));
`)
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}

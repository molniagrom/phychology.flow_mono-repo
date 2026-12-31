export const up=pgm=>pgm.sql(`
  ALTER TABLE auth_sessions ADD COLUMN family_id uuid;
  UPDATE auth_sessions SET family_id=id;
  ALTER TABLE auth_sessions ALTER COLUMN family_id SET NOT NULL,
    ADD CONSTRAINT auth_session_family_fk FOREIGN KEY(family_id) REFERENCES auth_sessions(id);
  CREATE INDEX auth_sessions_family_idx ON auth_sessions(user_id,family_id);
  CREATE FUNCTION guard_auth_session_family() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF TG_OP='UPDATE' THEN
      IF NEW.family_id<>OLD.family_id THEN RAISE EXCEPTION 'Session family immutable' USING ERRCODE='23514'; END IF;
      RETURN NEW;
    END IF;
    IF NEW.family_id IS NULL THEN NEW.family_id:=NEW.id; END IF;
    IF NEW.family_id<>NEW.id AND NOT EXISTS(SELECT 1 FROM auth_sessions r
      WHERE r.id=NEW.family_id AND r.family_id=r.id AND r.user_id=NEW.user_id AND r.expires_at=NEW.expires_at)
    THEN RAISE EXCEPTION 'Invalid session family' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END;
  $$;
  CREATE TRIGGER auth_session_family_guard BEFORE INSERT OR UPDATE ON auth_sessions FOR EACH ROW EXECUTE FUNCTION guard_auth_session_family();
`)
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}

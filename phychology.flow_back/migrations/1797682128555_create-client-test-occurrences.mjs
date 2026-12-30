export const up=pgm=>{
  pgm.sql(`
    ALTER TABLE client_test_assignments
      ADD COLUMN schedule_mode text NOT NULL DEFAULT 'single',
      ADD COLUMN total_slots integer NOT NULL DEFAULT 1,
      ADD COLUMN interval_days integer,
      ADD COLUMN missed_policy text,
      ADD CONSTRAINT assignment_schedule_shape CHECK (
        (schedule_mode='single' AND total_slots=1 AND interval_days IS NULL AND missed_policy IS NULL)
        OR (kind='BUILT_IN' AND schedule_mode='calendar' AND total_slots BETWEEN 2 AND 60
          AND interval_days IS NOT NULL AND interval_days BETWEEN 1 AND 365 AND missed_policy IS NOT NULL AND missed_policy='continue'
          AND first_date+(total_slots-1)*interval_days<=DATE '9999-12-31')
        OR (kind='BUILT_IN' AND schedule_mode='afterCompletion' AND total_slots BETWEEN 2 AND 60
          AND interval_days IS NOT NULL AND interval_days BETWEEN 1 AND 365 AND missed_policy IS NULL)
      );
    CREATE TABLE client_test_occurrences (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      assignment_id uuid NOT NULL REFERENCES client_test_assignments(id),
      slot_no integer NOT NULL CHECK(slot_no BETWEEN 1 AND 60),
      planned_date date NOT NULL CHECK(planned_date BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
      opens_on date NOT NULL CHECK(opens_on BETWEEN DATE '0001-01-01' AND planned_date),
      created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      UNIQUE(assignment_id,slot_no)
    );
    -- Every existing assignment had exactly one planned slot; keep all old
    -- assignment/attempt primary keys, revisions, answers, dates and status.
    INSERT INTO client_test_occurrences(assignment_id,slot_no,planned_date,opens_on)
      SELECT id,1,first_date,opens_on FROM client_test_assignments;
    ALTER TABLE client_test_attempts ADD COLUMN slot_no integer NOT NULL DEFAULT 1 CHECK(slot_no BETWEEN 1 AND 60);
    ALTER TABLE client_test_attempts DROP CONSTRAINT client_test_attempts_assignment_id_key,
      ADD CONSTRAINT client_test_attempts_assignment_slot_key UNIQUE(assignment_id,slot_no),
      ADD CONSTRAINT client_test_attempts_occurrence_fk FOREIGN KEY(assignment_id,slot_no)
        REFERENCES client_test_occurrences(assignment_id,slot_no);
    CREATE FUNCTION guard_client_test_occurrence() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE a client_test_assignments%ROWTYPE; previous_date date; expected_date date;
    BEGIN
      IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Occurrence history is immutable' USING ERRCODE='23514'; END IF;
      SELECT * INTO a FROM client_test_assignments WHERE id=NEW.assignment_id;
      IF NOT FOUND OR NEW.slot_no>a.total_slots THEN RAISE EXCEPTION 'Occurrence outside assignment plan' USING ERRCODE='23514'; END IF;
      IF NEW.slot_no=1 THEN expected_date:=a.first_date;
      ELSIF a.schedule_mode='calendar' THEN expected_date:=a.first_date+(NEW.slot_no-1)*a.interval_days;
      ELSIF a.schedule_mode='afterCompletion' THEN
        SELECT (submitted_at AT TIME ZONE a.time_zone)::date INTO previous_date FROM client_test_attempts
          WHERE assignment_id=a.id AND slot_no=NEW.slot_no-1 AND status='SUBMITTED';
        IF NOT FOUND THEN RAISE EXCEPTION 'Previous real completion required' USING ERRCODE='23514'; END IF;
        expected_date:=previous_date+a.interval_days;
      ELSE RAISE EXCEPTION 'Single assignment has only one slot' USING ERRCODE='23514'; END IF;
      IF NEW.planned_date<>expected_date OR NEW.opens_on<>expected_date-a.early_opening_days THEN
        RAISE EXCEPTION 'Occurrence dates must follow assignment plan' USING ERRCODE='23514';
      END IF;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER client_test_occurrence_guard BEFORE INSERT OR UPDATE OR DELETE ON client_test_occurrences
      FOR EACH ROW EXECUTE FUNCTION guard_client_test_occurrence();
    CREATE FUNCTION seed_client_test_occurrences() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      INSERT INTO client_test_occurrences(assignment_id,slot_no,planned_date,opens_on)
        SELECT NEW.id,n,NEW.first_date+(n-1)*COALESCE(NEW.interval_days,0),
          NEW.first_date+(n-1)*COALESCE(NEW.interval_days,0)-NEW.early_opening_days
        FROM generate_series(1,CASE WHEN NEW.schedule_mode='calendar' THEN NEW.total_slots ELSE 1 END) n;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER client_test_assignment_seed_occurrences AFTER INSERT ON client_test_assignments
      FOR EACH ROW EXECUTE FUNCTION seed_client_test_occurrences();
    -- At the next nominal calendar date an incomplete earlier slot becomes
    -- missed. Early overlap never creates two writable occurrences.
    CREATE FUNCTION client_test_occurrence_is_current(p_assignment uuid,p_slot integer) RETURNS boolean LANGUAGE sql AS $$
      WITH context AS (
        SELECT a.id,a.schedule_mode,(clock_timestamp() AT TIME ZONE a.time_zone)::date today FROM client_test_assignments a WHERE a.id=p_assignment
      ), eligible AS (
        SELECT o.slot_no,o.opens_on,c.today FROM client_test_occurrences o JOIN context c ON c.id=o.assignment_id
        LEFT JOIN client_test_attempts t ON t.assignment_id=o.assignment_id AND t.slot_no=o.slot_no
        WHERE t.status IS DISTINCT FROM 'SUBMITTED'
          AND (c.schedule_mode<>'calendar' OR NOT EXISTS(
            SELECT 1 FROM client_test_occurrences n WHERE n.assignment_id=o.assignment_id AND n.slot_no=o.slot_no+1 AND n.planned_date<=c.today
          ))
        ORDER BY o.slot_no LIMIT 1
      )
      SELECT COALESCE((SELECT slot_no=p_slot AND opens_on<=today FROM eligible),false)
    $$;
    CREATE OR REPLACE FUNCTION guard_client_test_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP='INSERT' THEN
        IF NEW.status<>'DRAFT' OR NEW.revision<>1 OR NEW.position<>0 OR NEW.answers<>'[]'::jsonb OR NEW.submitted_at IS NOT NULL THEN
          RAISE EXCEPTION 'Attempt must start as an empty draft' USING ERRCODE='23514';
        END IF;
        IF NOT EXISTS(
          SELECT 1 FROM client_test_assignments a JOIN client_memberships m ON m.card_id=a.card_id
          JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=m.card_id
          WHERE a.id=NEW.assignment_id AND m.id=NEW.membership_id AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL
            AND a.kind='BUILT_IN' AND a.test_version_id=NEW.test_version_id
            AND a.protocol_version_id=NEW.protocol_version_id AND a.stage_id=NEW.stage_id
        ) OR NOT client_test_occurrence_is_current(NEW.assignment_id,NEW.slot_no) THEN
          RAISE EXCEPTION 'Attempt requires current open assigned occurrence' USING ERRCODE='23514'; END IF;
        NEW.started_at:=clock_timestamp(); NEW.updated_at:=NEW.started_at;
        RETURN NEW;
      END IF;
      IF TG_OP='DELETE' OR OLD.status='SUBMITTED' THEN RAISE EXCEPTION 'Attempt history is immutable' USING ERRCODE='23514'; END IF;
      IF NEW.id IS DISTINCT FROM OLD.id OR NEW.assignment_id IS DISTINCT FROM OLD.assignment_id OR NEW.membership_id IS DISTINCT FROM OLD.membership_id
        OR NEW.test_version_id IS DISTINCT FROM OLD.test_version_id OR NEW.protocol_version_id IS DISTINCT FROM OLD.protocol_version_id
        OR NEW.stage_id IS DISTINCT FROM OLD.stage_id OR NEW.started_at IS DISTINCT FROM OLD.started_at OR NEW.slot_no IS DISTINCT FROM OLD.slot_no
        OR NEW.revision<>OLD.revision+1 THEN
        RAISE EXCEPTION 'Attempt identity and revision are protected' USING ERRCODE='23514';
      END IF;
      IF NOT client_test_occurrence_is_current(OLD.assignment_id,OLD.slot_no) THEN
        RAISE EXCEPTION 'Occurrence no longer current' USING ERRCODE='23514';
      END IF;
      IF NEW.status='SUBMITTED' AND (NEW.answers IS DISTINCT FROM OLD.answers OR NEW.position IS DISTINCT FROM OLD.position) THEN
        RAISE EXCEPTION 'Submit the persisted draft' USING ERRCODE='23514';
      END IF;
      NEW.updated_at:=clock_timestamp();
      IF NEW.status='SUBMITTED' THEN NEW.submitted_at:=NEW.updated_at; ELSE NEW.submitted_at:=NULL; END IF;
      RETURN NEW;
    END;
    $$;
  `)
}
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}
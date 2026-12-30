export const up=pgm=>{
  pgm.sql(`
    ALTER TABLE client_test_assignments DROP CONSTRAINT assignment_schedule_shape,
      ADD CONSTRAINT assignment_schedule_shape CHECK (
        (schedule_mode='single' AND total_slots=1 AND interval_days IS NULL AND missed_policy IS NULL)
        OR (kind='BUILT_IN' AND schedule_mode='calendar' AND total_slots BETWEEN 2 AND 60
          AND interval_days IS NOT NULL AND interval_days BETWEEN 1 AND 365 AND missed_policy IS NOT NULL
          AND missed_policy IN('continue','pause') AND first_date+(total_slots-1)*interval_days<=DATE '9999-12-31')
        OR (kind='BUILT_IN' AND schedule_mode='afterCompletion' AND total_slots BETWEEN 2 AND 60
          AND interval_days IS NOT NULL AND interval_days BETWEEN 1 AND 365 AND missed_policy IS NULL)
      );
    ALTER TABLE client_test_occurrences ADD CONSTRAINT occurrence_assignment_id_key UNIQUE(assignment_id,id);
    CREATE TABLE client_test_occurrence_decisions (
      id uuid PRIMARY KEY,
      assignment_id uuid NOT NULL,
      occurrence_id uuid NOT NULL,
      owner_psychologist_id uuid NOT NULL REFERENCES users(id),
      client_request_id uuid NOT NULL,
      revision integer NOT NULL CHECK(revision>0),
      kind text NOT NULL CHECK(kind IN('CANCEL','TRANSFER')),
      previous_planned_date date NOT NULL,
      previous_opens_on date NOT NULL,
      planned_date date,
      opens_on date,
      boundary_occurrence_id uuid,
      deadline_date date,
      created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      UNIQUE(assignment_id,client_request_id),
      UNIQUE(occurrence_id,revision),
      FOREIGN KEY(assignment_id,occurrence_id) REFERENCES client_test_occurrences(assignment_id,id),
      FOREIGN KEY(assignment_id,boundary_occurrence_id) REFERENCES client_test_occurrences(assignment_id,id),
      CHECK(previous_opens_on<=previous_planned_date),
      CHECK((kind='CANCEL' AND planned_date IS NULL AND opens_on IS NULL AND boundary_occurrence_id IS NULL AND deadline_date IS NULL)
        OR (kind='TRANSFER' AND planned_date IS NOT NULL AND opens_on IS NOT NULL AND opens_on<=planned_date
          AND boundary_occurrence_id IS NOT NULL AND deadline_date IS NOT NULL AND planned_date<deadline_date))
    );
    CREATE FUNCTION guard_client_test_occurrence_decision() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE a client_test_assignments%ROWTYPE; o client_test_occurrences%ROWTYPE;
      last client_test_occurrence_decisions%ROWTYPE;
      prior_date date; prior_opens date; deadline date; today date; boundary client_test_occurrences%ROWTYPE;
    BEGIN
      IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Occurrence decision history is immutable' USING ERRCODE='23514'; END IF;
      SELECT * INTO a FROM client_test_assignments WHERE id=NEW.assignment_id FOR UPDATE;
      IF NOT FOUND OR a.schedule_mode<>'calendar' OR a.owner_psychologist_id<>NEW.owner_psychologist_id THEN
        RAISE EXCEPTION 'Decision requires owned calendar assignment' USING ERRCODE='23514'; END IF;
      IF NOT EXISTS(SELECT 1 FROM client_memberships m JOIN client_invitations i ON i.id=m.invitation_id AND i.card_id=m.card_id
        WHERE m.card_id=a.card_id AND i.consumed_at IS NOT NULL AND i.revoked_at IS NULL) THEN
        RAISE EXCEPTION 'Decision requires linked card' USING ERRCODE='23514'; END IF;
      SELECT * INTO o FROM client_test_occurrences WHERE id=NEW.occurrence_id AND assignment_id=a.id;
      IF NOT FOUND OR EXISTS(SELECT 1 FROM client_test_attempts t WHERE t.assignment_id=a.id AND t.slot_no=o.slot_no AND t.status='SUBMITTED') THEN
        RAISE EXCEPTION 'Completed occurrence cannot be resolved' USING ERRCODE='23514'; END IF;
      SELECT * INTO last FROM client_test_occurrence_decisions WHERE occurrence_id=o.id ORDER BY revision DESC LIMIT 1;
      IF FOUND THEN
        IF last.kind='CANCEL' OR NEW.revision<>last.revision+1 THEN RAISE EXCEPTION 'Occurrence decision revision conflict' USING ERRCODE='23514'; END IF;
        prior_date:=last.planned_date;prior_opens:=last.opens_on;deadline:=last.deadline_date;
      ELSE
        IF NEW.revision<>1 THEN RAISE EXCEPTION 'Occurrence decision revision conflict' USING ERRCODE='23514'; END IF;
        prior_date:=o.planned_date;prior_opens:=o.opens_on;
        SELECT planned_date INTO deadline FROM client_test_occurrences WHERE assignment_id=a.id AND slot_no=o.slot_no+1;
      END IF;
      today:=(clock_timestamp() AT TIME ZONE a.time_zone)::date;
      IF deadline IS NULL OR today<deadline OR NEW.previous_planned_date<>prior_date OR NEW.previous_opens_on<>prior_opens THEN
        RAISE EXCEPTION 'Occurrence is not an unresolved miss' USING ERRCODE='23514'; END IF;
      IF NEW.kind='TRANSFER' THEN
        SELECT * INTO boundary FROM client_test_occurrences WHERE id=NEW.boundary_occurrence_id AND assignment_id=a.id;
        IF NOT FOUND OR boundary.slot_no<=o.slot_no OR boundary.opens_on<=today OR NEW.deadline_date<>boundary.planned_date
          OR NEW.planned_date<today OR NEW.planned_date>=boundary.opens_on OR NEW.opens_on<>NEW.planned_date-a.early_opening_days
          OR EXISTS(SELECT 1 FROM client_test_occurrence_decisions d WHERE d.occurrence_id=boundary.id)
          OR EXISTS(SELECT 1 FROM client_test_attempts t WHERE t.assignment_id=a.id AND t.slot_no=boundary.slot_no AND t.status='SUBMITTED') THEN
          RAISE EXCEPTION 'Unsafe transfer window' USING ERRCODE='23514'; END IF;
      END IF;
      NEW.created_at:=clock_timestamp();RETURN NEW;
    END;
    $$;
    CREATE TRIGGER occurrence_decision_guard BEFORE INSERT OR UPDATE OR DELETE ON client_test_occurrence_decisions
      FOR EACH ROW EXECUTE FUNCTION guard_client_test_occurrence_decision();
    CREATE OR REPLACE FUNCTION client_test_occurrence_is_current(p_assignment uuid,p_slot integer) RETURNS boolean LANGUAGE sql AS $$
      WITH context AS (
        SELECT a.id,a.schedule_mode,a.missed_policy,(clock_timestamp() AT TIME ZONE a.time_zone)::date today FROM client_test_assignments a WHERE a.id=p_assignment
      ), effective AS (
        SELECT o.slot_no,c.today,c.schedule_mode,c.missed_policy,
          COALESCE(d.planned_date,o.planned_date) planned_date,COALESCE(d.opens_on,o.opens_on) opens_on,
          COALESCE(d.deadline_date,n.planned_date) deadline_date,
          COALESCE(t.status='SUBMITTED',false) submitted,COALESCE(d.kind='CANCEL',false) cancelled
        FROM client_test_occurrences o JOIN context c ON c.id=o.assignment_id
        LEFT JOIN client_test_occurrences n ON n.assignment_id=o.assignment_id AND n.slot_no=o.slot_no+1
        LEFT JOIN client_test_attempts t ON t.assignment_id=o.assignment_id AND t.slot_no=o.slot_no
        LEFT JOIN LATERAL (SELECT kind,planned_date,opens_on,deadline_date FROM client_test_occurrence_decisions
          WHERE occurrence_id=o.id ORDER BY revision DESC LIMIT 1) d ON true
      ), classified AS (
        SELECT *,COALESCE(schedule_mode='calendar' AND NOT submitted AND NOT cancelled AND deadline_date<=today,false) missed FROM effective
      ), eligible AS (
        SELECT slot_no,opens_on,today FROM classified
        WHERE NOT submitted AND NOT cancelled AND NOT missed
          AND NOT(missed_policy IS NOT DISTINCT FROM 'pause' AND EXISTS(SELECT 1 FROM classified WHERE missed))
        ORDER BY planned_date,slot_no LIMIT 1
      )
      SELECT COALESCE((SELECT slot_no=p_slot AND opens_on<=today FROM eligible),false)
    $$;
  `)
}
export const down=()=>{throw new Error('Destructive rollback requires a separate reviewed plan')}
export const up = (pgm) => {
  pgm.sql(`
    CREATE TABLE audit_logs (
      id uuid PRIMARY KEY,
      actor_id uuid,
      actor_type text NOT NULL CHECK (actor_type IN ('ADMIN','PSYCHOLOGIST','GUEST','SYSTEM')),
      action text NOT NULL,
      resource_type text,
      resource_id uuid,
      outcome text NOT NULL CHECK (outcome IN ('SUCCESS','FAILURE','DENIED')),
      error_code text,
      http_status integer CHECK (http_status BETWEEN 100 AND 599),
      request_id uuid NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX audit_time_idx ON audit_logs(created_at DESC, id DESC);
    CREATE INDEX audit_actor_idx ON audit_logs(actor_type, actor_id, created_at DESC);
    CREATE INDEX audit_action_idx ON audit_logs(action, created_at DESC);
    CREATE INDEX audit_request_idx ON audit_logs(request_id);
  `)
}

export const down = () => {
  throw new Error('Destructive rollback requires a separate reviewed plan')
}

/** Shared SQL projection, caller query has assignment alias a. Only submitted
 * timestamps leave this storage projection; draft existence is never projected. */
export const seriesColumns=`
  a.schedule_mode AS mode,a.total_slots AS total,a.interval_days AS "intervalDays",a.missed_policy AS "missedPolicy",
  to_char((statement_timestamp() AT TIME ZONE a.time_zone)::date,'YYYY-MM-DD') AS today,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('id',o.id,'slotNo',o.slot_no,
    'plannedDate',to_char(o.planned_date,'YYYY-MM-DD'),'opensOn',to_char(o.opens_on,'YYYY-MM-DD'),
    'submittedAt',t.submitted_at,'completedOn',to_char((t.submitted_at AT TIME ZONE a.time_zone)::date,'YYYY-MM-DD')) ORDER BY o.slot_no)
    FROM client_test_occurrences o LEFT JOIN client_test_attempts t ON t.assignment_id=o.assignment_id AND t.slot_no=o.slot_no AND t.status='SUBMITTED'
    WHERE o.assignment_id=a.id),'[]'::jsonb) AS occurrences
`
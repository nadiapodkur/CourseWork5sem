-- Reports (ТЗ п. 4.1.4): a member may have only one *open* report per post.
-- A partial unique index enforces it in the database, so two quick clicks
-- can never create two reports; closed reports don't count.
CREATE UNIQUE INDEX reports_open_once ON reports(post_id, reporter_id) WHERE status = 'open';

-- The moderation queue lists open reports, oldest first.
CREATE INDEX reports_queue_idx ON reports(status, created_at);

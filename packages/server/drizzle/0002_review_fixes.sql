ALTER TABLE "api_key_workspaces" DROP CONSTRAINT "api_key_workspaces_api_key_id_api_keys_id_fk";
--> statement-breakpoint
ALTER TABLE "api_key_workspaces" DROP CONSTRAINT "api_key_workspaces_workspace_id_teams_id_fk";
--> statement-breakpoint
ALTER TABLE "brand_kits" DROP CONSTRAINT "brand_kits_team_id_teams_id_fk";
--> statement-breakpoint
ALTER TABLE "form_analytics" DROP CONSTRAINT "form_analytics_form_id_forms_id_fk";
--> statement-breakpoint
ALTER TABLE "form_reports" DROP CONSTRAINT "form_reports_form_id_forms_id_fk";
--> statement-breakpoint
ALTER TABLE "integration_records" DROP CONSTRAINT "integration_records_form_id_forms_id_fk";
--> statement-breakpoint
ALTER TABLE "integration_records" DROP CONSTRAINT "integration_records_integration_id_integrations_id_fk";
--> statement-breakpoint
ALTER TABLE "integration_records" DROP CONSTRAINT "integration_records_submission_id_submissions_id_fk";
--> statement-breakpoint
ALTER TABLE "project_members" DROP CONSTRAINT "project_members_project_id_projects_id_fk";
--> statement-breakpoint
ALTER TABLE "project_members" DROP CONSTRAINT "project_members_member_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "submission_answers" DROP CONSTRAINT "submission_answers_submission_id_submissions_id_fk";
--> statement-breakpoint
ALTER TABLE "submission_answers" DROP CONSTRAINT "submission_answers_form_id_forms_id_fk";
--> statement-breakpoint
ALTER TABLE "submission_ip_limits" DROP CONSTRAINT "submission_ip_limits_form_id_forms_id_fk";
--> statement-breakpoint
ALTER TABLE "team_invitations" DROP CONSTRAINT "team_invitations_team_id_teams_id_fk";
--> statement-breakpoint
ALTER TABLE "team_members" DROP CONSTRAINT "team_members_team_id_teams_id_fk";
--> statement-breakpoint
ALTER TABLE "team_members" DROP CONSTRAINT "team_members_member_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "team_owners" DROP CONSTRAINT "team_owners_team_id_teams_id_fk";
--> statement-breakpoint
ALTER TABLE "team_owners" DROP CONSTRAINT "team_owners_user_id_users_id_fk";
--> statement-breakpoint
DROP INDEX "form_analytics_form_id_idx";--> statement-breakpoint
DROP INDEX "submission_answers_value_idx";--> statement-breakpoint
DROP INDEX "submissions_form_id_idx";--> statement-breakpoint
UPDATE "third_party_oauths" SET "scope" = '' WHERE "scope" IS NULL;--> statement-breakpoint
ALTER TABLE "third_party_oauths" ALTER COLUMN "scope" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "form_analytics" ADD COLUMN "day" date;--> statement-breakpoint
UPDATE form_analytics SET day = created_at::date;--> statement-breakpoint
WITH buckets AS (
  SELECT form_id, day, min(id) AS first_id, sum(total_visits) AS visits
  FROM form_analytics GROUP BY form_id, day HAVING count(*) > 1
)
UPDATE form_analytics a SET total_visits = b.visits
FROM buckets b WHERE a.id = b.first_id;--> statement-breakpoint
DELETE FROM form_analytics a USING form_analytics earlier
WHERE a.form_id = earlier.form_id AND a.day = earlier.day AND a.id > earlier.id;--> statement-breakpoint
ALTER TABLE form_analytics ALTER COLUMN day SET NOT NULL;--> statement-breakpoint
ALTER TABLE "api_key_workspaces" ADD CONSTRAINT "api_key_workspaces_api_key_id_api_keys_id_fk" FOREIGN KEY ("api_key_id") REFERENCES "public"."api_keys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_key_workspaces" ADD CONSTRAINT "api_key_workspaces_workspace_id_teams_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_kits" ADD CONSTRAINT "brand_kits_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "form_analytics" ADD CONSTRAINT "form_analytics_form_id_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."forms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "form_reports" ADD CONSTRAINT "form_reports_form_id_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."forms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_records" ADD CONSTRAINT "integration_records_form_id_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."forms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_records" ADD CONSTRAINT "integration_records_integration_id_integrations_id_fk" FOREIGN KEY ("integration_id") REFERENCES "public"."integrations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_records" ADD CONSTRAINT "integration_records_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_member_id_users_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission_answers" ADD CONSTRAINT "submission_answers_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission_answers" ADD CONSTRAINT "submission_answers_form_id_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."forms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submission_ip_limits" ADD CONSTRAINT "submission_ip_limits_form_id_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."forms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_invitations" ADD CONSTRAINT "team_invitations_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_member_id_users_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_owners" ADD CONSTRAINT "team_owners_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_owners" ADD CONSTRAINT "team_owners_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "form_analytics_form_id_day_uq" ON "form_analytics" USING btree ("form_id","day");--> statement-breakpoint
CREATE INDEX "submissions_form_id_status_id_idx" ON "submissions" USING btree ("form_id","status","id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "submissions_form_id_start_at_idx" ON "submissions" USING btree ("form_id","start_at");

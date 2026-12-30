ALTER TABLE "agent_chats" ADD COLUMN "form_id" bigint;--> statement-breakpoint
ALTER TABLE "agent_chats" ADD CONSTRAINT "agent_chats_form_id_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."forms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_chats_form_id_idx" ON "agent_chats" USING btree ("form_id");
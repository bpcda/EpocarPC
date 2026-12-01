import { z } from "zod";
import { associationClient, applicationError, personalStep, associativeStep, type ApplicationForm } from "./association";

export const assistanceRowSchema = z.object({
 id: z.string().uuid(), user_id: z.string().uuid(), status: z.string(),
 assistance_revision: z.number().int().nonnegative(), application_kind: z.string(),
 created_at: z.string(), updated_at: z.string(), full_name: z.string(), email: z.string(),
}).passthrough();
export type AssistanceRow = z.infer<typeof assistanceRowSchema>;
export const assistanceHistorySchema = z.array(z.object({
 id: z.string().uuid(), action: z.enum(["corrected", "submitted"]), reason: z.string(), created_at: z.string(),
 evidence_path: z.string().nullable(), evidence_filename: z.string().nullable(), documented_declarations: z.array(z.string()),
}));
export async function assistanceRpc(name: string, args: Record<string, unknown>) {
 const { data, error } = await associationClient.rpc(name, args);
 if (error) throw new Error(applicationError(error));
 return data;
}
export async function loadAssistance(id: string) {
 return assistanceRowSchema.parse(await assistanceRpc("membership_assistance_detail", { _id: id }));
}
export function correctionPayload(form: ApplicationForm) {
 const values: Record<string, unknown> = {};
 for (const k of [...Object.keys(personalStep.shape), ...Object.keys(associativeStep.shape)]) {
  const value = form[k as keyof ApplicationForm] as string;
  values[k] = value.trim() || null;
 }
 values.email = form.email.trim();
 values.tax_code = form.tax_code.trim().toUpperCase() || null;
 values.province = form.province.trim().toUpperCase() || null;
 return values;
}
export async function uploadAssistance(id: string, file: File) {
 const ext = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" }[file.type];
 if (!ext || !file.size || file.size > 10 * 1024 * 1024) throw new Error("Scegli un PDF, JPG o PNG non vuoto, massimo 10 MB.");
 const { data } = await associationClient.auth.getUser();
 if (!data.user) throw new Error("Accedi nuovamente.");
 const path = `${data.user.id}/${id}/${crypto.randomUUID()}.${ext}`;
 const result = await associationClient.storage.from("membership-assistance").upload(path, file, { contentType: file.type });
 if (result.error) throw new Error("Documento non caricato. Riprova.");
 return path;
}
export async function openAssistance(path: string) {
 const { data, error } = await associationClient.storage.from("membership-assistance").createSignedUrl(path, 60);
 if (error || !data?.signedUrl) throw new Error("Documento non disponibile. Riprova.");
 const link = document.createElement("a"); link.href = data.signedUrl; link.target = "_blank"; link.rel = "noopener noreferrer"; link.click();
}

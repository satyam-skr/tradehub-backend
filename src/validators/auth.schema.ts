import { z } from "zod";
const email = z.string().trim().toLowerCase().email().max(254);
// bcrypt supports at most 72 UTF-8 bytes. Never silently truncate passwords.
const password = z.string().min(8).refine(value => Buffer.byteLength(value, "utf8") <= 72,
  "Password must be at most 72 UTF-8 bytes.");
export const signupSchema = z.object({ email, password });
export const loginSchema = z.object({ email, password: z.string().min(1).max(256) });
export type SignupBody = z.infer<typeof signupSchema>;
export type CreateUserInput = SignupBody;
export type LoginType = z.infer<typeof loginSchema>;

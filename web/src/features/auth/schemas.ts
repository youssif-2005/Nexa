import { z } from 'zod';

// Messages are translation keys (auth.errors.*); forms translate them when rendering.
const email = z.string().trim().min(1, 'emailRequired').pipe(z.email('emailInvalid'));

export const newPassword = z
  .string()
  .min(1, 'passwordRequired')
  .min(8, 'passwordShort')
  .refine((v) => /\p{L}/u.test(v) && /\d/.test(v), 'passwordWeak');

/** Egyptian mobile: 11 digits starting with 010, 011, 012 or 015. Spaces and dashes are ignored. */
const phone = z
  .string()
  .transform((v) => v.replace(/[\s-]/g, ''))
  .refine((v) => v === '' || /^01[0125]\d{8}$/.test(v), 'phoneInvalid');

export const signupSchema = z.object({
  name: z.string().trim().min(1, 'nameRequired').min(2, 'nameShort'),
  email,
  password: newPassword,
  phone,
  terms: z.boolean().refine((v) => v, 'termsRequired'),
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'passwordRequired'),
});

export const forgotSchema = z.object({ email });

export const resetSchema = z
  .object({ password: newPassword, confirm: z.string().min(1, 'passwordRequired') })
  .refine((v) => v.password === v.confirm, { message: 'confirmMismatch', path: ['confirm'] });

export type SignupValues = z.input<typeof signupSchema>;
export type SignupOutput = z.output<typeof signupSchema>;
export type LoginValues = z.infer<typeof loginSchema>;
export type ForgotValues = z.infer<typeof forgotSchema>;
export type ResetValues = z.infer<typeof resetSchema>;

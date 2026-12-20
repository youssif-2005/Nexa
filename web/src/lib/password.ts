export type PasswordStrength = 'weak' | 'fair' | 'good' | 'strong';

/** Rough strength score (0 to 4) used for the hint under password fields. Not a security check. */
export function passwordScore(pw: string): number {
  if (!pw) return 0;
  let score = 0;
  if (pw.length >= 8) score++;
  if (/\p{L}/u.test(pw) && /\d/.test(pw)) score++;
  if ((/[A-Z]/.test(pw) && /[a-z]/.test(pw)) || /[^\p{L}\d]/u.test(pw)) score++;
  if (pw.length >= 12) score++;
  return score;
}

export function passwordStrength(pw: string): PasswordStrength {
  const s = passwordScore(pw);
  return s <= 1 ? 'weak' : s === 2 ? 'fair' : s === 3 ? 'good' : 'strong';
}

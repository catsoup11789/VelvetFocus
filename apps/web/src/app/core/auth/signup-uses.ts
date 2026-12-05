export const SIGNUP_USES = [
  { value: 'work', label: 'Work' },
  { value: 'school', label: 'School' },
  { value: 'personal', label: 'Personal' },
] as const;

export type SignupUse = (typeof SIGNUP_USES)[number]['value'];

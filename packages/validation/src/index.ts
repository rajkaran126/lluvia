import { z } from "zod";

export const SUPPORTED_LANGUAGES = [
  { code: "en", label: "English" },
  { code: "hi", label: "हिन्दी (Hindi)" },
  { code: "kn", label: "ಕನ್ನಡ (Kannada)" },
  { code: "ta", label: "தமிழ் (Tamil)" },
  { code: "te", label: "తెలుగు (Telugu)" },
  { code: "ml", label: "മലയാളം (Malayalam)" },
  { code: "mr", label: "मराठी (Marathi)" },
  { code: "bn", label: "বাংলা (Bengali)" },
  { code: "gu", label: "ગુજરાતી (Gujarati)" },
  { code: "pa", label: "ਪੰਜਾਬੀ (Punjabi)" },
  { code: "es", label: "Español (Spanish)" },
] as const;

const languageCodes = SUPPORTED_LANGUAGES.map((l) => l.code) as [string, ...string[]];

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, "Please tell us what to call you.")
  .max(60, "Keep it under 60 characters.");

export const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address.");

export const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters.")
  .max(128, "Use at most 128 characters.");

export const timezoneSchema = z.string().min(1).max(64);

export const signUpSchema = z.object({
  display_name: displayNameSchema,
  email: emailSchema,
  password: passwordSchema,
});
export type SignUpInput = z.infer<typeof signUpSchema>;

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password."),
});
export type SignInInput = z.infer<typeof signInSchema>;

export const onboardingSchema = z.object({
  display_name: displayNameSchema,
  preferred_language: z.enum(languageCodes),
  timezone: timezoneSchema,
});
export type OnboardingInput = z.infer<typeof onboardingSchema>;

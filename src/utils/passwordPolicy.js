// Shared password policy validator.
// Returns null if valid, or an error message string.
export const validatePassword = (password, context = {}) => {
  if (!password || typeof password !== "string") {
    return "Password is required";
  }
  if (password.length < 8) {
    return "Password must be at least 8 characters long";
  }
  if (password.length > 128) {
    return "Password must be under 128 characters";
  }
  if (!/[A-Z]/.test(password)) {
    return "Password must contain at least one uppercase letter";
  }
  if (!/[a-z]/.test(password)) {
    return "Password must contain at least one lowercase letter";
  }
  if (!/[0-9]/.test(password)) {
    return "Password must contain at least one number";
  }
  if (!/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) {
    return "Password must contain at least one special character";
  }
  // Prevent using the email or full name as the password
  const lower = password.toLowerCase();
  if (context.email && lower.includes(context.email.toLowerCase())) {
    return "Password cannot contain your email address";
  }
  if (context.fullName) {
    const parts = context.fullName.toLowerCase().split(/\s+/).filter((p) => p.length >= 3);
    for (const part of parts) {
      if (lower.includes(part)) {
        return "Password cannot contain your name";
      }
    }
  }
  return null; // valid
};
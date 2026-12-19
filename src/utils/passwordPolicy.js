// Shared password policy validator.
// Returns null if valid, or an error message string.
//
// Rules:
//   - At least 8 characters
//   - At most 128 characters
//   - Must contain at least one number
//   - Must contain at least one special character
//   - Cannot contain the user's email or name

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
  if (!/[0-9]/.test(password)) {
    return "Password must contain at least one number";
  }
  if (!/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) {
    return "Password must contain at least one special character";
  }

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
export {
  supabaseClient,
  getUserFullProfile,
  type AuthUser,
  type AuthContextType,
} from './supabase.client';
export { AuthProvider, useAuth, AuthContext } from './auth.provider';
export { AppWrapper } from './app-wrapper';
export { formatAuthError, isSignupDatabaseError } from './auth-error-utils';

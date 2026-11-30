import { ResetPasswordForm } from '@/features/auth';
import { AuthCard } from './auth-card';

export function ResetPasswordPage({ email }: { email: string }) {
  return (
    <AuthCard>
      <ResetPasswordForm email={email} />
    </AuthCard>
  );
}

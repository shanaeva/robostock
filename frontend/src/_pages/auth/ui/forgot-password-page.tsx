import { ForgotPasswordForm } from '@/features/auth';
import { AuthCard } from './auth-card';

export function ForgotPasswordPage({
  defaultEmail,
}: {
  defaultEmail?: string;
}) {
  return (
    <AuthCard>
      <ForgotPasswordForm defaultEmail={defaultEmail} />
    </AuthCard>
  );
}

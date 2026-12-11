import { VerifyEmailForm } from '@/features/auth';
import { AuthCard } from './auth-card';

export function VerifyEmailPage({
  email,
  name,
  initialResendCooldown,
}: {
  email: string;
  name: string;
  initialResendCooldown?: number;
}) {
  return (
    <AuthCard>
      <VerifyEmailForm
        email={email}
        name={name}
        initialResendCooldown={initialResendCooldown}
      />
    </AuthCard>
  );
}

import { VerifyEmailForm } from '@/features/auth';
import { AuthCard } from './auth-card';

export function VerifyEmailPage({
  email,
  name,
}: {
  email: string;
  name: string;
}) {
  return (
    <AuthCard>
      <VerifyEmailForm email={email} name={name} />
    </AuthCard>
  );
}

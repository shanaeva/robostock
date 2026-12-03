import { RegisterForm } from '@/features/auth';
import { AuthCard } from './auth-card';

export function RegisterPage({
  defaultEmail,
  defaultName,
}: {
  defaultEmail?: string;
  defaultName?: string;
}) {
  return (
    <AuthCard>
      <RegisterForm defaultEmail={defaultEmail} defaultName={defaultName} />
    </AuthCard>
  );
}

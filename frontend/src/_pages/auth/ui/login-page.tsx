import { LoginForm } from '@/features/auth';
import { AuthCard } from './auth-card';

export function LoginPage({
  defaultEmail,
  from,
}: {
  defaultEmail?: string;
  from?: string;
}) {
  return (
    <AuthCard>
      <LoginForm defaultEmail={defaultEmail} from={from} />
    </AuthCard>
  );
}

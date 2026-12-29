import { Card } from '@/shared/ui/card';

export function AuthCard({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-8 font-sans text-foreground">
      <Card className="w-full max-w-md p-6 sm:p-[31px]">{children}</Card>
    </main>
  );
}

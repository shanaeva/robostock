export function AuthCard({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-8 font-sans text-foreground">
      <div className="w-full max-w-md rounded-surface border border-border bg-card p-6 sm:p-[31px]">
        {children}
      </div>
    </main>
  );
}

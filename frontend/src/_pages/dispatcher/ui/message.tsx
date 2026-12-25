import Link from 'next/link';
import { Button } from '@/shared/ui/button';

export function Message({ text, retry }: { text: string; retry?: () => void }) {
  return (
    <main className="grid flex-1 content-center justify-items-center gap-4 p-6 text-center">
      <h1 className="text-xl font-semibold">Диспетчерская</h1>
      <p role="alert">{text}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button asChild variant="outline">
          <Link href="/warehouses">Мои склады</Link>
        </Button>
        {retry && <Button onClick={retry}>Повторить загрузку</Button>}
      </div>
    </main>
  );
}

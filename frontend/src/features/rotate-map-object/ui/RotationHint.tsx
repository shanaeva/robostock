export function RotationHint({ blocked }: { blocked: boolean }) {
  return (
    <p className="mt-4 text-xs text-zinc-600" role="status">
      {blocked
        ? 'Для поворота нужны свободные клетки в пределах сетки.'
        : 'Нажмите на объект, чтобы повернуть его на 90°.'}
    </p>
  );
}

export function RotationHint({ blocked }: { blocked: boolean }) {
  return (
    <p
      className="mt-3 rounded-field border border-border bg-muted px-3 py-2 text-xs text-muted-foreground"
      role="status"
    >
      {blocked
        ? 'Для поворота нужны свободные клетки в пределах сетки.'
        : 'Нажмите на объект, чтобы повернуть его на 90°.'}
    </p>
  );
}

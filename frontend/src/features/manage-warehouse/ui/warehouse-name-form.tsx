import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Field, FieldError, FieldLabel } from '@/shared/ui/field';
import { DialogFooter } from '@/shared/ui/dialog';
import {
  getWarehouseErrorMessage,
  warehouseNameSchema,
  type WarehouseRenameInput,
} from '@/entities/warehouse';

type Props = {
  initialName: string;
  onSubmit: (values: WarehouseRenameInput) => Promise<void>;
  onCancel: () => void;
};

export function WarehouseNameForm({ initialName, onSubmit, onCancel }: Props) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<WarehouseRenameInput>({
    resolver: zodResolver(warehouseNameSchema),
    defaultValues: { name: initialName },
  });

  const submit = handleSubmit(async (values) => {
    try {
      await onSubmit(values);
    } catch (error) {
      setError('root', { message: getWarehouseErrorMessage(error) });
    }
  });

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Field>
        <FieldLabel htmlFor="warehouse-name">Название склада</FieldLabel>
        <Input
          id="warehouse-name"
          autoComplete="off"
          placeholder="Например, Основной склад"
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? 'warehouse-name-error' : undefined}
          readOnly={isSubmitting}
          {...register('name')}
        />
        <FieldError id="warehouse-name-error">
          {errors.name?.message}
        </FieldError>
      </Field>
      <FieldError>{errors.root?.message}</FieldError>
      <DialogFooter>
        <Button variant="outline" disabled={isSubmitting} onClick={onCancel}>
          Отмена
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Сохраняем…' : 'Сохранить'}
        </Button>
      </DialogFooter>
    </form>
  );
}

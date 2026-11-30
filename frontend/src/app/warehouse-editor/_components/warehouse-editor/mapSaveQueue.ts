import type { WarehouseMapChange } from '@/entities/warehouse';

const BATCH_DELAY_MS = 300;
const MAX_OPERATIONS = 400;

type Action = {
  commands: WarehouseMapChange[];
  operations: number;
  readyAt: number;
};

type QueueOptions = {
  send: (changes: WarehouseMapChange[]) => Promise<void>;
  onError: (error: unknown) => void;
};

/** One instance belongs to one warehouse editing session.
 * enqueue receives all commands of ONE accepted action, before local commit.
 * A failed request stays at the head: its server outcome may be unknown.
 */
export function createMapSaveQueue({ send, onError }: QueueOptions) {
  const pending: Action[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving = false;
  let paused = false;
  let disposed = false;

  function schedule() {
    if (
      disposed ||
      paused ||
      saving ||
      timer !== undefined ||
      !pending.length
    ) {
      return;
    }
    timer = setTimeout(
      () => {
        timer = undefined;
        void sendNext();
      },
      Math.max(0, pending[0].readyAt - Date.now()),
    );
  }

  async function sendNext() {
    let operations = 0;
    let actionCount = 0;
    for (const action of pending) {
      if (operations + action.operations > MAX_OPERATIONS) {break;}
      operations += action.operations;
      actionCount++;
    }
    // Keep these actions until acknowledgement; enqueue may append during await.
    const changes = pending
      .slice(0, actionCount)
      .flatMap((action) => action.commands);
    saving = true;
    try {
      await send(changes);

      if (!disposed) {pending.splice(0, actionCount);}
    } catch (error) {
      if (!disposed) {
        paused = true;
        onError(error);
      }
    } finally {
      saving = false;
      schedule();
    }
  }

  return {
    enqueue(commands: readonly WarehouseMapChange[]) {
      if (disposed) {throw new Error('The map save queue is disposed');}

      if (!commands.length) {return;}
      const operations = commands.reduce(
        (count, command) =>
          count + (command.type === 'moveGroup' ? command.moves.length : 1),
        0,
      );

      if (operations > MAX_OPERATIONS) {
        throw new Error(
          'One editor action exceeds the batch limit of 400 operations',
        );
      }
      pending.push({
        commands: structuredClone([...commands]),
        operations,
        readyAt: Date.now() + BATCH_DELAY_MS,
      });
      schedule();
    },
    getState() {
      let status: 'disposed' | 'paused' | 'saving' | 'waiting' | 'idle' = 'idle';

      if (disposed) {
        status = 'disposed';
      } else if (paused) {
        status = 'paused';
      } else if (saving) {
        status = 'saving';
      } else if (pending.length) {
        status = 'waiting';
      }

      return {
        status,
        // Includes in-flight and failed actions until acknowledged.
        pendingActions: pending.length,
      } as const;
    },
    /** Stops future sends; an already started request cannot be undone. */
    dispose() {
      disposed = true;

      if (timer !== undefined) {clearTimeout(timer);}
      timer = undefined;
      pending.length = 0;
    },
  };
}

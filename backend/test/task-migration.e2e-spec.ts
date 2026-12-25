import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { Client } from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const MIGRATIONS = new URL('../prisma/migrations/', import.meta.url);
const TASK_PLATFORMS = '_link_tasks_to_platforms';

describe('Migration that links tasks to platforms', () => {
  const schema = `migration_${randomUUID().replaceAll('-', '')}`;
  const [owner, warehouse, foreignWarehouse, robot] = [1, 2, 3, 4].map(() =>
    randomUUID(),
  );
  let client: Client;

  const migrations = readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => name)
    .sort();
  const target = migrations.find((name) => name.endsWith(TASK_PLATFORMS)) ?? '';
  const migrate = (name: string) =>
    client.query(
      readFileSync(new URL(`${name}/migration.sql`, MIGRATIONS), 'utf8'),
    );
  const migrateTarget = () => migrate(target);
  const insertTask = async (
    status: string,
    { robotId = null as string | null } = {},
  ) => {
    const id = randomUUID();
    await client.query(
      `INSERT INTO transport_tasks (
        id, "warehouseId", status, "assignedRobotId", "completedAt",
        "errorReason", "pickupX", "pickupY", "dropoffX", "dropoffY"
      ) VALUES ($1, $2, $3, $4, $5, $6, 2, 2, 5, 5)`,
      [
        id,
        warehouse,
        status,
        robotId,
        status === 'COMPLETED' ? new Date() : null,
        status === 'ERROR' ? 'TARGET_UNREACHABLE' : null,
      ],
    );

    return id;
  };
  const insertPlatform = async (kind: string, warehouseId = warehouse) => {
    const id = randomUUID();
    await client.query(
      `INSERT INTO platforms (id, "warehouseId", kind, x, y)
       VALUES ($1, $2, $3, $4, 9)`,
      [id, warehouseId, kind, kind === 'receiving' ? 1 : 2],
    );

    return id;
  };
  const link = (
    taskId: string,
    pickup: string | null,
    dropoff: string | null,
  ) =>
    client.query(
      `UPDATE transport_tasks
       SET "pickupPlatformId" = $2, "dropoffPlatformId" = $3
       WHERE id = $1`,
      [taskId, pickup, dropoff],
    );
  const findTasks = async () => {
    const { rows } = await client.query<Record<string, unknown>>(
      'SELECT * FROM transport_tasks ORDER BY id',
    );

    return rows;
  };

  beforeEach(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}`);

    for (const name of migrations.slice(0, migrations.indexOf(target))) {
      await migrate(name);
    }
    await client.query(
      `INSERT INTO users (id, email, name, "passwordHash")
       VALUES ($1, 'migration@example.com', 'Owner', 'hash')`,
      [owner],
    );

    for (const [id, name] of [
      [warehouse, 'own'],
      [foreignWarehouse, 'foreign'],
    ]) {
      await client.query(
        `INSERT INTO warehouses (id, "ownerId", name, width, height, "updatedAt")
         VALUES ($1, $2, $3, 20, 20, now())`,
        [id, owner, name],
      );
    }
    await client.query(
      `INSERT INTO robots (id, "warehouseId", name, x, y)
       VALUES ($1, $2, 'R-1', 1, 1)`,
      [robot, warehouse],
    );
  });

  afterEach(async () => {
    await client.query(`DROP SCHEMA ${schema} CASCADE`);
    await client.end();
  });

  it('keeps every coordinate-only task and leaves its platforms empty', async () => {
    await insertTask('QUEUED');
    await insertTask('COMPLETED');
    await insertTask('ERROR');
    const carried = await insertTask('IN_PROGRESS', { robotId: robot });
    await client.query('UPDATE robots SET "carriedTaskId" = $1', [carried]);
    const before = await findTasks();

    await migrateTarget();

    expect(await findTasks()).toEqual(
      before.map((task) => ({
        ...task,
        pickupPlatformId: null,
        dropoffPlatformId: null,
      })),
    );
    const { rows } = await client.query('SELECT "carriedTaskId" FROM robots');
    expect(rows).toEqual([{ carriedTaskId: carried }]);
  });

  it('lets an old task in progress be completed', async () => {
    const taskId = await insertTask('IN_PROGRESS', { robotId: robot });
    await migrateTarget();

    await client.query(
      `UPDATE transport_tasks
       SET status = 'COMPLETED', "assignedRobotId" = NULL, "completedAt" = now()
       WHERE id = $1`,
      [taskId],
    );

    expect(await findTasks()).toMatchObject([{ status: 'COMPLETED' }]);
  });

  describe('once applied', () => {
    let receiving: string;
    let shipping: string;

    beforeEach(async () => {
      await migrateTarget();
      receiving = await insertPlatform('receiving');
      shipping = await insertPlatform('shipping');
    });

    it.each(['QUEUED', 'COMPLETED', 'ERROR'])(
      'requires both platforms or none for a %s task',
      async (status) => {
        const taskId = await insertTask(status);
        const violation = { constraint: 'transport_tasks_platforms_check' };

        await expect(link(taskId, receiving, null)).rejects.toMatchObject(
          violation,
        );
        await expect(link(taskId, null, shipping)).rejects.toMatchObject(
          violation,
        );
        await link(taskId, receiving, shipping);
        await expect(link(taskId, receiving, null)).rejects.toMatchObject(
          violation,
        );
        await link(taskId, null, null);
      },
    );

    it('rejects platforms of another warehouse', async () => {
      const taskId = await insertTask('QUEUED');
      const foreign = await insertPlatform('shipping', foreignWarehouse);

      await expect(link(taskId, receiving, foreign)).rejects.toMatchObject({
        constraint: 'transport_tasks_dropoffPlatformId_warehouseId_fkey',
      });
      await expect(link(taskId, foreign, shipping)).rejects.toMatchObject({
        constraint: 'transport_tasks_pickupPlatformId_warehouseId_fkey',
      });
    });

    it.each(['QUEUED', 'COMPLETED', 'ERROR'])(
      'never deletes or unlinks a platform of a %s task',
      async (status) => {
        const taskId = await insertTask(status);
        await link(taskId, receiving, shipping);

        for (const id of [receiving, shipping]) {
          await expect(
            client.query('DELETE FROM platforms WHERE id = $1', [id]),
          ).rejects.toMatchObject({ code: '23503' });
        }
        expect(await findTasks()).toMatchObject([
          { pickupPlatformId: receiving, dropoffPlatformId: shipping },
        ]);
      },
    );

    it('still deletes a platform without tasks', async () => {
      await client.query('DELETE FROM platforms WHERE id = $1', [receiving]);
    });

    it('still deletes a whole warehouse', async () => {
      await link(await insertTask('COMPLETED'), receiving, shipping);

      await client.query('DELETE FROM warehouses WHERE id = $1', [warehouse]);

      expect(await findTasks()).toEqual([]);
    });
  });
});

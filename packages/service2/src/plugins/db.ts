import fp from 'fastify-plugin';
import { createDatabase, type Database } from '@vbdhub/db';

export default fp(
  async (fastify) => {
    const db = createDatabase();

    fastify.decorate('db', db);

    fastify.addHook('onClose', async (fastifyInstance) => {
      await fastifyInstance.db.destroy();
    });
  },
  { name: 'db' }
);

// When using .decorate you have to specify added properties for TypeScript
declare module 'fastify' {
  export interface FastifyInstance {
    db: Database;
  }
}

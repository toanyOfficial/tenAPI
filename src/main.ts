import { createApp } from './application';
import { loadEnvironment } from './config/config';
import { ReadinessService } from './health/health';
async function main(): Promise<void> {
  const config = loadEnvironment();
  const app = await createApp();
  const server = app.getHttpServer() as import('node:http').Server;
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  server.keepAliveTimeout = 5000;
  let stopping = false;
  const shutdown = (): void => {
    if (stopping) return;
    stopping = true;
    app.get(ReadinessService).beginShutdown();
    const deadline = setTimeout(() => {
      process.exit(1);
    }, 25000);
    deadline.unref();
    // app.close drains HTTP and destroys the MySQL DataSource through Nest shutdown hooks.
    void app
      .close()
      .then(() => {
        clearTimeout(deadline);
        process.exitCode = 0;
      })
      .catch(() => {
        clearTimeout(deadline);
        process.exitCode = 1;
      });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  await app.listen(config.port, config.host);
  console.info(JSON.stringify({ event: 'listening', host: config.host, port: config.port }));
}
void main().catch(() => {
  console.error(JSON.stringify({ event: 'startup_failed' }));
  process.exitCode = 1;
});

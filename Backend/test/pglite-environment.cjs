/**
 * Môi trường Jest cho test chạy SQL thật. PGlite dùng import() động, Jest chặn việc này bên trong
 * file test, nên nạp PGlite ở đây (ngoài vùng cách ly của Jest) rồi đưa vào test qua biến toàn cục.
 */
const { TestEnvironment } = require('jest-environment-node');
const { PGlite } = require('@electric-sql/pglite');
const { uuid_ossp } = require('@electric-sql/pglite/contrib/uuid_ossp');

module.exports = class PgliteEnvironment extends TestEnvironment {
  async setup() {
    await super.setup();
    this.global.createPglite = () => PGlite.create({ extensions: { uuid_ossp } });
  }
};

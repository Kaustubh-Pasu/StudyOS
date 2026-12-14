const { Test } = require('supertest');

// Use this instead of requiring supertest. On its own, supertest listens on every
// address but connects to 127.0.0.1. On macOS another program can listen on the same
// port of 127.0.0.1 and answer the test. Listening on 127.0.0.1 makes the port ours alone.
class LocalTest extends Test {
  // Only the path: the port isn't known until end() has started the server.
  serverAddress(_server, path) {
    return path;
  }

  end(fn) {
    this._server = this.app.listen(0, '127.0.0.1', () => {
      this.url = `http://127.0.0.1:${this._server.address().port}${this.url}`;
      super.end(fn);
    });
    return this;
  }
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

// request(app).get('/path') and so on, as with supertest.
module.exports = (app) =>
  Object.fromEntries(METHODS.map((method) => [method, (path) => new LocalTest(app, method, path)]));

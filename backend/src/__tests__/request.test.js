const http = require('http');
const express = require('express');
const request = require('./helpers/request');

// Starts another program on the same port of 127.0.0.1, where the tests connect.
// Resolves to 'started' or to the reason it was refused.
function startOtherProgram(port) {
  return new Promise((resolve) => {
    const other = http.createServer();
    other.once('error', (err) => resolve(err.code));
    other.listen(port, '127.0.0.1', () => other.close(() => resolve('started')));
  });
}

it('keeps other programs off the port of the app being tested', async () => {
  const app = express();
  app.get('/', async (req, res) => res.json({ other: await startOtherProgram(req.socket.localPort) }));

  const res = await request(app).get('/');

  expect(res.body).toEqual({ other: 'EADDRINUSE' });
});

// The test above passes on Linux either way, because Linux refuses the second program.
it('listens on 127.0.0.1 only', async () => {
  const app = express();
  app.get('/', (req, res) => res.json(req.socket.server.address()));

  const res = await request(app).get('/');

  expect(res.body.address).toBe('127.0.0.1');
});

it('sends the path, the query and the body', async () => {
  const app = express();
  app.post('*', express.json(), (req, res) => res.json({ url: req.url, body: req.body }));

  const res = await request(app).post('/b%2Fc?d=1').send({ e: 2 });

  expect(res.body).toEqual({ url: '/b%2Fc?d=1', body: { e: 2 } });
});

import 'dotenv/config';
import http from 'node:http';
import app from './app.js';
import { initIo } from './realtime/io.js';

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is missing, add it to .env');
  process.exit(1);
}

const port = process.env.PORT || 5000;

// express and socket.io share one http server and one port
const server = http.createServer(app);
initIo(server);

server.listen(port, () => {
  console.log(`Server running on http://localhost:${port}`);
});

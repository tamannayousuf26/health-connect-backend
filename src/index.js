import 'dotenv/config';
import http from 'node:http';
import app from './app.js';

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is missing, add it to .env');
  process.exit(1);
}

const port = process.env.PORT || 5000;

// plain http server because socket.io will need it in phase 5
const server = http.createServer(app);

server.listen(port, () => {
  console.log(`Server running on http://localhost:${port}`);
});

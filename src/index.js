import 'dotenv/config';
import http from 'node:http';
import app from './app.js';

const port = process.env.PORT || 5000;

// plain http server because socket.io will need it in phase 5
const server = http.createServer(app);

server.listen(port, () => {
  console.log(`Server running on http://localhost:${port}`);
});

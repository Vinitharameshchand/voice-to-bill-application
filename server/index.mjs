import { createServer } from 'node:http';
import handler, { origin } from './handler.mjs';

const port = Number(process.env.PORT || 3000);
createServer(handler).listen(port, process.env.BILLING_HOST || '127.0.0.1', () => {
    console.log('Voice-to-Bill listening for ' + origin.origin);
});

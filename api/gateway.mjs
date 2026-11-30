import handler, { origin } from '../server/handler.mjs';

export default function gateway(req, res) {
    const url = new URL(req.url, origin);
    if (url.pathname === '/api/gateway') {
        const route = url.searchParams.get('__billing_route') ?? '';
        if (/^[a-z]+(?:\/[a-z]+)*$/.test(route)) req.url = '/api/' + route;
    }
    return handler(req, res);
}

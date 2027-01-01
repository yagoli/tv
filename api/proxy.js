module.exports = async function handler(req, res) {
  const { d } = req.query;
  if (!d) return res.status(400).send('missing ?d=');

  const target = `https://cdn.miakhalifa.shop/${d}`;

  // CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');

  if (req.method === 'OPTIONS') return res.status(204).end();

  try {
    const upstream = await fetch(target, {
      headers: {
        Referer: 'https://cdn.miakhalifa.shop/',
        Origin: 'https://cdn.miakhalifa.shop',
        'User-Agent': req.headers['user-agent'] || 'Mozilla/5.0',
      },
      redirect: 'follow',
    });

    res.status(upstream.status);
    const ct = upstream.headers.get('content-type');
    if (ct) res.setHeader('Content-Type', ct);

    const body = await upstream.arrayBuffer();
    res.send(Buffer.from(body));
  } catch (e) {
    res.status(502).send('proxy error: ' + e.message);
  }
};

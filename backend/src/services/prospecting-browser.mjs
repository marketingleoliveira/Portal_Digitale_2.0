import http from 'node:http';

export function browserVisit(url) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({url});

    const req = http.request({
      socketPath: '/run/pixel-browser/browser.sock',
      path: '/visit',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, res => {
      const chunks = [];
      let size = 0;

      res.on('data', chunk => {
        size += chunk.length;

        if (size > 18000000) {
          req.destroy(new Error('Resposta muito grande'));
          return;
        }

        chunks.push(chunk);
      });

      res.on('error', reject);

      res.on('end', () => {
        try {
          const data = JSON.parse(
            Buffer.concat(chunks).toString('utf8')
          );

          if (
            res.statusCode !== 200 ||
            typeof data.body !== 'string' ||
            typeof data.url !== 'string'
          ) {
            throw new Error(data.error || 'Falha navegador');
          }

          resolve(data);
        } catch (error) {
          reject(error);
        }
      });
    });

    const timer = setTimeout(() => {
      req.destroy(new Error('Browser timeout'));
    }, 35000);

    req.on('close', () => clearTimeout(timer));
    req.on('error', reject);
    req.end(payload);
  });
}

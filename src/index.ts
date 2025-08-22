import express, { type Request, type Response } from 'express';
import { createHash } from 'crypto';
import { DstackClient } from '@phala/dstack-sdk';
import { PriceAggregator, DeviationExceededError, type PriceAggregatorOptions } from './oracle';
import { defaultAgentOptions, type HardenedHttpsAgentOptions } from 'hardened-https-agent';

const app = express();
const port = process.env.PORT ? Number(process.env.PORT) : 3000;

// Here, you define the core logic of your `PriceAggregator`.
// - `pair`: A declarative string/label for the data you claim to be aggregating.
//   This is included in the final report but is not a functional parameter.
// - `sources`: An array of API endpoints and the JSONPaths required to extract
//   the price data from their responses.
// - `deviationThreshold`: The maximum allowed percentage of deviation (as a decimal)
//   between the fetched prices. If the variance exceeds this, an error is thrown.
const priceAggregatorOptions: PriceAggregatorOptions = {
  pair: 'BTC/USD',
  sources: [
    {
      url: 'https://www.bitstamp.net/api/v2/ticker/btcusd/',
      path: '$.last',
    },
    {
      url: 'https://api.coinbase.com/v2/prices/BTC-USD/spot',
      path: '$.data.amount',
    },
    {
      url: 'https://api.kraken.com/0/public/Ticker?pair=XBTUSD',
      path: '$.result.XXBTZUSD.c[0]',
    },
  ],
  deviationThreshold: 0.01, // 1%
};

// Here, you declare the options for the HardenedHttpsAgent, defining the
// security policies you wish to apply to secure the TLS connections.
// For readability, we are using the default options, which provide a strong
// security posture out-of-the-box. This includes:
// - A custom CA trust store (Cloudflare's CFSSL bundle).
// - Certificate Transparency (CT) enforcement.
// - Certificate revocation checks via both OCSP and Google CRLSet.
// Of course, it is possible to create a custom policy with your own specific
// options. For more details, please refer to the official documentation:
// https://github.com/Gldywn/hardened-https-agent
const hardenedHttpsAgentOptions: HardenedHttpsAgentOptions = defaultAgentOptions();

// This instantiates your `PriceAggregator` oracle with the options defined above.
const btcUsdOracle = new PriceAggregator(priceAggregatorOptions, hardenedHttpsAgentOptions);

app.get('/attested-price/btc-usd', async (_req: Request, res: Response) => {
  try {
    const report = await btcUsdOracle.getPriceReport();
    const sources = btcUsdOracle.getSources();
    const deviationThreshold = btcUsdOracle.getDeviationThreshold();

    const data = {
      report,
      sources,
      deviationThreshold,
    };

    const dataHash = createHash('sha256').update(JSON.stringify(data)).digest();

    const client = new DstackClient();
    const quote = await client.getQuote(dataHash);
    res.json({
      ...data,
      ...quote,
    });
  } catch (error) {
    if (error instanceof DeviationExceededError) {
      res.status(400).json({ error: error.message });
    } else {
      console.error('Error while handling /attested-price/btc-usd', error);
      res.status(500).json({ error: 'internal error' });
    }
  }
});

app.get('/', async (_req: Request, res: Response) => {
  try {
    const client = new DstackClient();
    const result = await client.info();
    res.json(result);
  } catch (error) {
    console.error('Error while handling /', error);
    res.status(500).json({ error: 'internal error' });
  }
});

app.listen(port, () => {
  console.log(`Listening on port`, port);
});

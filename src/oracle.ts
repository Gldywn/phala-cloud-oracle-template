import type { Axios } from 'axios';
import axios from 'axios';
import { JSONPath } from 'jsonpath-plus';
import { HardenedHttpsAgent, type HardenedHttpsAgentOptions } from 'hardened-https-agent';

export class DeviationExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeviationExceededError';
  }
}

export interface PriceSource {
  url: string;
  path: string;
}

export interface PriceAggregatorOptions {
  pair: string;
  sources: PriceSource[];
  deviationThreshold: number;
}

export class PriceAggregator {
  private readonly client: Axios;
  private readonly agent: HardenedHttpsAgent;
  private readonly options: PriceAggregatorOptions;

  constructor(options: PriceAggregatorOptions, agentOptions: HardenedHttpsAgentOptions) {
    this.options = options;
    this.agent = new HardenedHttpsAgent(agentOptions);
    this.client = axios.create({
      httpsAgent: this.agent,
      timeout: 10000,
    });
  }

  public getSources(): PriceSource[] {
    return this.options.sources;
  }

  public getDeviationThreshold(): number {
    return this.options.deviationThreshold;
  }

  public async getLatestPrice(): Promise<number> {
    const prices = await Promise.all(
      this.options.sources.map(async (source) => {
        try {
          const { data } = await this.client.get(source.url);
          const [priceString] = JSONPath<string[]>({
            path: source.path,
            json: data,
          });
          const price = parseFloat(priceString);
          if (isNaN(price)) {
            throw new Error(`Invalid data type from ${source.url}: expected a number.`);
          }
          return price;
        } catch (error) {
          console.error(`Error fetching from ${source.url}`, error);
          throw new Error(`Failed to fetch data from ${source.url}.`);
        }
      }),
    );

    this.validateDeviation(prices);

    const averagePrice = prices.reduce((sum, price) => sum + price, 0) / prices.length;
    return parseFloat(averagePrice.toFixed(2));
  }

  public async getPriceReport(): Promise<{ pair: string; price: number; timestamp: string }> {
    const price = await this.getLatestPrice();
    return {
      pair: this.options.pair,
      price,
      timestamp: new Date().toISOString(),
    };
  }

  private validateDeviation(prices: number[]): void {
    if (prices.length < 2) {
      return;
    }
    const mean = prices.reduce((a, b) => a + b, 0) / prices.length;
    const maxDeviation = Math.max(...prices.map((price) => Math.abs(price - mean) / mean));
    if (maxDeviation > this.options.deviationThreshold) {
      const threshold = this.options.deviationThreshold;
      const thresholdPercent = threshold * 100;
      throw new DeviationExceededError(`Price deviation exceeds threshold of ${thresholdPercent}% (${threshold})`);
    }
  }
}

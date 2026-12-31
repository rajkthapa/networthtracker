export interface StakingYield {
  // yes = pays a rate we can measure, unrated = can be staked but no reliable rate, no = no staking rewards
  status: 'yes' | 'unrated' | 'no';
  apy: number | null;
  note: string;
}

type Source = { fallback: number; note: string } & ({ pool: string } | { live: () => Promise<number> });

const YEAR_SECONDS = 365 * 24 * 60 * 60;
// Rates measured on this date are used when a live source is down
const FALLBACK_DATE = 'Dec 31, 2026';

async function getJson(url: string, body?: unknown) {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.json();
}

async function rpc(url: string, method: string, params: unknown[]) {
  const data = await getJson(url, { jsonrpc: '2.0', id: 1, method, params });
  if (data.error) throw new Error(`${method}: ${data.error.message}`);
  return data.result;
}

async function llamaPrices(ids: string[]): Promise<number[]> {
  const data = await getJson(`https://coins.llama.fi/prices/current/${ids.map(id => `coingecko:${id}`).join(',')}`);
  return ids.map(id => data.coins[`coingecko:${id}`].price);
}

// 30-day average, since single-day pool rates jump around
async function poolApy(pool: string): Promise<number> {
  const { data } = await getJson(`https://yields.llama.fi/chart/${pool}`);
  const recent = (data as { apy: number | null }[]).slice(-30).filter(d => d.apy !== null);
  return recent.reduce((s, d) => s + (d.apy as number), 0) / recent.length;
}

async function cosmosApy(host: string): Promise<number> {
  const [provisions, pool, dist] = await Promise.all([
    getJson(`${host}/cosmos/mint/v1beta1/annual_provisions`),
    getJson(`${host}/cosmos/staking/v1beta1/pool`),
    getJson(`${host}/cosmos/distribution/v1beta1/params`),
  ]);
  return (Number(provisions.annual_provisions) / Number(pool.pool.bonded_tokens)) * (1 - Number(dist.params.community_tax)) * 100;
}

async function adaApy() {
  const [tip] = await getJson('https://api.koios.rest/api/v1/tip');
  // Rewards for an epoch are only final two epochs later
  const [epoch] = await getJson(`https://api.koios.rest/api/v1/epoch_info?_epoch_no=${tip.epoch_no - 3}`);
  return (Number(epoch.total_rewards) / Number(epoch.active_stake)) * 73 * 100; // 5-day epochs
}

async function hbarApy() {
  const stake = await getJson('https://mainnet-public.mirrornode.hedera.com/api/v1/network/stake');
  return (stake.staking_reward_rate_per_hbar ?? stake.max_staking_reward_rate_per_hbar) / 1e8 * 365 * 100;
}

async function seiApy() {
  const host = 'https://rest.sei-apis.com';
  const [minter, pool] = await Promise.all([
    getJson(`${host}/seichain/mint/v1beta1/minter`),
    getJson(`${host}/cosmos/staking/v1beta1/pool`),
  ]);
  const days = (Date.parse(minter.end_date) - Date.parse(minter.start_date)) / 86400000 + 1;
  return (Number(minter.total_mint_amount) * (365 / days) / Number(pool.pool.bonded_tokens)) * 100;
}

async function suiApy() {
  const { data } = await getJson('https://graphql.mainnet.sui.io/graphql', {
    query: '{epoch{systemState{json}} epochs(last:4){nodes{totalStakeRewards}}}',
  });
  const rewards = (data.epochs.nodes as { totalStakeRewards: string | null }[]).map(n => Number(n.totalStakeRewards)).filter(Boolean);
  const daily = rewards.reduce((s, r) => s + r, 0) / rewards.length;
  return (daily * 365 / Number(data.epoch.systemState.json.validators.total_stake)) * 100;
}

async function iotaApy() {
  const { apys } = await rpc('https://api.mainnet.iota.cafe', 'iotax_getValidatorsApy', []);
  const sorted = (apys as { apy: number }[]).map(a => a.apy).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] * 100;
}

async function sonicApy() {
  const { data } = await getJson('https://backend-v3.beets-ftm-node.com/', { query: '{stsGetGqlStakedSonicData{stakingApr}}' });
  return Number(data.stsGetGqlStakedSonicData.stakingApr) * 100;
}

// Growth of one validator's share price over about 30 days (epochs are about an hour)
async function roseApy() {
  const url = 'https://nexus.oasis.io/v1/consensus/validators/oasis1qq0xmq7r0z9sdv02t5j9zs7en3n6574gtg8v9fyt/history?limit=1';
  const [now, then] = (await Promise.all([getJson(url), getJson(`${url}&offset=719`)])).map(d => d.history[0]);
  const price = (h: { active_balance: string; active_shares: string }) => Number(h.active_balance) / Number(h.active_shares);
  return (price(now) / price(then) - 1) * (8760 / (now.epoch - then.epoch)) * 100;
}

async function rayApy() {
  const { data } = await getJson('https://api-v3.raydium.io/main/stake-pools');
  const pool = data.data.find((p: { symbolMints: { symbol: string }[] }) => p.symbolMints[0].symbol === 'RAY');
  const perYear = Number(pool.rewardInfos[0].perSecond) / 1e6 * YEAR_SECONDS;
  return (perYear / (pool.tvl / pool.lpPrice)) * 100;
}

async function aaveApy() {
  const token = '0x4da27a545c0c5b758a6ba100e3a049001de870f5'; // stkAAVE
  const call = (data: string) => rpc('https://ethereum-rpc.publicnode.com', 'eth_call', [{ to: token, data }, 'latest']);
  const [assets, supply] = await Promise.all([call(`0xf11b8188${token.slice(2).padStart(64, '0')}`), call('0x18160ddd')]);
  const perSecond = Number(BigInt(assets.slice(0, 66)));
  return (perSecond * YEAR_SECONDS / Number(BigInt(supply))) * 100;
}

async function qtumApy() {
  const info = await getJson('https://qtum.info/api/info');
  const block = await getJson(`https://qtum.info/api/block/${info.height}`);
  return (Number(block.reward) * (YEAR_SECONDS / 32) / Number(info.netStakeWeight)) * 100; // 32-second blocks
}

// VTHO minted over the last 7 days against all staked VET
async function vetApy() {
  const host = 'https://mainnet.vechain.org';
  const best = (await getJson(`${host}/blocks/best`)).number;
  const minted = async (revision: number) => {
    const energy = '0x0000000000000000000000000000456e65726779';
    const clauses = ['0x18160ddd', '0xd89135cd'].map(data => ({ to: energy, value: '0x0', data })); // totalSupply, totalBurned
    const [supply, burned] = await getJson(`${host}/accounts/*?revision=${revision}`, { clauses });
    return (Number(BigInt(supply.data)) + Number(BigInt(burned.data))) / 1e18;
  };
  const [now, then, staker, [vtho, vet]] = await Promise.all([
    minted(best),
    minted(best - 8640 * 7),
    getJson(`${host}/accounts/0x00000000000000000000000000005374616b6572`),
    llamaPrices(['vethor-token', 'vechain']),
  ]);
  const staked = Number(BigInt(staker.balance)) / 1e18;
  return ((now - then) * (365 / 7) * vtho) / (staked * vet) * 100;
}

const SOURCES: Record<string, Source> = {
  ETH: { pool: '747c1d2a-c668-4682-b9f9-296708a3dd90', fallback: 2.78, note: 'Lido staked ETH' },
  CBETH: { pool: '0f45d730-b279-4629-8e11-ccb5cc3038b4', fallback: 2.69, note: 'Already staked: the yield builds into the cbETH price' },
  SOL: { pool: '0e7d0722-9054-4907-8593-567b353c0900', fallback: 5.02, note: 'Jito staked SOL' },
  AVAX: { pool: '3790c3e5-8644-4f6b-8feb-12434d8b99f9', fallback: 3.83, note: 'BENQI staked AVAX' },
  APT: { pool: '490006e3-284b-4107-9bb9-99906b7880b2', fallback: 2.37, note: 'Amnis staked APT' },
  BNB: { pool: '50bb5f69-85ea-4f70-81da-3661a1633fc4', fallback: 0.76, note: 'Lista staked BNB' },
  LINK: { pool: '4f5deb26-5f61-45a3-8f61-0edca3a86809', fallback: 4.93, note: 'stake.link staked LINK' },
  MON: { pool: '73c511a9-4dc0-4397-babe-e578fd75f0dd', fallback: 7.56, note: 'Kintsu staked MON' },
  NEAR: { pool: 'b5b80cad-b4bc-5c49-b9c1-52e16856ce26', fallback: 4.51, note: 'Rhea staked NEAR' },
  STX: { pool: 'c91935ee-bd59-5219-9c63-1a63c023fce5', fallback: 5.77, note: 'StackingDAO stacked STX' },
  TRX: { pool: '9c268e8f-da01-5a7b-95df-fb2ac994c655', fallback: 3.73, note: 'JustLend staked TRX' },
  RUNE: { pool: '77eb6e19-83d5-54cd-acee-67adc75ef26e', fallback: 9.6, note: 'Rujira bonded RUNE, a small pool whose rate moves a lot' },
  ADA: { live: adaApy, fallback: 2.08, note: 'Cardano network average, before pool fees' },
  HBAR: { live: hbarApy, fallback: 1.8, note: 'Hedera network reward rate' },
  CRO: { live: () => cosmosApy('https://rest.mainnet.cronos-pos.org'), fallback: 3.45, note: 'Cronos POS network average, before validator fees' },
  FET: { live: () => cosmosApy('https://rest-fetchhub.fetch.ai'), fallback: 9.16, note: 'Fetch.ai network average, before validator fees' },
  SEI: { live: seiApy, fallback: 4.34, note: 'Sei network average, before validator fees' },
  SUI: { live: suiApy, fallback: 1.38, note: 'Sui network average, before validator fees' },
  IOTA: { live: iotaApy, fallback: 11.37, note: 'Middle rate across IOTA validators' },
  S: { live: sonicApy, fallback: 4.29, note: 'Beets staked S' },
  ROSE: { live: roseApy, fallback: 1.98, note: 'Oasis staking over the last 30 days, one large validator' },
  RAY: { live: rayApy, fallback: 1.57, note: 'Raydium RAY staking' },
  AAVE: { live: aaveApy, fallback: 2.2, note: 'stkAAVE, which can lose part of your stake if Aave has a shortfall' },
  QTUM: { live: qtumApy, fallback: 2.79, note: 'Qtum network average, before staker fees' },
  VET: { live: vetApy, fallback: 6.2, note: 'VeChain network average, paid in VTHO. Your rate depends on your staking tier' },
};

const UNRATED: Record<string, string> = {
  AERO: 'Can be staked as sAERO for a share of exchange fees. No reliable live rate found',
  GRT: 'Can be delegated to an indexer. No reliable live rate found',
  JUP: 'Can be staked. Rewards are paid each quarter to stakers who vote. No live rate found',
  NEO: 'No staking, but holding pays GAS and voting from your wallet pays more. No reliable live rate found',
  ORCA: 'Can be staked as xORCA. No reliable live rate found',
  PENDLE: 'Can be staked as sPENDLE. No reliable live rate found',
};

const NOT_STAKEABLE: Record<string, string> = {
  BTC: 'Bitcoin has no staking',
  USDC: 'No staking. USDC can earn interest only by lending it',
  ENA: 'sENA exists, but no confirmed payout found',
  PYTH: 'Staking rewards were set to 0 in April 2026',
  ZK: 'The staking program was paused in May 2026',
  SAND: 'Staking rewards ended in June 2025',
};
for (const symbol of ['ARB', 'BAL', 'BRETT', 'GALA', 'JASMY', 'MANA', 'ONDO', 'PEPE', 'PUMP', 'RENDER', 'UNI']) {
  NOT_STAKEABLE[symbol] = 'No staking rewards found for this coin';
}

export async function fetchStakingYields(): Promise<Record<string, StakingYield>> {
  const result: Record<string, StakingYield> = {};
  for (const [symbol, note] of Object.entries(NOT_STAKEABLE)) result[symbol] = { status: 'no', apy: null, note };
  for (const [symbol, note] of Object.entries(UNRATED)) result[symbol] = { status: 'unrated', apy: null, note };

  await Promise.all(Object.entries(SOURCES).map(async ([symbol, source]) => {
    try {
      const apy = 'pool' in source ? await poolApy(source.pool) : await source.live();
      if (!Number.isFinite(apy) || apy <= 0 || apy > 100) throw new Error(`Unusable rate ${apy}`);
      result[symbol] = { status: 'yes', apy, note: source.note };
    } catch (err) {
      console.error(`Staking yield for ${symbol} failed:`, err);
      result[symbol] = { status: 'yes', apy: source.fallback, note: `${source.note}. Rate from ${FALLBACK_DATE}` };
    }
  }));
  return result;
}

import { NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import { fetchStakingYields } from '@/lib/staking-yields';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const getStakingYields = unstable_cache(fetchStakingYields, ['staking-yields-v1'], { revalidate: 6 * 60 * 60 });

export async function GET() {
  return NextResponse.json({ yields: await getStakingYields() });
}

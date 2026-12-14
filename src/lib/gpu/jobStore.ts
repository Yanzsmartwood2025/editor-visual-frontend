import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const ACTIVE_GPU_STATUSES = [
  'renting',
  'booting',
  'running',
  'processing',
  'cleanup_pending',
] as const;

export type GpuJobRow = {
  id: string;
  user_id: string;
  project_id: string | null;
  thread_id: string | null;
  provider: string;
  workload: string;
  status: string;
  instance_id: number | null;
  offer_id: number | null;
  gpu_name: string | null;
  hourly_price: number | string | null;
  estimated_max_cost: number | string | null;
  runtime_cost_estimate: number | string | null;
  balance_before: number | string | null;
  lease_expires_at: string | null;
  callback_token_hash: string | null;
  output_url: string | null;
  output_content_type: string | null;
  gallery_item_id: string | null;
  error_message: string | null;
  metadata: Record<string, any>;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  destroyed_at: string | null;
};

let cachedAdmin: SupabaseClient | null = null;

export const getGpuSupabaseAdmin = () => {
  if (cachedAdmin) return cachedAdmin;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRole) {
    throw new Error('Supabase no está configurado para controlar trabajos GPU.');
  }

  cachedAdmin = createClient(url, serviceRole, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cachedAdmin;
};

export const countActiveGpuJobs = async (): Promise<number> => {
  const supabase = getGpuSupabaseAdmin();
  const { count, error } = await supabase
    .from('gpu_jobs')
    .select('id', { count: 'exact', head: true })
    .in('status', [...ACTIVE_GPU_STATUSES]);

  if (error) throw error;
  return count || 0;
};

export const insertGpuJob = async (row: Record<string, unknown>): Promise<GpuJobRow> => {
  const supabase = getGpuSupabaseAdmin();
  const { data, error } = await supabase
    .from('gpu_jobs')
    .insert(row)
    .select('*')
    .single();

  if (error) throw error;
  return data as GpuJobRow;
};

export const updateGpuJob = async (
  jobId: string,
  patch: Record<string, unknown>
): Promise<GpuJobRow> => {
  const supabase = getGpuSupabaseAdmin();
  const { data, error } = await supabase
    .from('gpu_jobs')
    .update(patch)
    .eq('id', jobId)
    .select('*')
    .single();

  if (error) throw error;
  return data as GpuJobRow;
};

export const updateGpuJobIfStatus = async (
  jobId: string,
  expectedStatus: string,
  patch: Record<string, unknown>
): Promise<GpuJobRow | null> => {
  const supabase = getGpuSupabaseAdmin();
  const { data, error } = await supabase
    .from('gpu_jobs')
    .update(patch)
    .eq('id', jobId)
    .eq('status', expectedStatus)
    .select('*')
    .maybeSingle();

  if (error) throw error;
  return (data as GpuJobRow | null) || null;
};

export const getGpuJob = async (jobId: string): Promise<GpuJobRow | null> => {
  const supabase = getGpuSupabaseAdmin();
  const { data, error } = await supabase
    .from('gpu_jobs')
    .select('*')
    .eq('id', jobId)
    .maybeSingle();

  if (error) throw error;
  return (data as GpuJobRow | null) || null;
};

export const getLatestActiveGpuJobForUser = async (
  userId: string,
  workload: string
): Promise<GpuJobRow | null> => {
  const supabase = getGpuSupabaseAdmin();
  const { data, error } = await supabase
    .from('gpu_jobs')
    .select('*')
    .eq('user_id', userId)
    .eq('workload', workload)
    .in('status', [...ACTIVE_GPU_STATUSES])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return (data as GpuJobRow | null) || null;
};

export const getGpuJobForUser = async (
  jobId: string,
  userId: string
): Promise<GpuJobRow | null> => {
  const supabase = getGpuSupabaseAdmin();
  const { data, error } = await supabase
    .from('gpu_jobs')
    .select('*')
    .eq('id', jobId)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw error;
  return (data as GpuJobRow | null) || null;
};

export const listGpuJobsForUser = async ({
  userId,
  activeOnly = false,
  workload,
  limit = 60,
}: {
  userId: string;
  activeOnly?: boolean;
  workload?: string;
  limit?: number;
}): Promise<GpuJobRow[]> => {
  const supabase = getGpuSupabaseAdmin();
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  let query = supabase
    .from('gpu_jobs')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(safeLimit);

  if (activeOnly) query = query.in('status', [...ACTIVE_GPU_STATUSES]);
  if (workload) query = query.eq('workload', workload);

  const { data, error } = await query;
  if (error) throw error;
  return (data || []) as GpuJobRow[];
};

export const listExpiredGpuJobs = async (limit = 20): Promise<GpuJobRow[]> => {
  const supabase = getGpuSupabaseAdmin();
  const { data, error } = await supabase
    .from('gpu_jobs')
    .select('*')
    .in('status', [...ACTIVE_GPU_STATUSES, 'completed', 'failed', 'cancelled'])
    .is('destroyed_at', null)
    .or('instance_id.not.is.null,metadata->>runpodPodId.not.is.null,metadata->>vultrInstanceId.not.is.null,metadata->>pilotAllocationUnknown.eq.true')
    .lt('lease_expires_at', new Date().toISOString())
    .order('lease_expires_at', { ascending: true })
    .limit(limit);

  if (error) throw error;
  return (data || []) as GpuJobRow[];
};

export const getGalleryItemById = async (id: string) => {
  const supabase = getGpuSupabaseAdmin();
  const { data, error } = await supabase
    .from('galeria_multimedia')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error) throw error;
  return data || null;
};

// Conservative rolling 24-hour total in public quoted USD. Reserve the whole
// estimate for each accepted or ambiguous pilot; do not assume unknown charges
// are zero. Definite pre-allocation failures do not consume this allowance.
export async function usedBudgetPilotEstimateUsd(userId: string, exceptJobId: string) {
  const { data, error } = await getGpuSupabaseAdmin().from('gpu_jobs')
    .select('instance_id, status, metadata')
    .eq('user_id', userId)
    .neq('id', exceptJobId)
    .contains('metadata', { budgetPilot: true })
    .gte('created_at', new Date(Date.now() - 24 * 60 * 60_000).toISOString())
    .limit(100);
  if (error) throw error;
  if ((data?.length ?? 0) >= 100) throw new Error('No se pudo verificar el presupuesto acumulado de pruebas.');
  return (data || []).reduce((total, row) => {
    if (!row.instance_id && row.status === 'failed' && !row.metadata?.pilotAllocationUnknown) return total;
    const reserve = Number(row.metadata?.pilotReservedEstimateUsd);
    if (!Number.isFinite(reserve) || reserve <= 0) throw new Error('No se pudo verificar el presupuesto acumulado de pruebas.');
    return Math.round((total + reserve) * 1000) / 1000;
  }, 0);
}

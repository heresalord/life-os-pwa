import { supabase } from './supabase'

export interface RpcResult<T> {
  data: T | null
  error: { message: string; code?: string; details?: string; hint?: string } | null
}

type RpcClient = {
  rpc: (name: string, params?: Record<string, unknown>) => PromiseLike<RpcResult<unknown>>
}

/**
 * Typed boundary for RPCs not yet present in generated Supabase types.
 * Keeps the unavoidable cast in one audited place instead of spreading `any`.
 */
export async function callRpc<T>(
  name: string,
  params?: Record<string, unknown>,
): Promise<RpcResult<T>> {
  const client = supabase as unknown as RpcClient
  const result = await client.rpc(name, params)
  return result as RpcResult<T>
}

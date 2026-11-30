/**
 * Positioning-mapping persistence over the caller's own Supabase client.
 * @module @deepseek-ai/dsh-host-positioning-injection/persistence
 */

import { createUserClient, type PositioningMappingRow } from '@deepseek-ai/dsh-supabase-client'

/**
 * Fetch one positioning mapping for the caller who owns the session.
 *
 * `get_my_positioning_mapping()` derives the user from `auth.uid()`, so a
 * foreign mapping id reads as absent and the tenant DSH needs no service-role
 * key. Never logs mapping content — only the failure reason — so the creator's
 * DNA never reaches host logs. Any failure, including a missing caller token,
 * reads as absent and the assembly proceeds DNA-free.
 * @param mappingId - the positioning mapping the session carries.
 * @param token - bearer token of the session's user.
 * @returns the mapping row, or undefined when absent or unreadable.
 */
export async function fetchPositioningMapping(
  mappingId: string,
  token?: string,
): Promise<PositioningMappingRow | undefined> {
  if (token === undefined || token === '') return undefined
  try {
    const { data, error } = await createUserClient(token).rpc('get_my_positioning_mapping', {
      p_mapping_id: mappingId,
    })
    if (error !== null) {
      console.error('positioning-injection: get_my_positioning_mapping request failed:', error.message)
      return undefined
    }
    return (data ?? [])[0]
  } catch (error) {
    console.error('positioning-injection: get_my_positioning_mapping threw:',
      error instanceof Error ? error.message : String(error))
    return undefined
  }
}

/**
 * Fetch the user's default or latest completed positioning mapping.
 * @param token - bearer token of the session's user.
 * @returns the mapping row, or undefined when absent or unreadable.
 */
export async function fetchDefaultPositioningMapping(
  token?: string,
): Promise<PositioningMappingRow | undefined> {
  if (token === undefined || token === '') return undefined
  try {
    const client = createUserClient(token)
    // 1. Try default completed mapping
    const { data: defData } = await client
      .from('positioning_mappings')
      .select('*')
      .eq('is_default', true)
      .eq('status', 'completed')
      .neq('status', 'archived')
      .limit(1)

    if (defData && defData.length > 0 && defData[0]) {
      return defData[0] as PositioningMappingRow
    }

    // 2. Fallback to latest completed mapping
    const { data: latData } = await client
      .from('positioning_mappings')
      .select('*')
      .eq('status', 'completed')
      .neq('status', 'archived')
      .order('updated_at', { ascending: false })
      .limit(1)

    if (latData && latData.length > 0 && latData[0]) {
      return latData[0] as PositioningMappingRow
    }

    return undefined
  } catch (error) {
    console.error('positioning-injection: fetchDefaultPositioningMapping threw:',
      error instanceof Error ? error.message : String(error))
    return undefined
  }
}

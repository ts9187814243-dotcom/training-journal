function databaseError(error) {
  return error instanceof Error ? error : Object.assign(new Error(error?.message || String(error)), error);
}

// Keep cloud writes conditional on the version last observed by this device.
export async function writeCloudJournal(supabase, owner, cloudVersion, payload) {
  let result;
  try {
    const table = supabase.from('user_data');
    result = cloudVersion
      ? await table.update(payload).eq('user_id', owner).eq('updated_at', cloudVersion).select('updated_at').maybeSingle()
      : await table.insert(payload).select('updated_at').maybeSingle();
  } catch (error) {
    if (!cloudVersion && error?.code === '23505') return { data: null, conflict: true };
    throw databaseError(error);
  }
  if (result.error?.code === '23505' && !cloudVersion) return { data: null, conflict: true };
  if (result.error) throw databaseError(result.error);
  return { data: result.data, conflict: !result.data };
}

export const PAGE_SIZE = 1000;
export const IN_CHUNK_SIZE = 100;

export interface PageResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

export function chunk<T>(values: readonly T[], size = IN_CHUNK_SIZE): T[][] {
  if (size < 1) throw new RangeError('chunk size must be at least 1');
  const chunks: T[][] = [];
  for (let i = 0; i < values.length; i += size) {
    chunks.push(values.slice(i, i + size));
  }
  return chunks;
}

export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<PageResult<T>>,
  pageSize = PAGE_SIZE,
): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await fetchPage(
      rows.length,
      rows.length + pageSize - 1,
    );
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) return rows;
    for (const row of data) rows.push(row);
  }
}

export async function fetchPagesUpTo<T>(
  fetchPage: (from: number, to: number) => PromiseLike<PageResult<T>>,
  maxRows: number,
  pageSize = PAGE_SIZE,
): Promise<T[]> {
  const rows: T[] = [];
  while (rows.length < maxRows) {
    const to = Math.min(rows.length + pageSize, maxRows) - 1;
    const { data, error } = await fetchPage(rows.length, to);
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) return rows;
    for (const row of data) {
      if (rows.length >= maxRows) break;
      rows.push(row);
    }
  }
  return rows;
}

export async function fetchAllInChunks<T, V>(
  values: readonly V[],
  fetchPage: (
    values: V[],
    from: number,
    to: number,
  ) => PromiseLike<PageResult<T>>,
  chunkSize = IN_CHUNK_SIZE,
  pageSize = PAGE_SIZE,
): Promise<T[]> {
  const rows: T[] = [];
  for (const slice of chunk(values, chunkSize)) {
    const page = await fetchAllPages(
      (from, to) => fetchPage(slice, from, to),
      pageSize,
    );
    for (const row of page) rows.push(row);
  }
  return rows;
}

/** A counted first page avoids an otherwise redundant empty round trip.
 * Continue by actual row count, not the requested range, if the server caps rows. */
export async function fetchCountedPages<T>(
 fetchPage:(from:number,to:number,count:boolean)=>PromiseLike<PageResult<T>&{count?:number|null}>,
 pageSize=500,
):Promise<T[]> {
 const rows:T[]=[];let total:number|null=null;
 for(;;){
  const {data,error,count}=await fetchPage(rows.length,rows.length+pageSize-1,rows.length===0);
  if(error)throw new Error(error.message);
  if(!data?.length)return rows;
  if(rows.length===0&&typeof count==="number")total=count;
  rows.push(...data);
  if(total!==null&&rows.length>=total)return rows;
 }
}

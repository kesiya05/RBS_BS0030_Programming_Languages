export {};

// week 14 payload: the ids sent with the 'lookup-books' event.
// the type annotation only helps the compiler, the guard does the real check at runtime.
type LookupRequest = { ids: number[]; limit: number };

function isLookupRequest(value: unknown): value is LookupRequest {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return Array.isArray(v.ids) &&
    v.ids.every(id => typeof id === 'number' && Number.isSafeInteger(id)) &&
    typeof v.limit === 'number' && Number.isSafeInteger(v.limit) && v.limit >= 1 && v.limit <= 2;
}

// the result type mirrors what batch() returns
type Outcome<T> = { status: 'fulfilled'; value: T } | { status: 'rejected'; reason: unknown };
type Book = { id: number; title: string };

function describe(outcome: Outcome<Book>): string {
  // both cases have to be handled, the compiler knows value only exists on fulfilled
  return outcome.status === 'fulfilled' ? outcome.value.title : `failed: ${String(outcome.reason)}`;
}

const samples: Record<string, string> = {
  'valid': '{"ids":[1,2,-3],"limit":2}',
  'empty ids': '{"ids":[],"limit":1}',
  'string id': '{"ids":[1,"2"],"limit":2}',
  'fractional id': '{"ids":[1.5],"limit":2}',
  'limit too big': '{"ids":[1],"limit":3}',
  'missing ids': '{"limit":2}',
  'null': 'null',
};
for (const [name, json] of Object.entries(samples)) {
  console.log(`${name}: ${isLookupRequest(JSON.parse(json)) ? 'accepted' : 'rejected'}`);
}

const raw: unknown = JSON.parse(samples['valid']);
if (!isLookupRequest(raw)) throw new Error('invalid lookup request');
// after the guard raw is a LookupRequest, so raw.ids is number[]
console.log('ids to look up:', raw.ids.join(', '));
console.log(describe({ status: 'fulfilled', value: { id: 1, title: 'Book 1' } }));
console.log(describe({ status: 'rejected', reason: new Error('invalid id') }));

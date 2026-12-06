export {};

type BorrowRequest = { memberId: number; bookId: number; active: number; limit: number };
type DomainEvent = { kind: 'borrow'; request: BorrowRequest } | { kind: 'return'; loanId: number };
function isBorrowRequest(value: unknown): value is BorrowRequest {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  const safe = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x);
  return safe(v.memberId) && v.memberId > 0 &&
    safe(v.bookId) && v.bookId > 0 &&
    safe(v.active) && v.active >= 0 &&
    safe(v.limit) && v.limit > 0;
}
function identifier(event: DomainEvent): number {
  return event.kind === 'borrow' ? event.request.bookId : event.loanId;
}
const good = '{"memberId":7,"bookId":12,"active":2,"limit":3}';
const bad: Record<string, string> = {
  'string id': '{"memberId":"7","bookId":12,"active":2,"limit":3}',
  'fractional active': '{"memberId":7,"bookId":12,"active":1.5,"limit":3}',
  'zero limit': '{"memberId":7,"bookId":12,"active":2,"limit":0}',
  'missing field': '{"memberId":7,"bookId":12,"active":2}',
  'null': 'null',
};
for (const [name, json] of Object.entries(bad)) {
  console.log(`invalid (${name}) rejected:`, !isBorrowRequest(JSON.parse(json)));
}
console.log('valid accepted:', isBorrowRequest(JSON.parse(good)));
const raw: unknown = JSON.parse(good);
if (!isBorrowRequest(raw)) throw new Error('Invalid borrow request');
const event: DomainEvent = { kind: 'borrow', request: raw };
console.log(identifier(event));
